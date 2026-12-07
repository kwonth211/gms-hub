import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {plusEnv} from './helpers/plus-env.mjs';
import {handleJourneyEvent,markJourney,linkAlertJourney,journeyMetrics,pruneJourneyMetrics} from '../worker/src/journey-metrics.js';
import {handleAccountAlerts,signSession,syncableKey} from '../worker/src/account.js';
import {notifyListings,removeAlert} from '../worker/src/discord-alerts.js';
import {oauthStart,oauthCallback} from '../worker/src/discord-oauth.js';
import {handlePlusEvent,attributePlusOrder} from '../worker/src/plus-metrics.js';
const id='journey-fixture-session-0001',user='123456789';
const env=()=>{const e=plusEnv();e.sqlite.exec(fs.readFileSync(new URL('../worker/migrations/0039_journey_metrics.sql',import.meta.url),'utf8'));return e;};
const emit=(e,event,extra={})=>handleJourneyEvent(new Request('https://local.invalid/journey/event',{method:'POST',headers:{'User-Agent':'Browser'},body:JSON.stringify({id,event,source:'reddit',medium:'social',campaign:'glove-dec01',landing:'/en/quests/glove-attack/',lang:'en',...extra})}),e);

test('journeys deduplicate, preserve first attribution, and cannot forge server outcomes',async()=>{
 const e=env();try{
  await emit(e,'visit');await emit(e,'visit',{source:'other'});await emit(e,'alert_start');
  for(const event of ['alert_saved','delivered','login_complete','paid','source=1'])await emit(e,event);
  let row=e.sqlite.prepare('SELECT * FROM journey_sessions').get();assert.equal(row.source,'reddit');assert.equal(row.alert_saved,0);assert.equal(row.delivered,0);assert.equal(row.login_complete,0);
  const time=row.visit;await emit(e,'visit');assert.equal(e.sqlite.prepare('SELECT visit FROM journey_sessions').get().visit,time);
  await markJourney(e,id,'login_complete');await markJourney(e,id,'source');
  await emit(e,'visit',{id:'another-journey-fixture-0001',source:'someone@example.com',campaign:'private phone 010',landing:'/ko/?token=private'});
  row=e.sqlite.prepare('SELECT * FROM journey_sessions WHERE id<>?').get(id);assert.equal(row.source,'unknown');assert.equal(row.campaign,'');assert.equal(row.landing,'/');
  assert.equal(syncableKey('gms-journey-v1'),false);assert.equal(syncableKey('gms-cid'),false);
  const report=await journeyMetrics(e,e.sqlite.prepare('SELECT day FROM journey_sessions').get().day);assert.equal(report.stages.sessions,2);assert.equal(report.stages.login_complete,1);assert.equal(report.stages.alert_saved,0);
 }finally{e.sqlite.close();}
});
test('authenticated alert save and successful matching DM count; confirmation and failed DMs do not',async()=>{
 const e=env(),oldFetch=globalThis.fetch;try{
  await emit(e,'visit');await emit(e,'alert_start');
  const token=await signSession(e.DISCORD_CLIENT_SECRET,{id:user});
  const create=auth=>handleAccountAlerts(new Request('https://local.invalid/account/alerts',{method:'POST',headers:{Authorization:'Bearer '+auth},body:JSON.stringify({item:2040804,price:100,lang:'ko',createOnly:true,journey:id})}),e,{},()=>true,()=> 'Fixture');
  assert.equal((await create('bad')).status,401);assert.equal(e.sqlite.prepare('SELECT alert_saved FROM journey_sessions').get().alert_saved,0);
  assert.equal((await create(token)).status,200);assert.ok(e.sqlite.prepare('SELECT alert_saved FROM journey_sessions').get().alert_saved>0);
  assert.equal(e.sqlite.prepare('SELECT delivered FROM journey_sessions').get().delivered,0);
  assert.equal((await create(token)).status,409);
  e.DISCORD_BOT_TOKEN='test-only';e.sqlite.prepare("UPDATE discord_alerts SET dm_channel='fixture'").run();
  const rows=[{item:2040804,price:50,seller:'Fixture',channel:1,room:1}];
  globalThis.fetch=async()=>new Response('{}',{status:403});assert.equal(await notifyListings(e,rows,()=> 'Fixture','free'),0);assert.equal(e.sqlite.prepare('SELECT delivered FROM journey_sessions').get().delivered,0);
  e.sqlite.prepare("UPDATE discord_alerts SET dm_channel='fixture'").run();globalThis.fetch=async()=>new Response('{}');
  assert.equal(await notifyListings(e,rows,()=> 'Fixture','free'),1);assert.ok(e.sqlite.prepare('SELECT delivered FROM journey_sessions').get().delivered>0);
  const report=await journeyMetrics(e,e.sqlite.prepare('SELECT day FROM journey_sessions').get().day);assert.equal(report.stages.started_saved,1);assert.equal(report.stages.saved_delivered,1);
  await removeAlert(e,user,2040804);assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM alert_journeys').get().n,0);
 }finally{globalThis.fetch=oldFetch;e.sqlite.close();}
});
test('OAuth signed journey counts only completed authentication; telemetry failure never blocks auth',async()=>{
 const e=env(),oldFetch=globalThis.fetch;try{
  e.DISCORD_APP_ID='fixture';await emit(e,'visit');await emit(e,'login_start');
  const start=await oauthStart(new URL('https://local.invalid/discord/oauth/start?intent=login&lang=en&journey='+id),e,()=>true);
  const state=new URL(start.headers.get('location')).searchParams.get('state');
  const cancelled=await oauthCallback(new URL('https://local.invalid/discord/oauth?state='+encodeURIComponent(state)),e,()=> 'Fixture');assert.equal(cancelled.status,302);assert.equal(e.sqlite.prepare('SELECT login_complete FROM journey_sessions').get().login_complete,0);
  globalThis.fetch=async url=>new Response(JSON.stringify(String(url).includes('/oauth2/token')?{access_token:'test-token'}:{id:user,username:'Fixture'}));
  const done=await oauthCallback(new URL('https://local.invalid/discord/oauth?code=test&state='+encodeURIComponent(state)),e,()=> 'Fixture');assert.match(done.headers.get('location'),/#gmslogin=/);assert.ok(e.sqlite.prepare('SELECT login_complete FROM journey_sessions').get().login_complete>0);
  e.sqlite.exec('DROP TABLE journey_sessions');const again=await oauthCallback(new URL('https://local.invalid/discord/oauth?code=test&state='+encodeURIComponent(state)),e,()=> 'Fixture');assert.match(again.headers.get('location'),/#gmslogin=/);
 }finally{globalThis.fetch=oldFetch;e.sqlite.close();}
});
test('campaign payments use real server orders and expire with private alert links after 90 days',async()=>{
 const e=env();try{
  await emit(e,'visit');await linkAlertJourney(e,id,user,1);
  await handlePlusEvent(new Request('https://local.invalid/plus/event',{method:'POST',body:JSON.stringify({id,event:'checkout'})}),e);
  const now=Date.now();for(const [order,paid,internal] of [['pending',false,0],['test',true,1],['real',true,0]]){
   e.sqlite.prepare('INSERT INTO plus_orders(id,user_id,method,amount,currency,status,created,expires,period_start,period_end,consent,test) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(order,user,'paypal',2,'USD',paid?'paid':'pending',now,now+3600000,paid?now:null,now+86400000,'month-pass-v1',internal);
   await attributePlusOrder(e,order,id);
   const r=await journeyMetrics(e,e.sqlite.prepare('SELECT day FROM journey_sessions').get().day);assert.equal(r.sources[0].paid,order==='real'?1:0);
  }
  e.sqlite.prepare('UPDATE journey_sessions SET created=?').run(now-91*86400000);await pruneJourneyMetrics(e);
  assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM journey_sessions').get().n,0);assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM alert_journeys').get().n,0);
 }finally{e.sqlite.close();}
});
