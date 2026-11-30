import test from 'node:test';
import assert from 'node:assert/strict';
import {plusEnv} from './helpers/plus-env.mjs';
import {signSession} from '../worker/src/account.js';
import {handlePlus,entitlement} from '../worker/src/plus-billing.js';
import {directMethods,paymentHash} from '../worker/src/direct-payments.js';
const user='123456789';
const req=(path,token,body)=>new Request('https://local.invalid'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token},...(body?{body:JSON.stringify(body)}:{})});
const date=n=>new Date(n+9*3600000).toISOString().slice(0,19).replace(/[-T:]/g,'');
async function setup(provider='payapp'){
 const e=plusEnv();Object.assign(e,{BILLING_BACKEND:'direct',BILLING_MODE:provider==='paypal'?'test':'live',BILLING_CARD:'on',BILLING_TOSSPAY:'on',BILLING_KAKAOPAY:'on',BILLING_PAYPAL:'on',PAYAPP_USER_ID:'merchant',PAYAPP_LINK_KEY:'private-link',PAYAPP_LINK_VALUE:'private-value',PAYAPP_REQUEST_KEY:'private-request',PAYPAL_CLIENT_ID:'paypal-client',PAYPAL_CLIENT_SECRET:'paypal-secret',PAYPAL_MERCHANT_ID:'merchant-paypal',PAYPAL_WEBHOOK_ID:'webhook-1',PAYPAL_ENV:'sandbox'});
 e.BILLING_TEST_USERS=user;
 return {e,t:await signSession(e.DISCORD_CLIENT_SECRET,{id:user})};
}
async function order(e,t,method='tosspay') {
 const r=await handlePlus(req('/billing/order',t,{method,phone:'01012345678',consent:method==='card'?'monthly-2900-v1':'month-pass-v1',amount:1}),e,{});
 const body=await r.json();assert.equal(r.status,200,JSON.stringify(body));return body;
}
async function notify(e,o,patch={}){
 const p=e.sqlite.prepare('SELECT * FROM plus_provider_orders WHERE order_id=?').get(o.id);
 const b={userid:e.PAYAPP_USER_ID,linkkey:e.PAYAPP_LINK_KEY,linkval:e.PAYAPP_LINK_VALUE,responsedate:date(Date.now()),price:'2900',pay_state:'4',pay_type:'25',var1:o.id,var2:p.nonce,mul_no:p.provider_id,pay_date:date(Date.now()),...patch};
 b.hash=await paymentHash(b.userid+b.responsedate+e.PAYAPP_REQUEST_KEY);
 return handlePlus(new Request('https://local.invalid/billing/payapp/webhook',{method:'POST',body:new URLSearchParams(b)}),e,{});
}
test('direct methods require credentials, explicit switches and matching environment; PayApp has no public sandbox',async()=>{
 const {e}=await setup();try{
  assert(directMethods(e).find(m=>m.id==='tosspay').enabled);
  assert(!directMethods(e).find(m=>m.id==='paypal').enabled);
  e.BILLING_MODE='test';assert(!directMethods(e).find(m=>m.id==='tosspay').enabled);assert(directMethods(e).find(m=>m.id==='paypal').enabled);
  e.PAYPAL_WEBHOOK_ID='';assert(!directMethods(e).find(m=>m.id==='paypal').enabled);
  e.BILLING_MODE='off';assert(directMethods(e).every(m=>!m.enabled));
 }finally{e.sqlite.close();}
});
test('sandbox checkout is available only to listed accounts and stays closed by default',async()=>{
 const {e,t}=await setup('paypal');let calls=0;e.PAYMENT_FETCH=async()=>{calls++;throw Error('unexpected request');};
 try{
  const other=await signSession(e.DISCORD_CLIENT_SECRET,{id:'987654321'});
  for(const token of ['',other]){
   const status=await (await handlePlus(req('/billing/status',token),e,{})).json();
   assert.equal(status.mode,'off');assert(status.methods.every(m=>!m.enabled));
   assert.notEqual((await handlePlus(req('/billing/order',token,{method:'paypal',consent:'month-pass-v1'}),e,{})).status,200);
   assert.notEqual((await handlePlus(req('/billing/confirm',token,{orderId:'anything'}),e,{})).status,200);
  }
  let status=await (await handlePlus(req('/billing/status',t),e,{})).json();
  assert.equal(status.mode,'test');assert(status.methods.find(m=>m.id==='paypal').enabled);
  e.BILLING_TEST_USERS='';status=await (await handlePlus(req('/billing/status',t),e,{})).json();
  assert.equal(status.mode,'off');assert(status.methods.every(m=>!m.enabled));assert.equal(calls,0);
 }finally{e.sqlite.close();}
});
test('live launch check hides checkout from other accounts without making live orders sandbox orders',async()=>{
 const {e,t}=await setup();e.BILLING_LAUNCH_CHECK='on';let calls=0;
 e.PAYMENT_FETCH=async()=>{calls++;return new Response('state=1&mul_no=301&payurl=https%3A%2F%2Fpayapp.kr%2Fcheckout');};
 try{
  const other=await signSession(e.DISCORD_CLIENT_SECRET,{id:'987654321'});
  for(const token of ['',other]){
   const status=await(await handlePlus(req('/billing/status',token),e,{})).json();
   assert.equal(status.mode,'off');assert(status.methods.every(m=>!m.enabled));
   assert.notEqual((await handlePlus(req('/billing/order',token,{method:'tosspay',phone:'01012345678',consent:'month-pass-v1'}),e,{})).status,200);
  }
  assert.equal(calls,0);
  const o=await order(e,t);assert.equal(e.sqlite.prepare('SELECT test FROM plus_orders WHERE id=?').get(o.id).test,0);
  assert.equal((await notify(e,o)).status,200);assert((await entitlement(e,user)).active);
  e.BILLING_LAUNCH_CHECK='off';
  const publicStatus=await(await handlePlus(req('/billing/status',other),e,{})).json();
  assert.equal(publicStatus.mode,'live');assert(publicStatus.methods.find(m=>m.id==='tosspay').enabled);
 }finally{e.sqlite.close();}
});
test('PayApp fixes price, suppresses SMS, keeps phone and secrets out of storage and browser, reuses a checkout',async()=>{
 const {e,t}=await setup();let calls=0;
 try{e.PAYMENT_FETCH=async(url,init)=>{calls++;assert.equal(url,'https://api.payapp.kr/oapi/v2');const b=new URLSearchParams(init.body);assert.equal(b.get('price'),'2900');assert.equal(b.get('smsuse'),'n');assert.equal(b.get('openpaytype'),'tosspay');assert.equal(b.get('hash'),await paymentHash('merchant'+b.get('requestdate')+'private-request'));return new Response('state=1&mul_no=100&payurl=https%3A%2F%2Fpayapp.kr%2Fcheckout100');};
  const o=await order(e,t),again=await order(e,t);assert.equal(o.id,again.id);assert.equal(calls,1);
  const serialized=JSON.stringify(o);assert(!/private-|01012345678/.test(serialized));
  const rows=JSON.stringify(e.sqlite.prepare('SELECT * FROM plus_orders').all());assert(!rows.includes('01012345678'));
  assert.equal((await entitlement(e,user)).active,false);
  await notify(e,o);assert((await entitlement(e,user)).active);
  const until=(await entitlement(e,user)).until;await notify(e,o,{pay_date:date(Date.now()+60000)});assert.equal((await entitlement(e,user)).until,until);
  assert.equal((await notify(e,o,{price:'1'})).status,503);
  await notify(e,o,{pay_state:'9'});assert.equal((await entitlement(e,user)).active,false);
  await notify(e,o);assert.equal((await entitlement(e,user)).active,false);
 }finally{e.sqlite.close();}
});
test('a forged PayApp callback or wrong transaction cannot grant access',async()=>{
 const {e,t}=await setup();try{e.PAYMENT_FETCH=async()=>new Response('state=1&mul_no=101&payurl=https%3A%2F%2Fpayapp.kr%2Fx');const o=await order(e,t);
 for(const b of [{linkval:'fake'},{var2:'fake'},{mul_no:'999'},{pay_type:'15'},{userid:'other'}])assert.notEqual((await notify(e,o,b)).status,200);
 assert.equal((await entitlement(e,user)).active,false);
 const other=await signSession(e.DISCORD_CLIENT_SECRET,{id:'987654321'});assert.notEqual((await handlePlus(req('/billing/confirm',other,{orderId:o.id}),e,{})).status,200);
 }finally{e.sqlite.close();}
});
test('concurrent PayApp creation and an unknown network outcome never create duplicate provider requests',async()=>{
 const {e,t}=await setup();let calls=0;try{e.PAYMENT_FETCH=async()=>{calls++;throw Error('timeout');};
 const body={method:'tosspay',phone:'01012345678',consent:'month-pass-v1'};
 await Promise.all(Array.from({length:6},()=>handlePlus(req('/billing/order',t,body),e,{})));
 await handlePlus(req('/billing/order',t,body),e,{});assert.equal(calls,1);assert.equal((await entitlement(e,user)).active,false);
 }finally{e.sqlite.close();}
});
test('PayApp monthly receipts are unique, cancellation reaches the processor, delayed events cannot restart renewal',async()=>{
 const {e,t}=await setup();const calls=[];try{e.PAYMENT_FETCH=async(url,init)=>{const b=Object.fromEntries(new URLSearchParams(init.body));calls.push(b);return new Response(b.cmd==='rebillRegist'?'state=1&rebill_no=200&payurl=https%3A%2F%2Fpayapp.kr%2Fsubscription':'state=1');};
 const o=await order(e,t,'card');assert.equal(calls[0].goodprice,'2900');assert.equal(calls[0].rebillCycleType,'Month');
 await notify(e,o,{rebill_no:'200',mul_no:'201',pay_type:'1'});const next=e.sqlite.prepare('SELECT next_at FROM plus_customers').get().next_at;
 await notify(e,o,{rebill_no:'200',mul_no:'201',pay_type:'1',pay_date:date(Date.now()+60000)});
 assert.equal(e.sqlite.prepare('SELECT next_at FROM plus_customers').get().next_at,next);
 assert.equal(e.sqlite.prepare("SELECT COUNT(*) n FROM plus_orders WHERE status='paid'").get().n,1);const until=(await entitlement(e,user)).until;
 assert.equal((await handlePlus(req('/billing/cancel',t,{}),e,{})).status,200);assert.equal(calls.at(-1).cmd,'rebillCancel');assert.equal((await entitlement(e,user)).until,until);
 await notify(e,o,{rebill_no:'200',mul_no:'201',pay_type:'1'});assert.equal(e.sqlite.prepare('SELECT renew FROM plus_customers').get().renew,0);
 await notify(e,o,{rebill_no:'200',mul_no:'202',pay_type:'1',pay_state:'9'});await notify(e,o,{rebill_no:'200',mul_no:'202',pay_type:'1'});
 assert.equal(e.sqlite.prepare("SELECT status FROM plus_orders WHERE payment_key='payapp:202'").get().status,'refunded');
 }finally{e.sqlite.close();}
});
test('closing a PayApp unpaid checkout only cancels requests, never refunds an already paid order',async()=>{
 const {e,t}=await setup();const calls=[];try{e.PAYMENT_FETCH=async(url,init)=>{const b=Object.fromEntries(new URLSearchParams(init.body));calls.push(b);return new Response(b.cmd==='payrequest'?'state=1&mul_no=300&payurl=https%3A%2F%2Fpayapp.kr%2Fx':'state=1');};const o=await order(e,t);
 assert.equal((await handlePlus(req('/billing/abandon',t,{orderId:o.id}),e,{})).status,200);assert.equal(calls.at(-1).cancelmode,'ready');assert.equal((await entitlement(e,user)).active,false);
 }finally{e.sqlite.close();}
});
test('PayPal direct checkout verifies merchant, USD amount and capture; sandbox never grants live access',async()=>{
 const {e,t}=await setup('paypal');let saved, captured=false,captures=0;const ids=[];
 try{e.PAYMENT_FETCH=async(url,init)=>{const p=new URL(url).pathname;if(p==='/v1/oauth2/token')return Response.json({access_token:'token'});
 if(p==='/v2/checkout/orders'){saved=JSON.parse(init.body);assert.equal(saved.purchase_units[0].amount.value,'2.00');return Response.json({id:'PP1',links:[{rel:'payer-action',href:'https://www.sandbox.paypal.com/checkoutnow?token=PP1'}]});}
 if(p.endsWith('/capture')){captures++;captured=true;ids.push(init.headers['PayPal-Request-Id']);}
 if(p==='/v2/payments/captures/CAP1')return Response.json({id:'CAP1',status:'COMPLETED',amount:{currency_code:'USD',value:'2.00'},create_time:new Date().toISOString()});
 return Response.json({id:'PP1',intent:'CAPTURE',status:captured?'COMPLETED':'APPROVED',purchase_units:[{...saved.purchase_units[0],...(captured?{payments:{captures:[{id:'CAP1'}]}}:{})}]});};
 const o=await order(e,t,'paypal');let r=await handlePlus(req('/billing/confirm',t,{orderId:o.id,paymentKey:'attacker',amount:1}),e,{});assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).test,true);assert.equal(captures,1);assert.equal(ids[0],o.id);assert.equal((await entitlement(e,user)).active,false);
 await handlePlus(req('/billing/confirm',t,{orderId:o.id}),e,{});assert.equal(captures,1);
 const history=await (await handlePlus(req('/billing/status',t),e,{})).text();assert(!history.includes('paypal-secret'));
 }finally{e.sqlite.close();}
});
test('invalid PayPal webhook signature cannot mutate an order',async()=>{
 const {e}=await setup('paypal');try{e.PAYMENT_FETCH=async url=>Response.json(url.endsWith('/token')?{access_token:'token'}:{verification_status:'FAILURE'});
 const r=await handlePlus(req('/billing/paypal/webhook','',{event_type:'CHECKOUT.ORDER.APPROVED',resource:{id:'attacker'}}),e,{});assert.notEqual(r.status,200);assert.equal((await entitlement(e,user)).active,false);
 }finally{e.sqlite.close();}
});
test('PayPal rejects a substituted merchant and amount, then refunds through a verified capture link',async()=>{
 const {e,t}=await setup('paypal');let unit,captured=false,wrong='merchant',refunded=false,signature='SUCCESS';
 e.BILLING_MODE='live';e.PAYPAL_ENV='live';
 try{e.PAYMENT_FETCH=async(url,init)=>{const path=new URL(url).pathname;
  if(path==='/v1/oauth2/token')return Response.json({access_token:'token'});
  if(path==='/v1/notifications/verify-webhook-signature')return Response.json({verification_status:signature});
  if(path==='/v2/checkout/orders'){unit=JSON.parse(init.body).purchase_units[0];return Response.json({id:'LIVE1',links:[{rel:'payer-action',href:'https://www.paypal.com/checkoutnow?token=LIVE1'}]});}
  if(path.endsWith('/capture'))captured=true;
  if(path==='/v2/payments/captures/CAPTURE1')return Response.json({id:'CAPTURE1',status:refunded?'PARTIALLY_REFUNDED':'COMPLETED',amount:{currency_code:'USD',value:'2.00'},create_time:new Date().toISOString()});
  return Response.json({id:'LIVE1',intent:'CAPTURE',status:captured?'COMPLETED':'APPROVED',purchase_units:[{...unit,...(wrong==='merchant'?{payee:{merchant_id:'other'}}:{}),...(wrong==='amount'?{amount:{currency_code:'USD',value:'0.01'}}:{}),...(captured?{payments:{captures:[{id:'CAPTURE1'}]}}:{})}]});};
  const o=await order(e,t,'paypal');
  for(const kind of ['merchant','amount']){wrong=kind;assert.notEqual((await handlePlus(req('/billing/confirm',t,{orderId:o.id}),e,{})).status,200);assert.equal(captured,false);}
  wrong='';assert.equal((await handlePlus(req('/billing/confirm',t,{orderId:o.id}),e,{})).status,200);assert.equal((await entitlement(e,user)).active,true);
  const event={event_type:'PAYMENT.CAPTURE.REFUNDED',resource:{id:'REFUND1',links:[{rel:'up',href:'https://api.paypal.com/v2/payments/captures/CAPTURE1'}]}};
  refunded=true;signature='FAILURE';assert.notEqual((await handlePlus(req('/billing/paypal/webhook','',event),e,{})).status,200);assert.equal((await entitlement(e,user)).active,true);
  signature='SUCCESS';assert.equal((await handlePlus(req('/billing/paypal/webhook','',event),e,{})).status,200);assert.equal((await entitlement(e,user)).active,false);
  refunded=false;await handlePlus(req('/billing/confirm',t,{orderId:o.id}),e,{});assert.equal((await entitlement(e,user)).active,false);
 }finally{e.sqlite.close();}
});
