import test from 'node:test';
import assert from 'node:assert/strict';
import { alertsEnv, seedAlerts, alertName } from './helpers/my-alerts-env.mjs';
import { signSession, handleAccountAlerts } from '../worker/src/account.js';
import { parseAlertPrice, escapeAlertHtml } from '../assets/my-alerts-model.js';
const req = (method, token, body, query = '') => new Request(`https://local.invalid/account/alerts?lang=ko&${query}`, { method, headers:{ Authorization:`Bearer ${token || ''}`, 'Content-Type':'application/json' }, body:body===undefined||method==='GET'?undefined:JSON.stringify(body) });
const call = (e, method, t, body, query) => handleAccountAlerts(req(method,t,body,query),e,{},async(id)=>Boolean(alertName(id)),alertName);
const setup = async () => { const e=alertsEnv(); seedAlerts(e); return {e,t:await signSession(e.DISCORD_CLIENT_SECRET,{id:'123456789'})}; };

test('my alerts requires a signed session and returns only the owner’s alerts without private Discord channels',async()=>{
  const {e,t}=await setup(); seedAlerts(e,'999999999');
  try {
    for(const method of ['GET','PATCH','DELETE']) assert.equal((await call(e,method,'forged',{item:1082000,price:1})).status,401);
    const expired=await signSession(e.DISCORD_CLIENT_SECRET,{id:'123456789'},Date.now()-181*864e5);
    assert.equal((await call(e,'GET',expired)).status,401);
    const response=await call(e,'GET',t),data=await response.json();
    assert.equal(response.headers.get('cache-control'),'no-store'); assert.equal(data.limit,10); assert.equal(data.alerts.length,3);
    assert.equal(data.alerts[0].name,'노가다 목장갑'); assert.equal(data.alerts.find(a=>a.intent==='any').dm_ready,false);
    assert(!JSON.stringify(data).includes('local-dm')); assert(!JSON.stringify(data).includes('user_id'));
    assert.match((await call(e,'OPTIONS','')).headers.get('access-control-allow-methods'),/PATCH/);
  } finally {e.sqlite.close();}
});
test('editing keeps buy/any intent, DM route and creation date; no-op edits keep delivery cooldown',async()=>{
  const {e,t}=await setup();
  try {
    const before=e.sqlite.prepare('SELECT * FROM discord_alerts WHERE item=1082000').get();
    assert.equal((await call(e,'PATCH',t,{item:1082000,price:3000000})).status,200);
    assert.equal(e.sqlite.prepare('SELECT sent_at FROM discord_alerts WHERE item=1082000').get().sent_at,before.sent_at);
    assert.equal((await call(e,'PATCH',t,{item:2070004,price:900000,intent:'sell',user_id:'999999999'})).status,200);
    const buy=e.sqlite.prepare('SELECT * FROM discord_alerts WHERE item=2070004').get(); assert.equal(buy.intent,'buy');assert.equal(buy.dm_channel,'local-dm');
    assert.equal((await call(e,'PATCH',t,{item:1082000,price:2500000})).status,200);
    const after=e.sqlite.prepare('SELECT * FROM discord_alerts WHERE item=1082000').get(); assert.equal(after.created_at,before.created_at); assert.equal(after.sent_at,before.sent_at);assert.equal(after.sent_price,null);
    assert.equal((await call(e,'PATCH',t,{item:1472018,price:1000000})).status,200);
    assert.equal(e.sqlite.prepare('SELECT intent FROM discord_alerts WHERE item=1472018').get().intent,'any');
    assert.equal((await call(e,'PATCH',t,{item:2070004,price:null})).status,200);
    assert.equal(e.sqlite.prepare('SELECT price FROM discord_alerts WHERE item=2070004').get().price,null);
  } finally {e.sqlite.close();}
});
test('edits reject invalid prices, never create alerts, and cannot edit or delete another account’s alerts',async()=>{
  const {e,t}=await setup();
  try {
    for(const price of [0,-1,1.5,10000000001,'3m','',true,{},[]]) assert.equal((await call(e,'PATCH',t,{item:1082000,price})).status,400,JSON.stringify(price));
    assert.equal((await call(e,'PATCH',t,{item:1082000})).status,400);
    const other=await signSession(e.DISCORD_CLIENT_SECRET,{id:'987654321'});
    assert.equal((await call(e,'PATCH',other,{item:1082000,price:1})).status,404);
    assert.equal((await (await call(e,'DELETE',other,undefined,'item=1082000')).json()).ok,false);
    assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM discord_alerts').get().n,3);
    assert.equal((await (await call(e,'DELETE',t,undefined,'item=1082000')).json()).ok,true);
    assert.equal((await (await call(e,'GET',t)).json()).alerts.length,2);
  } finally {e.sqlite.close();}
});
test('prices accept Korean and English amounts and reject partially parsed input',()=>{
  for(const [input,expected] of [['',null],['  ',null],['3m',3000000],['300만',3000000],['1억2천만',120000000],['3,000,000',3000000],['1.5m',1500000],['500k',500000],['100억',1e10]]) assert.equal(parseAlertPrice(input),expected,input);
  for(const input of ['0','-1','3mesos','10abc','1.5','3m!','100억1만']) assert.equal(parseAlertPrice(input),undefined,input);
  assert.equal(escapeAlertHtml('<img onerror="bad">'), '&lt;img onerror=&quot;bad&quot;&gt;');
});
