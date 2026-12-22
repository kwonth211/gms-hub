import {attributePlusOrder} from './plus-metrics.js';
import {entitlement} from './plus-access.js';
export {entitlement} from './plus-access.js';
import { directMethods, createDirectOrder, confirmDirectOrder, cancelDirectRenewal, cancelDirectCheckout, directWebhook } from './direct-payments.js';
import { readSession } from './account.js';
import { bankAccount, bankPending, createBankOrder, cancelBankOrder } from './bank-transfer.js';
import { loadDeals, liveDeals, dealDistribution } from './plus-deals.js';
const PRICE=2900, USD=2, SITE='https://gms-hub.com';
export function nextMonth(time){const d=new Date(time),day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));return +d;}
const keyFor=(env,method)=>method==='paypal'?env.TOSS_USD_SECRET_KEY:method==='card'?env.TOSS_BILLING_SECRET_KEY:env.TOSS_SECRET_KEY;
const clientFor=(env,method)=>method==='paypal'?env.TOSS_USD_CLIENT_KEY:method==='card'?env.TOSS_BILLING_CLIENT_KEY:env.TOSS_CLIENT_KEY;
export function billingMethods(env){
 if(env.BILLING_BACKEND==='direct')return directMethods(env);
 const prefix=env.BILLING_MODE==='live'?'live_':'test_';
 return ['card','tosspay','kakaopay','paypal'].map(id=>({id,amount:id==='paypal'?USD:PRICE,currency:id==='paypal'?'USD':'KRW',recurring:id==='card',enabled:['live','test'].includes(env.BILLING_MODE)&&env[`BILLING_${id.toUpperCase()}`]==='on'&&!!keyFor(env,id)?.startsWith(prefix)&&!!clientFor(env,id)?.startsWith(prefix)}));
}
const out=(data,cors,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,'Content-Type':'application/json','Cache-Control':'private, no-store','Vary':'Authorization, Origin','X-Content-Type-Options':'nosniff'}});
const first=(e,sql,...args)=>e.DB.prepare(sql).bind(...args).first();
const run=(e,sql,...args)=>e.DB.prepare(sql).bind(...args).run();
async function toss(env,method,path,body,id){
 const secret=keyFor(env,method);if(!secret)throw Error('unavailable');
 const response=await (env.PAYMENT_FETCH||fetch)(`https://api.tosspayments.com${path}`,{method:body?'POST':'GET',headers:{Authorization:`Basic ${btoa(secret+':')}`,'Content-Type':'application/json',...(id?{'Idempotency-Key':id}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
 const data=await response.json();if(!response.ok)throw Object.assign(Error('provider'),{providerCode:data.code});return data;
}
export async function recordPayment(env,order,payment){
 if(payment.orderId!==order.id||payment.currency!==order.currency||payment.totalAmount!==order.amount||!payment.paymentKey)throw Error('mismatch');
 if(payment.status==='CANCELED'||payment.status==='PARTIAL_CANCELED'){
   await run(env,"UPDATE plus_orders SET status='refunded' WHERE id=? AND status='paid'",order.id);
   await run(env,'UPDATE plus_customers SET renew=0 WHERE user_id=?',order.user_id);return false;
 }
 if(payment.status!=='DONE')throw Error('unpaid');
 const approved=Date.parse(payment.approvedAt);if(!Number.isFinite(approved))throw Error('mismatch');
 // Each order owns one immutable period; retries and duplicate webhook deliveries cannot extend it.
 const start=order.period_start??approved,end=order.period_end??nextMonth(start);
 await run(env,"UPDATE plus_orders SET status='paid',payment_key=?,period_start=?,period_end=? WHERE id=? AND status IN ('pending','processing')",payment.paymentKey,start,end,order.id);
 if(order.method==='card')await run(env,'UPDATE plus_customers SET next_at=? WHERE user_id=? AND (next_at IS NULL OR next_at<?)',end,order.user_id,end);
 return true;
}
async function customer(env,user){
 await run(env,'INSERT OR IGNORE INTO plus_customers(user_id,customer_key,created) VALUES(?,?,?)',user,crypto.randomUUID(),Date.now());
 return first(env,'SELECT * FROM plus_customers WHERE user_id=?',user);
}
async function lockOrder(env,o,renewal=false){
 const now=Date.now();return (await run(env,"UPDATE plus_orders SET locked_until=?,status='processing' WHERE id=? AND status IN ('pending','processing') AND locked_until<? AND (?=0 OR EXISTS(SELECT 1 FROM plus_customers WHERE user_id=plus_orders.user_id AND renew=1))",now+60000,o.id,now,renewal?1:0)).meta.changes>0;
}
async function charge(env,o,c){
 // Before every retry, look up the same order. Unknown outcomes never create a new order.
 let payment;try{payment=await toss(env,o.method,`/v1/payments/orders/${o.id}`);}catch(e){if(e.providerCode!=='NOT_FOUND_PAYMENT'&&e.providerCode!=='NOT_FOUND')throw e;}
 if(!payment)payment=await toss(env,'card',`/v1/billing/${encodeURIComponent(c.billing_key)}`,{customerKey:c.customer_key,amount:o.amount,orderId:o.id,orderName:'GMS Hub Plus · 1 month'},o.id);
 return recordPayment(env,o,payment);
}
export async function renewPlus(env){
 if(env.BILLING_BACKEND==='direct')return;
 if(!billingMethods(env).find(m=>m.id==='card')?.enabled)return;
 const now=Date.now();
 const {results}=await env.DB.prepare('SELECT * FROM plus_customers WHERE renew=1 AND billing_test=? AND billing_key IS NOT NULL AND next_at<=? AND (retry_at IS NULL OR retry_at<=?) LIMIT 20').bind(env.BILLING_MODE==='live'?0:1,now,now).all();
 for(const c of results){
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`${c.customer_key}:${c.next_at}`));
   const id='renew_'+Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('').slice(0,48);
   await run(env,"INSERT OR IGNORE INTO plus_orders(id,user_id,method,amount,currency,created,expires,period_start,period_end,consent,test) VALUES(?,?,'card',2900,'KRW',?,?,?,?,?,?)",id,c.user_id,now,now+7*864e5,c.next_at,nextMonth(c.next_at),'monthly-2900-v1',env.BILLING_MODE==='live'?0:1);
   const o=await first(env,'SELECT * FROM plus_orders WHERE id=?',id);
   if(!o)continue;
   if(o.status==='paid'){await run(env,'UPDATE plus_customers SET next_at=? WHERE user_id=?',o.period_end,c.user_id);continue;}
   if(now-o.created>7*864e5){await run(env,'UPDATE plus_customers SET renew=0 WHERE user_id=?',c.user_id);continue;}
   if(!o || !await lockOrder(env,o,true))continue;
   try{await charge(env,o,c);}catch{await run(env,'UPDATE plus_customers SET retry_at=? WHERE user_id=?',now+864e5,c.user_id);}finally{await run(env,'UPDATE plus_orders SET locked_until=0 WHERE id=?',o.id);}
 }
}
export async function handlePlus(req,env,cors,nameOf=()=>null){
 const headers={...cors,'Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
 if(req.method==='OPTIONS')return new Response(null,{headers});
 const url=new URL(req.url),path=url.pathname,now=Date.now();
 try{
  if(['/billing/paypal/webhook','/billing/payapp/webhook'].includes(path)&&req.method==='POST')return await directWebhook(req,env);
  if(path==='/billing/webhook'&&req.method==='POST'){
   // Never trust a webhook's status. Query the processor using our own stored order and credentials.
   const b=await req.json(),id=b?.data?.orderId;if(typeof id!=='string'||id.length>100)return out({ok:true},headers);
   const o=await first(env,'SELECT * FROM plus_orders WHERE id=?',id);if(!o)return out({ok:true},headers);
   const pk=o.payment_key||b.data.paymentKey;if(typeof pk!=='string'||pk.length>200)return out({ok:true},headers);
   const payment=await toss(env,o.method,`/v1/payments/${encodeURIComponent(pk)}`);
   await recordPayment(env,o,payment);return out({ok:true},headers);
  }
  const session=await readSession(env.DISCORD_CLIENT_SECRET,(req.headers.get('Authorization')||'').replace(/^Bearer\s+/i,''));
  // Sandbox and an optional live launch check are private to listed Discord accounts.
  const privateTest=env.BILLING_BACKEND==='direct'&&(env.BILLING_MODE==='test'||env.BILLING_LAUNCH_CHECK==='on');
  const testAllowed=!privateTest||!!session&&String(env.BILLING_TEST_USERS||'').split(',').map(s=>s.trim()).filter(Boolean).includes(session.u);
  const checkoutEnv=testAllowed?env:{...env,BILLING_MODE:'off'};
  const access=await entitlement(env,session?.u,now);
  if(path==='/plus/dashboard'&&req.method==='GET'){
   const data=await (access.active?liveDeals:loadDeals)(env,now),lang=url.searchParams.get('lang')==='ko'?'ko':'en';
   // Explicit public fields: adding a cached private field must never expose it to nonmembers.
   const summary={at:data.at,count:data.count,items:data.items,maxDiscount:data.maxDiscount};
   return out({...summary,access,...(access.active?{deals:data.deals.map(d=>({...d,name:nameOf(d.item,lang)||`#${d.item}`})),chart:dealDistribution(data.deals)}:{locked:true})},headers);
  }
  if(path==='/billing/status'&&req.method==='GET'){
   const c=session?await first(env,'SELECT renew,next_at FROM plus_customers WHERE user_id=?',session.u):null;
   const history=session?(await env.DB.prepare('SELECT id,method,amount,currency,status,created,period_end,test FROM plus_orders WHERE user_id=? ORDER BY created DESC LIMIT 8').bind(session.u).all()).results:[];
   // Bank transfer shows whenever checkout is live and the owner has saved the receiving account.
   const methods=billingMethods(checkoutEnv);
   if(env.BILLING_BACKEND==='direct'){const bank=checkoutEnv.BILLING_MODE==='live'&&env.BILLING_BANK==='on'&&!!await bankAccount(env).catch(()=>null);methods.push({id:'bank',provider:'bank',amount:PRICE,currency:'KRW',recurring:false,needsPhone:false,enabled:bank});}
   const bank=session?await bankPending(env,session.u).catch(()=>null):null;
   return out({access,loggedIn:!!session,renew:!!c?.renew,nextAt:c?.next_at,methods,bank,mode:checkoutEnv.BILLING_MODE||'off',backend:env.BILLING_BACKEND||'toss',history},headers);
  }
  if(!session)return out({error:'login'},headers,401);
  if(!testAllowed)return out({error:'unavailable'},headers,503);
  if(req.method!=='POST')return out({error:'method'},headers,405);
  let b;try{b=await req.json();}catch{return out({error:'invalid'},headers,400);}
  if(env.BILLING_BACKEND==='direct'){
   if(path==='/billing/bank'){if(env.BILLING_BANK!=='on'||checkoutEnv.BILLING_MODE!=='live')return out({error:'unavailable'},headers,503);const bank=await createBankOrder(env,session.u,b,access,session.n||session.name);try{await attributePlusOrder(env,bank.id,b.funnelId);}catch{}return out({bank},headers);}
   if(path==='/billing/abandon'){const bk=await first(env,"SELECT method FROM plus_orders WHERE id=? AND user_id=?",b.orderId,session.u);if(bk?.method==='bank'){await cancelBankOrder(env,session.u,b.orderId);return out({ok:true},headers);}await cancelDirectCheckout(env,session.u,b.orderId);return out({ok:true},headers);}
   if(path==='/billing/order'){const order=await createDirectOrder(env,session.u,b,access);try{await attributePlusOrder(env,order.id,b.funnelId);}catch{}return out(order,headers);}
   if(path==='/billing/confirm')return out({...await confirmDirectOrder(env,session.u,b),access:await entitlement(env,session.u)},headers);
   if(path==='/billing/cancel'){await cancelDirectRenewal(env,session.u);return out({ok:true,access},headers);}
  }
  if(path==='/billing/cancel'){
   // Cancelling stops future charges, retaining the already-paid period. No processor cancellation call is needed.
   const pending=await first(env,"SELECT id FROM plus_orders WHERE user_id=? AND locked_until>?",session.u,now);
   if(pending)return out({error:'processing'},headers,409);
   await run(env,'UPDATE plus_customers SET renew=0,billing_key=NULL WHERE user_id=?',session.u);
   return out({ok:true,access},headers);
  }
  if(path==='/billing/order'){
   const method=billingMethods(env).find(m=>m.id===b.method);
   if(!method?.enabled)return out({error:'unavailable'},headers,503);
   if(b.consent!==(method.recurring?'monthly-2900-v1':'month-pass-v1'))return out({error:'consent'},headers,400);
   if(access.active)return out({error:'active'},headers,409);
   const c=await customer(env,session.u);
   await run(env,"UPDATE plus_orders SET status='expired' WHERE user_id=? AND status='pending' AND expires<? AND locked_until<?",session.u,now,now);
   // Reuse an unexpired order. One open purchase per account, including other tabs/methods.
   let order=await first(env,"SELECT * FROM plus_orders WHERE user_id=? AND status IN ('pending','processing') AND expires>? ORDER BY created DESC LIMIT 1",session.u,now);
   if(order&&order.method!==method.id)return out({error:'pending'},headers,409);
   if(!order){
    const id=crypto.randomUUID();
    await run(env,'INSERT OR IGNORE INTO plus_orders(id,user_id,method,amount,currency,created,expires,consent,test) VALUES(?,?,?,?,?,?,?,?,?)',id,session.u,method.id,method.amount,method.currency,now,now+30*60e3,b.consent,env.BILLING_MODE==='live'?0:1);
    order=await first(env,"SELECT * FROM plus_orders WHERE user_id=? AND status IN ('pending','processing') ORDER BY created DESC LIMIT 1",session.u);
    if(!order || order.method!==method.id || order.expires<now)return out({error:'pending'},headers,409);
   }
   const lang=b.lang==='ko'?'ko':'en',base=`${SITE}/${lang}/subscribe/`;
   return out({id:order.id,method:order.method,amount:order.amount,currency:order.currency,customerKey:c.customer_key,clientKey:clientFor(env,order.method),successUrl:`${base}?result=success&order=${order.id}`,failUrl:`${base}?result=fail`,variantKey:env.TOSS_PAYPAL_VARIANT||'PAYPAL',test:order.test===1},headers);
  }
  if(path==='/billing/confirm'){
   if(typeof b.orderId!=='string')return out({error:'invalid'},headers,400);
   const o=await first(env,'SELECT * FROM plus_orders WHERE id=? AND user_id=?',b.orderId,session.u);
   if(!o)return out({error:'missing'},headers,404);
   if(o.status==='paid')return out({ok:true,test:!!o.test,access:await entitlement(env,session.u)},headers);
   if(o.test!==(env.BILLING_MODE==='live'?0:1))return out({error:'unavailable'},headers,503);
   if(!['pending','processing'].includes(o.status))return out({error:'expired'},headers,400);
   if(o.expires<now)return out({error:'expired'},headers,400);
   if(!billingMethods(env).find(m=>m.id===o.method)?.enabled)return out({error:'unavailable'},headers,503);
   if(o.method!=='card'&&(Number(b.amount)!==o.amount||typeof b.paymentKey!=='string'||b.paymentKey.length>200))return out({error:'mismatch'},headers,400);
   if(!await lockOrder(env,o))return out({error:'processing'},headers,409);
   try{
    if(o.method==='card'){
     let c=await customer(env,session.u);
     if(b.customerKey!==c.customer_key)return out({error:'mismatch'},headers,400);
     if(!c.billing_key || c.billing_test!==o.test){
      if(typeof b.authKey!=='string'||b.authKey.length>500)return out({error:'invalid'},headers,400);
      const issued=await toss(env,'card','/v1/billing/authorizations/issue',{authKey:b.authKey,customerKey:c.customer_key},`issue_${o.id}`);
      if(issued.customerKey!==c.customer_key||!issued.billingKey)throw Error('mismatch');
      await run(env,'UPDATE plus_customers SET billing_key=?,billing_test=? WHERE user_id=?',issued.billingKey,o.test,session.u);c={...c,billing_key:issued.billingKey};
     }
     await charge(env,o,c);
     await run(env,'UPDATE plus_customers SET renew=1,retry_at=NULL WHERE user_id=?',session.u);
    }else{
     let p;try{p=await toss(env,o.method,`/v1/payments/${encodeURIComponent(b.paymentKey)}`);}catch(e){if(e.providerCode!=='NOT_FOUND_PAYMENT')throw e;}
     if(p && (p.orderId!==o.id||p.currency!==o.currency||p.totalAmount!==o.amount||!['READY','IN_PROGRESS','DONE'].includes(p.status)))throw Error('mismatch');
     if(!p||p.status!=='DONE')p=await toss(env,o.method,'/v1/payments/confirm',{orderId:o.id,paymentKey:b.paymentKey,amount:o.amount},o.id);
     await recordPayment(env,o,p);
    }
   }finally{await run(env,'UPDATE plus_orders SET locked_until=0 WHERE id=?',o.id);}
   return out({ok:true,test:!!o.test,access:await entitlement(env,session.u)},headers);
  }
  return out({error:'missing'},headers,404);
 }catch(e){return out({error:['mismatch','unpaid','consent','phone','active','pending','processing','renewing','missing','invalid','expired'].includes(e.message)?e.message:'unavailable'},headers,503);}
}
