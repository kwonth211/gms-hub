import test from 'node:test';
import assert from 'node:assert/strict';
import {plusEnv} from './helpers/plus-env.mjs';
import {signSession} from '../worker/src/account.js';
import {handlePlus,entitlement} from '../worker/src/plus-billing.js';
import {handleBankAdmin} from '../worker/src/bank-transfer.js';
const user='123456789';
const req=(path,token,body)=>new Request('https://local.invalid'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token},...(body?{body:JSON.stringify(body)}:{})});
const admin=(e,body)=>handleBankAdmin(new Request('https://local.invalid/internal/bank',{method:'POST',body:JSON.stringify({token:'dash-key',...body})}),e,['https://gms-hub.com']);
async function setup(){
 const e=plusEnv();Object.assign(e,{BILLING_BACKEND:'direct',BILLING_MODE:'live',BILLING_BANK:'on',DASH_TOKEN:'dash-key'});
 return {e,t:await signSession(e.DISCORD_CLIENT_SECRET,{id:user,name:'Buyer'})};
}
test('bank transfer stays off until the owner saves an account, then a confirmed deposit turns Plus on for a month',async()=>{
 const {e,t}=await setup();try{
  let s=await (await handlePlus(req('/billing/status',t),e,{})).json();
  assert.equal(s.methods.find(m=>m.id==='bank').enabled,false);
  assert.equal((await handlePlus(req('/billing/bank',t,{depositor:'권구매',consent:'month-pass-v1'}),e,{})).status,503);
  assert.equal((await admin(e,{token:'wrong',action:'list'})).status,403);
  assert.equal((await admin(e,{action:'account',bank:'국민은행',holder:'훅스',number:'000-00-0000000'})).status,200);
  s=await (await handlePlus(req('/billing/status',t),e,{})).json();
  assert.equal(s.methods.find(m=>m.id==='bank').enabled,true);
  assert.equal(s.bank,null);
  const r=await handlePlus(req('/billing/bank',t,{depositor:'권구매',consent:'month-pass-v1'}),e,{});
  const body=await r.json();assert.equal(r.status,200,JSON.stringify(body));
  assert.equal(body.bank.depositor,'권구매');assert.equal(body.bank.account.bank,'국민은행');assert.equal(body.bank.amount,2900);
  // A second request updates the name instead of opening a second order.
  await handlePlus(req('/billing/bank',t,{depositor:'권구매2',consent:'month-pass-v1'}),e,{});
  assert.equal(e.sqlite.prepare("SELECT COUNT(*) n FROM plus_orders WHERE method='bank'").get().n,1);
  assert.equal((await entitlement(e,user)).active,false);
  const list=await (await admin(e,{action:'list'})).json();
  assert.equal(list.orders.length,1);assert.equal(list.orders[0].depositor,'권구매2');
  assert.equal((await admin(e,{action:'confirm',id:list.orders[0].id})).status,200);
  const access=await entitlement(e,user);assert.equal(access.active,true);
  assert(access.until-Date.now()>27*864e5);
  s=await (await handlePlus(req('/billing/status',t),e,{})).json();
  assert.equal(s.bank,null);assert.equal(s.history[0].status,'paid');
 }finally{e.sqlite.close();}
});
test('a buyer can cancel an open bank request and an unconfirmed request expires after one day',async()=>{
 const {e,t}=await setup();try{
  await admin(e,{action:'account',bank:'국민은행',holder:'훅스',number:'000-00-0000000'});
  const {bank}=await (await handlePlus(req('/billing/bank',t,{depositor:'권구매',consent:'month-pass-v1'}),e,{})).json();
  assert.equal((await handlePlus(req('/billing/abandon',t,{orderId:bank.id}),e,{})).status,200);
  assert.equal(e.sqlite.prepare('SELECT status FROM plus_orders WHERE id=?').get(bank.id).status,'cancelled');
  const again=(await (await handlePlus(req('/billing/bank',t,{depositor:'권구매',consent:'month-pass-v1'}),e,{})).json()).bank;
  e.sqlite.prepare('UPDATE plus_orders SET expires=? WHERE id=?').run(Date.now()-1,again.id);
  const s=await (await handlePlus(req('/billing/status',t),e,{})).json();
  assert.equal(s.bank,null);
  assert.equal(e.sqlite.prepare('SELECT status FROM plus_orders WHERE id=?').get(again.id).status,'expired');
  const short=await handlePlus(req('/billing/bank',t,{depositor:'a',consent:'month-pass-v1'}),e,{});
  assert.notEqual(short.status,200);
 }finally{e.sqlite.close();}
});

test('the Plus start DM names the end date in KST and the three Plus perks', async () => {
  const { plusStartedText } = await import('../worker/src/bank-transfer.js');
  const t = plusStartedText(Date.UTC(2027, 0, 15, 0, 33));
  assert.match(t, /1월 15일까지/);
  assert.match(t, /alerts/); assert.match(t, /tools\/market/); assert.match(t, /ko\/plus/);
});
