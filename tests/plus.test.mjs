import test from 'node:test';
import assert from 'node:assert/strict';
import {plusEnv,seedDeals} from './helpers/plus-env.mjs';
import {signSession} from '../worker/src/account.js';
import {handlePlus,entitlement,recordPayment,billingMethods,nextMonth,renewPlus} from '../worker/src/plus-billing.js';
import {findDeals,dealDistribution} from '../worker/src/plus-deals.js';
const user='123456789',other='987654321';
const request=(path,token='',body)=>new Request('https://local.invalid'+path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`},...(body?{body:JSON.stringify(body)}:{})});
const order=(env,id='order-1',method='tosspay',test=0)=>{const now=Date.now();env.sqlite.prepare('INSERT INTO plus_orders(id,user_id,method,amount,currency,created,expires,consent,test) VALUES(?,?,?,?,?,?,?,?,?)').run(id,user,method,2900,'KRW',now,now+3600000,'month-pass-v1',test);return env.sqlite.prepare('SELECT * FROM plus_orders WHERE id=?').get(id);};
const payment=(o,status='DONE')=>({orderId:o.id,paymentKey:'payment-'+o.id,currency:'KRW',totalAmount:2900,status,approvedAt:new Date().toISOString()});
const setup=async()=>{const e=plusEnv();seedDeals(e);return {e,t:await signSession(e.DISCORD_CLIENT_SECRET,{id:user})};};
test('Plus keeps subscriber listings off anonymous and expired responses, ignores client account data',async()=>{
 const {e,t}=await setup();try{
  const anonymous=await handlePlus(request('/plus/dashboard'),e,{}),locked=await anonymous.json();assert(locked.count>0);assert.equal(locked.deals,undefined);assert.equal(locked.locked,true);assert.match(anonymous.headers.get('cache-control'),/no-store/);
  const o=order(e);await recordPayment(e,o,payment(o));const d=await (await handlePlus(request('/plus/dashboard',t),e,{})).json();assert(d.deals.length>0);
  const otherToken=await signSession(e.DISCORD_CLIENT_SECRET,{id:other});assert.equal((await (await handlePlus(request('/plus/dashboard',otherToken),e,{})).json()).deals,undefined);
  e.sqlite.prepare('UPDATE plus_orders SET period_end=?').run(Date.now()-1);assert.equal((await entitlement(e,user)).active,false);
 }finally{e.sqlite.close();}
});
test('private chart and listings never leak through forged browser claims, cached data or ended access',async()=>{
 const {e,t}=await setup();
 try{
  const o=order(e);await recordPayment(e,o,payment(o));
  const paid=await (await handlePlus(request('/plus/dashboard',t),e,{})).json();
  assert(paid.chart.total>0);assert.equal(paid.chart.buckets.reduce((n,b)=>n+b.count,0),paid.deals.length);
  // Warmed premium cache and future private fields cannot bleed into the public response.
  const cache=e.sqlite.prepare("SELECT json FROM snapshots WHERE key='plus-deals-v1'").get();
  e.sqlite.prepare("UPDATE snapshots SET json=? WHERE key='plus-deals-v1'").run(JSON.stringify({...JSON.parse(cache.json),privateChart:'private-marker',seller:'private-seller'}));
  const foreign=await signSession(e.DISCORD_CLIENT_SECRET,{id:other});
  const expired=await signSession(e.DISCORD_CLIENT_SECRET,{id:user},Date.now()-181*864e5);
  const forged=t.split('.')[0]+'.invalid-signature';
  for(const token of ['',foreign,expired,forged]){
   const r=await handlePlus(request('/plus/dashboard?active=true&subscriber=1&user_id='+user+'&chart=1',token),e,{});
   const body=await r.json();assert.equal(body.locked,true);assert.equal(body.access.active,false);
   assert.deepEqual(Object.keys(body).sort(),['access','at','count','items','locked','maxDiscount']);
   assert(!JSON.stringify(body).includes('Demo seller'));assert(!JSON.stringify(body).includes('private-'));
   assert.match(r.headers.get('cache-control'),/private, no-store/);assert.match(r.headers.get('vary'),/Authorization/);
  }
  for(const change of ["period_end=0","period_end=9999999999999,status='refunded'","status='paid',test=1"]){
   e.sqlite.exec('UPDATE plus_orders SET '+change);
   const body=await (await handlePlus(request('/plus/dashboard',t),e,{})).json();
   assert.equal(body.deals,undefined);assert.equal(body.chart,undefined);assert.equal(body.locked,true);
  }
 }finally{e.sqlite.close();}
});
test('discount chart uses the exact visible deal set and includes bucket boundaries',()=>{
 const chart=dealDistribution([20,29,30,39,40,49,50,80].map(discount=>({discount})));
 assert.deepEqual(chart.buckets.map(b=>b.count),[2,2,2,2]);assert.equal(chart.total,8);assert.equal(chart.medianDiscount,40);
 assert.equal(dealDistribution([]).medianDiscount,null);assert.equal(dealDistribution([]).total,0);
});
test('payment verification checks amount, currency, order, paid state; repeats do not extend and refunds revoke',async()=>{
 const {e}=await setup();try{const o=order(e),p=payment(o);
  for(const bad of [{...p,totalAmount:1},{...p,currency:'USD'},{...p,orderId:'another'},{...p,status:'WAITING_FOR_DEPOSIT'}])await assert.rejects(recordPayment(e,o,bad));
  await recordPayment(e,o,p);const before=await entitlement(e,user);assert(before.active);await recordPayment(e,o,{...p,approvedAt:new Date(Date.now()+864e5).toISOString()});assert.equal((await entitlement(e,user)).until,before.until);
  await recordPayment(e,o,{...p,status:'CANCELED'});assert.equal((await entitlement(e,user)).active,false);
  await recordPayment(e,o,p);assert.equal((await entitlement(e,user)).active,false);
 }finally{e.sqlite.close();}
});
test('test payments never grant live premium data and unconfigured methods are disabled',async()=>{
 const {e}=await setup();try{const o=order(e,'test-order','tosspay',1);await recordPayment(e,o,payment(o));assert.equal((await entitlement(e,user)).active,false);assert(billingMethods(e).every(m=>!m.enabled));
 e.BILLING_MODE='live';e.BILLING_CARD='on';e.TOSS_BILLING_CLIENT_KEY='test_ck_x';e.TOSS_BILLING_SECRET_KEY='test_sk_x';assert.equal(billingMethods(e)[0].enabled,false);
 }finally{e.sqlite.close();}
});
test('checkout requires login, explicit consent, server price, owner confirmation and duplicate reuse',async()=>{
 const {e,t}=await setup();try{Object.assign(e,{BILLING_MODE:'test',BILLING_TOSSPAY:'on',TOSS_CLIENT_KEY:'test_ck_x',TOSS_SECRET_KEY:'test_sk_x'});
 assert.equal((await handlePlus(request('/billing/order','',{method:'tosspay'}),e,{})).status,401);
 assert.equal((await handlePlus(request('/billing/order',t,{method:'tosspay',amount:1}),e,{})).status,400);
 const body={method:'tosspay',consent:'month-pass-v1',amount:1,currency:'USD'};
 const a=await (await handlePlus(request('/billing/order',t,body),e,{})).json(),b=await (await handlePlus(request('/billing/order',t,body),e,{})).json();assert.equal(a.id,b.id);assert.equal(a.amount,2900);assert.equal(a.currency,'KRW');
 const ot=await signSession(e.DISCORD_CLIENT_SECRET,{id:other});assert.equal((await handlePlus(request('/billing/confirm',ot,{orderId:a.id}),e,{})).status,404);
 assert.equal((await handlePlus(request('/billing/confirm',t,{orderId:a.id,amount:1,paymentKey:'fake'}),e,{})).status,400);
 }finally{e.sqlite.close();}
});
test('forged webhook cannot grant access; provider response is authoritative',async()=>{
 const {e}=await setup();try{const o=order(e);e.TOSS_SECRET_KEY='test_sk_x';e.PAYMENT_FETCH=async()=>new Response(JSON.stringify({...payment(o),status:'READY'}));
 const r=await handlePlus(request('/billing/webhook','',{data:{orderId:o.id,paymentKey:'fake',status:'DONE'}}),e,{});assert.equal(r.status,503);assert.equal((await entitlement(e,user)).active,false);
 }finally{e.sqlite.close();}
});
test('deal matching excludes sold, stale, gone and missing-option equipment; one seller cannot inflate baseline',()=>{
 const now=Date.now(),seen=new Date(now).toISOString().slice(0,19).replace('T',' '),rows=Array.from({length:7},(_,i)=>({id:i,item:2040804,price:i?100000:70000,sold:0,seen,seller:'seller-'+i,channel:1,room:1}));
 assert.equal(findDeals(rows,now).length,1);
 for(const patch of [{sold:1},{gone_at:seen},{seen:'2000-01-01 00:00:00'}])assert.equal(findDeals(rows.map((r,i)=>i?r:{...r,...patch}),now).length,0);
 assert.equal(findDeals(rows.map(r=>({...r,item:1082000})),now).length,0);
 assert.equal(findDeals(rows.map((r,i)=>({...r,seller:i?'same':'deal'})),now).length,0);
 const opts=JSON.stringify({stats:{PAD:8},used:5,slots:0});assert.equal(findDeals(rows.map(r=>({...r,item:1082000,opts})),now).length,1);
 assert.equal(findDeals(rows.map((r,i)=>({...r,item:1082000,opts:i?opts:JSON.stringify({stats:{PAD:3},used:5,slots:0})})),now).length,0);
});
test('calendar billing clamps month end and cancellation keeps paid access',async()=>{
 assert.equal(new Date(nextMonth(Date.parse('2027-01-31T10:00:00Z'))).toISOString(),'2027-02-28T10:00:00.000Z');
 const {e,t}=await setup();try{const o=order(e);await recordPayment(e,o,payment(o));e.sqlite.prepare('INSERT INTO plus_customers(user_id,customer_key,billing_key,renew,next_at,retry_at,created) VALUES(?,?,?,?,?,?,?)').run(user,'random-customer','secret-key',1,Date.now()+864e5,null,Date.now());
 assert.equal((await handlePlus(request('/billing/cancel',t,{}),e,{})).status,200);assert((await entitlement(e,user)).active);assert.equal(e.sqlite.prepare('SELECT renew,billing_key FROM plus_customers').get().billing_key,null);
 }finally{e.sqlite.close();}
});
test('concurrent checkout cannot create two open orders',async()=>{
 const {e,t}=await setup();try{Object.assign(e,{BILLING_MODE:'test',BILLING_TOSSPAY:'on',TOSS_CLIENT_KEY:'test_ck_x',TOSS_SECRET_KEY:'test_sk_x'});
 await Promise.all(Array.from({length:8},()=>handlePlus(request('/billing/order',t,{method:'tosspay',consent:'month-pass-v1'}),e,{})));
 assert.equal(e.sqlite.prepare('SELECT COUNT(*) AS n FROM plus_orders').get().n,1);
 }finally{e.sqlite.close();}
});
test('card issue and charge use processor confirmation; renewal retries reuse one order',async()=>{
 const {e,t}=await setup();try{Object.assign(e,{BILLING_MODE:'test',BILLING_CARD:'on',TOSS_BILLING_CLIENT_KEY:'test_ck_x',TOSS_BILLING_SECRET_KEY:'test_sk_x'});
 const o=await (await handlePlus(request('/billing/order',t,{method:'card',consent:'monthly-2900-v1'}),e,{})).json(),payments=new Map();let charges=0;
 e.PAYMENT_FETCH=async(url,init)=>{const p=new URL(url).pathname,b=init.body?JSON.parse(init.body):{};
 if(p.endsWith('/authorizations/issue'))return Response.json({billingKey:'private-billing',customerKey:b.customerKey});
 if(p.includes('/payments/orders/')){const id=p.split('/').at(-1);return payments.has(id)?Response.json(payments.get(id)):Response.json({code:'NOT_FOUND_PAYMENT'},{status:404});}
 if(p==='/v1/billing/private-billing'){charges++;const v={orderId:b.orderId,paymentKey:'p-'+b.orderId,currency:'KRW',totalAmount:b.amount,status:'DONE',approvedAt:new Date().toISOString()};payments.set(b.orderId,v);return Response.json(v);}throw Error('unexpected call');};
 const confirm={orderId:o.id,customerKey:o.customerKey,authKey:'auth-only'};
 assert.equal((await handlePlus(request('/billing/confirm',t,confirm),e,{})).status,200);assert.equal(charges,1);assert.equal((await entitlement(e,user)).active,false);
 assert.equal((await handlePlus(request('/billing/confirm',t,confirm),e,{})).status,200);assert.equal(charges,1);
 e.sqlite.prepare('UPDATE plus_customers SET next_at=?').run(Date.now()-1000);await Promise.all([renewPlus(e),renewPlus(e)]);assert.equal(charges,2);
 const history=await (await handlePlus(request('/billing/status',t),e,{})).text();assert(!history.includes('private-billing'));assert(!history.includes(o.customerKey));
 }finally{e.sqlite.close();}
});
test('PayPal uses the USD price and its own merchant key, ignoring browser supplied prices',async()=>{
 const {e,t}=await setup();try{Object.assign(e,{BILLING_MODE:'test',BILLING_PAYPAL:'on',TOSS_USD_CLIENT_KEY:'test_gck_usd',TOSS_USD_SECRET_KEY:'test_gsk_usd'});
 const o=await (await handlePlus(request('/billing/order',t,{method:'paypal',consent:'month-pass-v1',amount:0.01}),e,{})).json();assert.equal(o.amount,2);assert.equal(o.currency,'USD');assert.equal(o.clientKey,'test_gck_usd');
 e.PAYMENT_FETCH=async(url,init)=>{assert.equal(init.headers.Authorization,`Basic ${btoa('test_gsk_usd:')}`);return Response.json({orderId:o.id,paymentKey:'paypal-paid',currency:'USD',totalAmount:2,status:'DONE',approvedAt:new Date().toISOString()});};
 const result=await handlePlus(request('/billing/confirm',t,{orderId:o.id,paymentKey:'paypal-paid',amount:2}),e,{});assert.equal(result.status,200);assert.equal((await result.json()).test,true);assert.equal((await entitlement(e,user)).active,false);
 }finally{e.sqlite.close();}
});

test('deals must save at least MIN_SAVING meso and the biggest saving comes first',()=>{
 const now=Date.now(),seen=new Date(now).toISOString().slice(0,19).replace('T',' ');
 const shop=(item,ref,deal)=>Array.from({length:7},(_,i)=>({id:item*10+i,item,price:i?ref:deal,sold:0,seen,seller:`s${item}-${i}`,channel:1,room:1}));
 const d=findDeals([...shop(4000012,45,18),...shop(2040002,30000,20000),...shop(2040804,400000,150000)],now);
 assert.deepEqual(d.map(x=>x.item),[2040804,2040002]);
});

test('deals: a better copy caps the reference, near-copies fill in, and one seller\'s identical copies are one line',()=>{
 const now=Date.now(),seen=new Date(now-60000).toISOString().slice(0,19).replace('T',' ');
 const o=(MAD,ups=0)=>JSON.stringify({stats:{MAD},slots:0,used:5,ups}),row=(id,price,seller,opts)=>({id,item:1082000,price,sold:0,seen,seller,opts,channel:1,room:1});
 const asks=[...Array(6)].map((_,i)=>row(10+i,9000000,'a'+i,o(8)));
 assert.equal(findDeals([row(1,3000000,'me',o(8)),...asks],now)[0].reference,9000000);
 // 12 attack for 3.3M: paying 3M for 8 attack is no deal.
 assert.equal(findDeals([row(1,3000000,'me',o(8)),...asks,row(2,3300000,'b',o(12))],now).some(d=>d.id===1),false);
 // Only two identical copies, but five sellers ask more for worse ones.
 const worse=[...Array(5)].map((_,i)=>row(30+i,2000000,'w'+i,o(7,i)));
 assert.equal(findDeals([row(1,1000000,'me',o(9)),...worse],now)[0].reference,2000000);
 assert.deepEqual(findDeals([row(1,3000000,'me',o(8)),row(3,2900000,'me',o(8)),...asks],now).map(d=>d.id),[3]);
});
test('deals read the whole 24 h in parts; members see a new find and lose a sold one before the next cron run',async()=>{
 const {refreshDeals,liveDeals}=await import('../worker/src/plus-deals.js');
 const e=plusEnv(),now=Date.now(),at=ms=>new Date(now-ms).toISOString().slice(0,19).replace('T',' ');
 const add=(item,price,seller,ms)=>e.sqlite.prepare("INSERT INTO listings(item,price,sold,seller,channel,room,last_seen) VALUES(?,?,0,?,1,1,?)").run(item,price,seller,at(ms));
 [1,5,9,14,19,23].forEach((h,i)=>add(2040804,400000,'s'+i,h*36e5));add(2040804,150000,'deal',30*60000);
 const base=await refreshDeals(e,now);assert.deepEqual(base.deals.map(d=>[d.seller,d.sellers]),[['deal',6]]);
 add(2040804,200000,'late',-120000);e.sqlite.prepare("UPDATE listings SET sold=1 WHERE seller='deal'").run();
 assert.deepEqual((await liveDeals(e,now+180000)).deals.map(d=>d.seller),['late']);
});

test('deals: joke asks set no going rate, and a price other shops undercut is no deal',()=>{
 const now=Date.now(),seen=new Date(now-60000).toISOString().slice(0,19).replace('T',' ');
 const run=prices=>findDeals(prices.map((price,i)=>({id:i+1,item:2040804,price,sold:0,seen,seller:'s'+i,channel:1,room:1})),now).map(d=>d.price);
 assert.deepEqual(run([40,999,9999999,1111111111,1234567890,2000000000]),[]);
 assert.deepEqual(run([35000,10000,20000,25000,60000,60000,60000,60000,60000]),[20000]); // 10,000 is over 80% off: a bait or a missing digit
 // 몽둥이 (12/23): shops at 67 and 1,999 beside 35,000s are no 35,000 item.
 assert.deepEqual(run([40,67,1999,5000,14999,35000,35000,50000,60000,90000]),[]);
});
