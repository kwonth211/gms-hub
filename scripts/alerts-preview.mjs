// Local-only browser QA: real account/alerts handlers, in-memory fixture DB, no Discord calls.
// Build first, then node scripts/alerts-preview.mjs. Open /__test/ for fixture entry points.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { plusEnv, seedDeals } from '../tests/helpers/plus-env.mjs';
import { handlePlus } from '../worker/src/plus-billing.js';
import { alertsEnv, seedAlerts, alertName } from '../tests/helpers/my-alerts-env.mjs';
import { signSession, handleAccountAlerts, handleAccount } from '../worker/src/account.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../dist');
const config=JSON.parse(fs.readFileSync(new URL('../site.config.json',import.meta.url)));
const env=plusEnv(); seedDeals(env); seedAlerts(env);
// UI-only direct checkout: dummy credentials, with every provider HTTP call blocked.
if(process.env.DIRECT_CHECKOUT_PREVIEW==='1')Object.assign(env,{
 BILLING_BACKEND:'direct',BILLING_MODE:'live',BILLING_CARD:'on',BILLING_TOSSPAY:'on',BILLING_KAKAOPAY:'on',BILLING_PAYPAL:'on',
 PAYAPP_USER_ID:'local-fixture',PAYAPP_LINK_KEY:'local-fixture',PAYAPP_LINK_VALUE:'local-fixture',PAYAPP_REQUEST_KEY:'local-fixture',
 PAYPAL_ENV:'live',PAYPAL_CLIENT_ID:'local-fixture',PAYPAL_CLIENT_SECRET:'local-fixture',PAYPAL_MERCHANT_ID:'local-fixture',PAYPAL_WEBHOOK_ID:'local-fixture',
 PAYMENT_FETCH:async()=>{throw Error('local fixture blocks payment network');}
});
// This fixture env has no Discord bot token, so creation never calls Discord.
const items=new Map(JSON.parse(fs.readFileSync(path.join(root,'assets/items.json'))).map(([id,ko,en])=>[id,{ko,en}]));
const nameOf=(id,lang)=>items.get(id)?.[lang==='ko'?'ko':'en'] || alertName(id,lang);
const host='http://127.0.0.1:4178';
let failNext=false;
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.ico':'image/x-icon','.woff2':'font/woff2'};
const server=http.createServer(async(req,res)=>{
  try {
    const u=new URL(req.url,host);
    if(u.pathname==='/__test/plus-member') {
      env.sqlite.prepare("INSERT OR REPLACE INTO plus_orders(id,user_id,method,amount,currency,status,created,expires,period_start,period_end,consent,test) VALUES('local-plus','123456789','tosspay',2900,'KRW','paid',?,?,?,?, 'local QA',0)").run(Date.now(),Date.now()+864e5,Date.now()-1000,Date.now()+864e5);
      const token=await signSession(env.DISCORD_CLIENT_SECRET,{id:'123456789',name:'Local QA'});
      res.writeHead(302,{Location:`/${u.searchParams.get('lang')==='en'?'en':'ko'}/plus/#gmslogin=${token}`});res.end();return;
    }
    if(u.pathname.startsWith('/billing/')||u.pathname==='/plus/dashboard'){
      let body='';for await(const chunk of req)body+=chunk;
      const r=await handlePlus(new Request(host+req.url,{method:req.method,headers:req.headers,...(body?{body}:{})}),env,{},nameOf);
      res.writeHead(r.status,Object.fromEntries(r.headers));res.end(await r.text());return;
    }
    if(u.pathname==='/__test/') {res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<h1>Local alert QA — fixture accounts only</h1><p><a href="/__test/login?lang=ko">Korean alerts</a></p><p><a href="/__test/login?lang=en">English alerts</a></p><p><a href="/__test/login?lang=ko&empty=1">Empty account</a></p><p><a href="/__test/login?lang=ko&expired=1">Expired session</a></p><p><a href="/__test/failure">Fail next alert request</a></p><p><a href="/__test/logout">Logged out</a></p>');return;}
    if(u.pathname==='/__test/login') {
      const token=await signSession(env.DISCORD_CLIENT_SECRET,{id:u.searchParams.has('empty')?'987654321':'123456789',name:'Local QA'},u.searchParams.has('expired')?Date.now()-181*864e5:Date.now());
      res.writeHead(302,{Location:`/${u.searchParams.get('lang')==='en'?'en':'ko'}/alerts/${u.searchParams.has('resume')?'?add=1':''}#gmslogin=${token}`});res.end();return;
    }
    if(u.pathname==='/__test/logout') {res.setHeader('Content-Type','text/html');res.end('<script>localStorage.removeItem("gms-account");location.replace("/ko/alerts/")</script>');return;}
    if(u.pathname==='/__test/failure') {failNext=true;res.writeHead(302,{Location:'/ko/alerts/'});res.end();return;}
    if(u.pathname==='/account/alerts'||u.pathname==='/account/data') {
      if(failNext&&u.pathname==='/account/alerts'){failNext=false;res.writeHead(503,{'Content-Type':'application/json'});res.end('{"error":"local fixture failure"}');return;}
      const chunks=[];for await(const c of req)chunks.push(c);
      const r=new Request(u,{method:req.method,headers:req.headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)});
      const out=await(u.pathname==='/account/alerts'?handleAccountAlerts(r,env,{},async id=>items.has(id),nameOf):handleAccount(r,env,{}));
      res.writeHead(out.status,Object.fromEntries(out.headers));res.end(Buffer.from(await out.arrayBuffer()));return;
    }
    let local=path.resolve(root,'.'+decodeURIComponent(u.pathname));
    if(!local.startsWith(root+path.sep)&&local!==root){res.writeHead(403);res.end();return;}
    if(fs.existsSync(local)&&fs.statSync(local).isDirectory())local=path.join(local,'index.html');
    if(!fs.existsSync(local)){res.writeHead(404,{'Content-Type':'application/json'});res.end('{}');return;}
    const ext=path.extname(local);res.setHeader('Content-Type',mime[ext]||'application/octet-stream');res.setHeader('Cache-Control','no-store');
    let data=fs.readFileSync(local);
    if(ext==='.html') {
      data=data.toString().split(config.voteApi).join(host);
      // Keep third-party analytics/ads out of local QA.
      data=data.replace(/<script\b[^>]*src="https?:[^>]*><\/script>/g,'');
    }
    res.end(data);
  }catch(e){res.writeHead(500,{'Content-Type':'text/plain'});res.end('Local preview failed');console.error(e.message);}
});
server.listen(4178,'127.0.0.1',()=>console.log(`${host}/__test/`));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>{env.sqlite.close();process.exit(0);}));
