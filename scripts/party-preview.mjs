// Isolated manual QA: loopback only, in-memory SQLite, no real Discord calls or production writes.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {handleParties} from '../worker/src/parties.js';
import {signSession,readSession} from '../worker/src/account.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),port=4183,base=`http://127.0.0.1:${port}`;
const sqlite=new DatabaseSync(':memory:');sqlite.exec(fs.readFileSync(path.join(root,'worker/migrations/0040_parties.sql'),'utf8'));
const DB={prepare(sql,args=[]){return {bind:(...v)=>DB.prepare(sql,v),first:async()=>sqlite.prepare(sql).get(...args)||null,all:async()=>({results:sqlite.prepare(sql).all(...args)}),run:async()=>({meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}})};}};
const env={DB,DISCORD_CLIENT_SECRET:'loopback-party-preview-only'};
const people={leader:'111111111',guest:'222222222'};
for(const [i,category] of ['kpq','hunt','boss','quest'].entries()){
 const token=await signSession(env.DISCORD_CLIENT_SECRET,{id:i===3?people.guest:people.leader,name:'QA Leader'});
 await handleParties(new Request(base+'/parties',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action:'create',category,world:i===3?'zenith':'windia',title:['커닝 파퀘 · 초행도 함께 천천히','주니어 레이스 사냥 · 한 시간 같이 해요','머쉬맘 함께 잡으실 분','제인 퀘스트 재료 같이 모아요'][i],place:['커닝시티 라케리스 앞','커닝시티 지하철','남의 집','리스항구 제인 앞'][i],note:'로컬 화면 검증용 모집입니다. 실제 이용자 모집이 아닙니다.',language:i===3?'en':'ko',nick:'QALeader',level:35,job:'mage',wanted:'any',minLevel:category==='kpq'?21:1,maxLevel:100,capacity:category==='kpq'?4:6,channel:3,startsAt:Date.now(),duration:4})}),env);
}
http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,base);
  if(url.pathname==='/__qa'){res.setHeader('Content-Type','text/html;charset=utf-8');res.end('<h1>Local party QA — no production writes</h1><p><a href="/__qa/login?as=leader">Leader</a> · <a href="/__qa/login?as=guest">Applicant</a> · <a href="/__qa/login?as=visitor">Signed out</a> · <a href="/__qa/login?as=guest&callback=1">OAuth return</a></p><p><a href="/ko/party/">한국어</a> · <a href="/en/party/">English</a></p>');return;}
  if(url.pathname==='/__qa/login'){
    const who=url.searchParams.get('as'),id=people[who];const user=id?{id,name:'QA '+who,avatar:'',token:await signSession(env.DISCORD_CLIENT_SECRET,{id,name:'QA '+who})}:null;
    if(user&&url.searchParams.get('callback')){res.writeHead(302,{Location:'/ko/party/?compose=1#gmslogin='+user.token});res.end();return;}
    res.setHeader('Content-Type','text/html;charset=utf-8');res.end(`<script>localStorage.${user?'setItem("gms-account",'+JSON.stringify(JSON.stringify(user))+')':'removeItem("gms-account")'};location.replace('/ko/party/')</script>`);return;
  }
  if(url.pathname==='/parties'){
    let text='';for await(const c of req){text+=c;if(text.length>4000){res.writeHead(413);res.end();return;}}
    const r=await handleParties(new Request(url,{method:req.method,headers:req.headers,...(text?{body:text}:{})}),env);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(await r.text());return;
  }
  if(url.pathname==='/account/data'){
    const s=await readSession(env.DISCORD_CLIENT_SECRET,(req.headers.authorization||'').replace(/^Bearer /,''));res.setHeader('Content-Type','application/json');res.end(JSON.stringify(s?{user:{id:s.u,name:s.n,avatar:''},data:{},ok:true}:{error:'login'}));return;
  }
  if(url.pathname==='/billing/status'){res.setHeader('Content-Type','application/json');res.end('{"access":{"active":false}}');return;}
  const pathname=decodeURIComponent(url.pathname);const file=path.resolve(root,'dist','.'+pathname+(pathname.endsWith('/')?'index.html':''));
  if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end('{}');return;}
  const mime={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.css':'text/css','.webp':'image/webp','.gif':'image/gif','.png':'image/png','.json':'application/json','.svg':'image/svg+xml'}[path.extname(file)]||'application/octet-stream';
  res.setHeader('Content-Type',mime);res.setHeader('Cache-Control','no-store');
  if(file.endsWith('.html')){let html=fs.readFileSync(file,'utf8').replace(/data-price-api="[^"]*"/g,`data-price-api="${base}"`).replace(/data-login="[^"]*"/g,'data-login="/__qa/login?as=leader"');if(url.searchParams.get('theme')==='dark')html=html.replace('</body>','<script>document.documentElement.dataset.theme="dark"</script></body>');res.end(html);}else res.end(fs.readFileSync(file));
 }catch(e){console.error(e);res.writeHead(500);res.end('{"error":"local QA error"}');}
}).listen(port,'127.0.0.1',()=>console.log(`Party QA: ${base}/__qa`));
