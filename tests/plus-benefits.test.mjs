import test from 'node:test';
import assert from 'node:assert/strict';
import {plusEnv} from './helpers/plus-env.mjs';
import {addAlert,notifyListings} from '../worker/src/discord-alerts.js';
import {alertLimit} from '../worker/src/plus-access.js';
import {handleAccountAlerts,signSession} from '../worker/src/account.js';
import {handlePlusEvent,plusMetrics,attributePlusOrder} from '../worker/src/plus-metrics.js';
const user='123456789';
function paid(e,id='live',patch={}){const now=Date.now();e.sqlite.prepare(`INSERT INTO plus_orders(id,user_id,method,amount,currency,status,created,expires,period_start,period_end,consent,test) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,user,'paypal',2,'USD',patch.status||'paid',now,now+3600000,now-1000,patch.end||now+86400000,'month-pass-v1',patch.test||0);}
const event=(e,id,name,source='alerts')=>handlePlusEvent(new Request('https://local.invalid/plus/event',{method:'POST',headers:{'User-Agent':'Browser'},body:JSON.stringify({id,event:name,source,lang:'ko'})}),e);
const id='local-funnel-session-00001';

test('Plus grants unlimited alerts only for active real paid orders; refunded, test and expired stay at 10',async()=>{
 const e=plusEnv();try{
  assert.equal(await alertLimit(e,user),10);
  for(const [name,patch] of [['test',{test:1}],['refunded',{status:'refunded'}],['expired',{end:Date.now()-1}]]){paid(e,name,patch);assert.equal(await alertLimit(e,user),10);}
  paid(e);assert.equal(await alertLimit(e,user),null);
  await Promise.all(Array.from({length:120},(_,i)=>addAlert(e,user,1000000+i,'sell','ko',100,{createOnly:i%2===0})));
  assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM discord_alerts').get().n,120);
  assert.equal((await addAlert(e,user,2000000,'sell','ko',100)).full,undefined);
  assert.equal(await alertLimit(e,'987654321'),10);
  await Promise.all(Array.from({length:40},(_,i)=>addAlert(e,'987654321',1000000+i,'sell','ko',100,{createOnly:i%2===0})));
  assert.equal(e.sqlite.prepare("SELECT COUNT(*) n FROM discord_alerts WHERE user_id='987654321'").get().n,10);
  const freeToken=await signSession(e.DISCORD_CLIENT_SECRET,{id:'987654321'});
  const forged=await handleAccountAlerts(new Request('https://local.invalid/account/alerts',{method:'POST',headers:{Authorization:'Bearer '+freeToken},body:JSON.stringify({item:2000000,price:100,limit:null,plan:'plus'})}),e,{},()=>true,()=> 'Item');
  assert.equal(forged.status,409);assert.deepEqual(await forged.json(),{error:'full',limit:10});
  assert.equal((await addAlert(e,user,1000000,'sell','ko',200,{createOnly:true})).exists,true);
  assert.equal((await addAlert(e,user,1000000,'sell','ko',200)).full,undefined);
 }finally{e.sqlite.close();}
});
test('expiry keeps all settings, pauses entries after the first ten, and resumes with a renewed paid period',async()=>{
 const e=plusEnv();paid(e);try{
  for(let i=0;i<40;i++)await addAlert(e,user,1000000+i,'sell','ko',100);
  const token=await signSession(e.DISCORD_CLIENT_SECRET,{id:user});
  const read=async()=> (await handleAccountAlerts(new Request('https://local.invalid/account/alerts',{headers:{Authorization:'Bearer '+token}}),e,{},()=>true,()=> 'Item')).json();
  let data=await read();assert.equal(data.limit,null);assert.equal(data.alerts.filter(a=>a.paused).length,0);
  e.sqlite.prepare("UPDATE plus_orders SET status='refunded'").run();data=await read();assert.equal(data.limit,10);assert.equal(data.alerts.length,40);assert.equal(data.alerts.filter(a=>a.paused).length,30);
  assert.equal((await addAlert(e,user,2000000,'sell','ko',100)).full,true);
  assert.equal((await addAlert(e,user,1000039,'sell','ko',90)).full,undefined);
  const deleted=await (await handleAccountAlerts(new Request('https://local.invalid/account/alerts?item=1000000',{method:'DELETE',headers:{Authorization:'Bearer '+token}}),e,{},()=>true,()=> 'Item')).json();
  assert.equal(deleted.alerts.length,39);assert.equal(deleted.alerts.filter(a=>a.paused).length,29);
  paid(e,'renewed');data=await read();assert.equal(data.limit,null);assert.equal(data.alerts.filter(a=>a.paused).length,0);
 }finally{e.sqlite.close();}
});
test('DM delivery excludes paused alerts even when the client bypasses its UI',async()=>{
 const e=plusEnv();paid(e);const original=globalThis.fetch;let sends=0;
 try{
  for(let i=0;i<40;i++)await addAlert(e,user,1000000+i,'sell','ko',100);
  e.sqlite.prepare("UPDATE discord_alerts SET dm_channel='test-channel'").run();e.DISCORD_BOT_TOKEN='local-only';
  globalThis.fetch=async()=>{sends++;return new Response('{}');};
  e.sqlite.prepare("UPDATE plus_orders SET status='refunded'").run();
  const rows=[{item:1000039,price:50,seller:'Fixture',channel:1,room:1}];
  assert.equal(await notifyListings(e,rows,()=> 'Item'),0);assert.equal(sends,0);
  paid(e,'renewed');assert.equal(await notifyListings(e,rows,()=> 'Item'),1);assert.equal(sends,1);
 }finally{globalThis.fetch=original;e.sqlite.close();}
});
test('funnel events deduplicate per session, preserve first entry and reject financial or arbitrary fields',async()=>{
 const e=plusEnv();try{
  await event(e,id,'impression');await event(e,id,'impression');await event(e,id,'pricing','hero');
  await event(e,id,'paid');await event(e,"';DROP TABLE plus_orders;--",'pricing');
  const row=e.sqlite.prepare('SELECT * FROM plus_funnel').get();assert.equal(row.source,'alerts');assert.equal(row.impression,1);assert.equal(row.pricing,1);assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM plus_funnel').get().n,1);
  assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM plus_orders').get().n,0);
  const report=await plusMetrics(e,row.day);assert.equal(report.stages.sessions,1);assert.equal(report.stages.pricing,1);assert.equal(report.sources[0].paid,0);assert.equal(report.payments.length,0);
 }finally{e.sqlite.close();}
});
test('only server paid orders count as conversions; sandbox orders stay out; currencies remain separate',async()=>{
 const e=plusEnv();try{
  await event(e,id,'pricing');paid(e,'sandbox',{test:1});await attributePlusOrder(e,'sandbox',id);
  let day=e.sqlite.prepare('SELECT day FROM plus_funnel').get().day;
  let r=await plusMetrics(e,day);assert.equal(r.sources[0].paid,0);assert.equal(r.payments.length,0);assert.equal(r.active,0);
  paid(e,'live');await attributePlusOrder(e,'live',id);await attributePlusOrder(e,'live',id);
  r=await plusMetrics(e,day);assert.equal(r.sources[0].paid,1);assert.equal(r.payments[0].gross,2);assert.equal(r.active,1);
  e.sqlite.prepare("UPDATE plus_orders SET status='refunded' WHERE id='live'").run();r=await plusMetrics(e,day);assert.equal(r.sources[0].paid,1);assert.equal(r.payments[0].refunded,1);assert.equal(r.payments[0].retained,0);assert.equal(r.active,0);
  paid(e,'won');e.sqlite.prepare("UPDATE plus_orders SET currency='KRW',amount=2900 WHERE id='won'").run();r=await plusMetrics(e,day);assert.equal(r.payments.length,2);
 }finally{e.sqlite.close();}
});

test('client analytics deduplicates reloads, keeps its first source and excludes internal visits',async()=>{
 const {default:vm}=await import('node:vm');const {default:fs}=await import('node:fs');
 const source=fs.readFileSync(new URL('../assets/plus-analytics.js',import.meta.url),'utf8'),storage=new Map(),sent=[];
 const run=(internal=false)=>{
  const ctx={document:{body:{dataset:{priceApi:'https://local.invalid'}},documentElement:{lang:'ko'},querySelector:()=>({dataset:{checkout:'false'}}),querySelectorAll:()=>[],addEventListener:()=>{}},navigator:{userAgent:'Browser',sendBeacon:(_url,body)=>{sent.push(JSON.parse(body));return true;}},location:{hostname:'gms-hub.com',pathname:'/ko/plus/',search:''},localStorage:{getItem:()=>internal?'1':null},sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},crypto:{randomUUID:()=>id},URLSearchParams,Date,IntersectionObserver:class{observe(){}},setTimeout,clearTimeout};
  vm.runInNewContext(source,ctx);return ctx;
 };
 let ctx=run();run();assert.equal(sent.length,1);assert.equal(sent[0].event,'preview');
 ctx.gmsPlus.event('click','locked_chart');ctx.gmsPlus.event('click','locked_deals');assert.equal(sent.length,2);assert.equal(sent[1].source,'locked_chart');
 const off=run(true);off.gmsPlus.event('checkout');assert.equal(off.gmsPlus.id(),null);assert.equal(sent.length,2);
 assert.deepEqual(Object.keys(sent[0]).sort(),['event','id','lang','source']);
});

test('the owner dashboard shows zero counts before the first Plus visitor',async()=>{
 const {default:vm}=await import('node:vm');const {default:fs}=await import('node:fs');
 const source=fs.readFileSync(new URL('../assets/traffic-dash.js',import.meta.url),'utf8');
 const ctx={Intl};vm.createContext(ctx);
 vm.runInContext(source.slice(source.indexOf('const esc ='),source.indexOf('const sum ='))+source.slice(source.indexOf('function plusPanel('),source.indexOf('function render()')),ctx);
 const e=plusEnv();try{
  const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10),plus=await plusMetrics(e,day);
  const html=ctx.plusPanel({plus});assert(!html.includes('NaN'));assert(!html.includes('undefined'));assert.match(html,/클릭 0 \/ 노출 0 세션/);assert.match(html,/아직 기록이 없어요/);
 }finally{e.sqlite.close();}
});
