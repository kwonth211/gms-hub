// PayApp domestic checkout and direct PayPal checkout. No merchant secrets reach the browser.
const SITE = 'https://gms-hub.com';
const API = 'https://gms-hub-votes.kwonth211.workers.dev';
const first = (e, sql, ...args) => e.DB.prepare(sql).bind(...args).first();
const run = (e, sql, ...args) => e.DB.prepare(sql).bind(...args).run();
const fail = code => { throw Error(code); };
const joined = `SELECT o.*,p.provider,p.provider_id,p.checkout_url,p.nonce,p.create_started,p.cancelled FROM plus_orders o JOIN plus_provider_orders p ON p.order_id=o.id`;
const fetcher = e => e.PAYMENT_FETCH || fetch;
const liveMode = e => e.BILLING_MODE === 'live';
const kst = n => new Date(n + 9 * 3600000).toISOString().slice(0,19).replace(/[-T:]/g,'');
const stamp = s => typeof s === 'string' && /^\d{14}$/.test(s) ? Date.parse(`${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}T${s.slice(8,10)}:${s.slice(10,12)}:${s.slice(12,14)}+09:00`) : NaN;
const approvedTime = s => stamp(String(s || '').replace(/[- :T]/g,''));
export async function paymentHash(value) {
 const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
async function equalSecret(a,b) {
 if (!a || !b) return false;
 const x=await paymentHash(a),y=await paymentHash(b);let different=0;
 for(let i=0;i<x.length;i++)different|=x.charCodeAt(i)^y.charCodeAt(i);
 return different===0;
}
export function directMethods(e) {
 const mode=['test','live'].includes(e.BILLING_MODE);
 const pa=liveMode(e)&&['PAYAPP_USER_ID','PAYAPP_LINK_KEY','PAYAPP_LINK_VALUE','PAYAPP_REQUEST_KEY'].every(k=>!!e[k]);
 const pp=mode&&e.PAYPAL_ENV===(liveMode(e)?'live':'sandbox')&&['PAYPAL_CLIENT_ID','PAYPAL_CLIENT_SECRET','PAYPAL_MERCHANT_ID','PAYPAL_WEBHOOK_ID'].every(k=>!!e[k]);
 return ['card','tosspay','kakaopay','paypal'].map(id=>({id,provider:id==='paypal'?'paypal':'payapp',amount:id==='paypal'?2:2900,currency:id==='paypal'?'USD':'KRW',recurring:id==='card',needsPhone:id!=='paypal',enabled:e[`BILLING_${id.toUpperCase()}`]==='on'&&(id==='paypal'?pp:pa)}));
}
function trustedUrl(url,provider,test) {
 let parsed;try{parsed=new URL(url);}catch{fail('provider');}
 const allowed=provider==='paypal'?[test?'www.sandbox.paypal.com':'www.paypal.com']:['payapp.kr','www.payapp.kr','lite.payapp.kr'];
 if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.port||!allowed.includes(parsed.hostname))fail('provider');
 return parsed.href;
}
async function payapp(e,body) {
 const requestdate=kst(Date.now());
 const params=new URLSearchParams({...body,userid:e.PAYAPP_USER_ID,linkkey:e.PAYAPP_LINK_KEY,requestdate,hash:await paymentHash(e.PAYAPP_USER_ID+requestdate+e.PAYAPP_REQUEST_KEY)});
 const res=await fetcher(e)('https://api.payapp.kr/oapi/v2',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:params.toString(),signal:AbortSignal.timeout(15000)});
 const data=Object.fromEntries(new URLSearchParams(await res.text()));
 // The reason PayApp gives (errorMessage / errno) goes to the worker log so a refused request can be diagnosed.
 if(!res.ok||data.state!=='1'){console.log('payapp refused',JSON.stringify({cmd:body.cmd,http:res.status,state:data.state,errno:data.errno,errorMessage:data.errorMessage}));fail('provider');}
 if(!/^https:/.test(data.payurl||''))console.log('payapp payurl not https',String(data.payurl||'').slice(0,80));
 return data;
}
async function paypal(e,path,body,id) {
 const base=e.PAYPAL_ENV==='sandbox'?'https://api-m.sandbox.paypal.com':'https://api-m.paypal.com';
 const auth=await fetcher(e)(base+'/v1/oauth2/token',{method:'POST',headers:{Authorization:'Basic '+btoa(e.PAYPAL_CLIENT_ID+':'+e.PAYPAL_CLIENT_SECRET),'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials',signal:AbortSignal.timeout(15000)});
 const token=await auth.json();if(!auth.ok||!token.access_token)fail('provider');
 const res=await fetcher(e)(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token.access_token,'Content-Type':'application/json',...(id?{'PayPal-Request-Id':id}:{}),'Prefer':'return=representation'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
 const data=await res.json();if(!res.ok)fail('provider');return data;
}
function monthEnd(time,recurring=false) {
 const d=new Date(time),day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);
 const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
 d.setUTCDate(recurring&&day>=29?last:Math.min(day,last));return +d;
}
// PayApp schedules in Korean local time; late-month subscriptions use its documented last-day code 90.
function payappEnd(time){return monthEnd(time+9*3600000,true)-9*3600000;}
async function activate(e,o,key,time,end=monthEnd(time)) {
 if(!Number.isFinite(time)||time>Date.now()+300000||time<o.created-300000)fail('mismatch');
 await run(e,"UPDATE plus_orders SET status='paid',payment_key=?,period_start=COALESCE(period_start,?),period_end=COALESCE(period_end,?) WHERE id=? AND status IN ('pending','processing')",key,time,end,o.id);
}
export async function createDirectOrder(e,user,b,access) {
 const method=directMethods(e).find(m=>m.id===b.method);if(!method?.enabled)fail('unavailable');
 if(b.consent!==(method.recurring?'monthly-2900-v1':'month-pass-v1'))fail('consent');
 if(access.active)fail('active');
 const phone=String(b.phone||'').replace(/[-\s]/g,'');
 if(method.needsPhone&&!/^01[016789]\d{7,8}$/.test(phone))fail('phone');
 const subscription=await first(e,joined+" WHERE o.user_id=? AND o.method='card' AND o.status='registered' AND p.cancelled=0",user);
 if(subscription)fail('renewing');
 const now=Date.now();
 let o=await first(e,joined+" WHERE o.user_id=? AND o.status IN ('pending','processing') ORDER BY o.created DESC LIMIT 1",user);
 if(o&&o.method!==method.id)fail('pending');
 if(!o){
  const id=crypto.randomUUID();
  await run(e,'INSERT OR IGNORE INTO plus_customers(user_id,customer_key,created) VALUES(?,?,?)',user,crypto.randomUUID(),now);
  await run(e,'INSERT OR IGNORE INTO plus_orders(id,user_id,method,amount,currency,created,expires,consent,test) VALUES(?,?,?,?,?,?,?,?,?)',id,user,method.id,method.amount,method.currency,now,now+30*60000,b.consent,liveMode(e)?0:1);
  const actual=await first(e,"SELECT * FROM plus_orders WHERE user_id=? AND status IN ('pending','processing')",user);
  if(!actual||actual.method!==method.id)fail('pending');
  await run(e,'INSERT OR IGNORE INTO plus_provider_orders(order_id,provider,nonce) VALUES(?,?,?)',actual.id,method.provider,crypto.randomUUID());
  o=await first(e,joined+' WHERE o.id=?',actual.id);
 }
 if(o.provider!==method.provider||o.test!==(liveMode(e)?0:1)||o.cancelled)fail('unavailable');
 if(o.checkout_url)return {id:o.id,provider:o.provider,redirectUrl:trustedUrl(o.checkout_url,o.provider,!!o.test)};
 // PayApp has no documented idempotency key for request creation. Never blindly retry an unknown outcome.
 const claimed=await run(e,"UPDATE plus_provider_orders SET create_started=1 WHERE order_id=? AND create_started=0 AND cancelled=0 AND EXISTS(SELECT 1 FROM plus_orders WHERE id=? AND status='pending' AND locked_until<?)",o.id,o.id,Date.now());
 if(!claimed.meta.changes)fail('processing');
 const lang=b.lang==='ko'?'ko':'en',base=`${SITE}/${lang}/subscribe/`,success=`${base}?result=success&order=${o.id}`;
 let id,url;
 if(o.provider==='paypal') {
  const result=await paypal(e,'/v2/checkout/orders',{intent:'CAPTURE',purchase_units:[{reference_id:o.id,custom_id:o.id,invoice_id:o.id,description:'GMS Hub Plus · one month',payee:{merchant_id:e.PAYPAL_MERCHANT_ID},amount:{currency_code:'USD',value:'2.00'}}],payment_source:{paypal:{experience_context:{brand_name:'GMS Hub',shipping_preference:'NO_SHIPPING',user_action:'PAY_NOW',return_url:success,cancel_url:`${base}?result=fail`}}}},o.id);
  id=result.id;url=result.links?.find(l=>['payer-action','approve'].includes(l.rel))?.href;
 } else {
  const shared={goodname:'GMS Hub Plus 한 달 이용권',recvphone:phone,feedbackurl:API+'/billing/payapp/webhook',var1:o.id,var2:o.nonce,smsuse:'n',returnurl:success,openpaytype:o.method};
  const day=new Date(now+9*3600000).getUTCDate();
  const result=await payapp(e,method.recurring?{...shared,cmd:'rebillRegist',goodprice:'2900',rebillCycleType:'Month',rebillCycleMonth:String(day>=29?90:day),rebillExpire:'2099-12-31',failurl:API+'/billing/payapp/webhook'}:{...shared,cmd:'payrequest',price:'2900',checkretry:'y'});
  id=method.recurring?result.rebill_no:result.mul_no;url=result.payurl;
 }
 if(typeof id!=='string'||!id||id.length>100)fail('provider');
 // Older PayApp documentation shows http examples; only send customers to verified HTTPS hosts.
 url=trustedUrl(url,o.provider,!!o.test);
 await run(e,'UPDATE plus_provider_orders SET provider_id=?,checkout_url=? WHERE order_id=?',id,url,o.id);
 return {id:o.id,provider:o.provider,redirectUrl:url};
}
function validatePaypal(e,o,p) {
 const u=p.purchase_units?.[0];
 if(p.id!==o.provider_id||p.intent!=='CAPTURE'||p.purchase_units?.length!==1||u?.custom_id!==o.id||u?.amount?.currency_code!=='USD'||Number(u?.amount?.value)!==2||u?.payee?.merchant_id!==e.PAYPAL_MERCHANT_ID)fail('mismatch');
 return u;
}
async function reconcilePaypal(e,o,capture=false) {
 const locked=await run(e,'UPDATE plus_orders SET locked_until=? WHERE id=? AND locked_until<?',Date.now()+60000,o.id,Date.now());
 if(!locked.meta.changes)fail('processing');
 try{return await reconcilePaypalLocked(e,await first(e,joined+' WHERE o.id=?',o.id),capture);}
 finally{await run(e,'UPDATE plus_orders SET locked_until=0 WHERE id=?',o.id);}
}
async function reconcilePaypalLocked(e,o,capture=false) {
 if(o.test!==(e.PAYPAL_ENV==='sandbox'?1:0))fail('unavailable');
 if(['refunded','cancelled','expired'].includes(o.status))return false;
 let p=await paypal(e,`/v2/checkout/orders/${encodeURIComponent(o.provider_id)}`);
 validatePaypal(e,o,p);
 if(p.status==='APPROVED'&&capture&&o.status==='pending'&&!o.cancelled&&o.expires>Date.now()) {
  p=await paypal(e,`/v2/checkout/orders/${encodeURIComponent(o.provider_id)}/capture`,{},o.id);
  validatePaypal(e,o,p);
 }
 const u=validatePaypal(e,o,p),captures=u.payments?.captures;
 if(!captures?.length)return false;
 if(captures.length!==1)fail('mismatch');
 const c=await paypal(e,`/v2/payments/captures/${encodeURIComponent(captures[0].id)}`);
 if(c.id!==captures[0].id||c.amount?.currency_code!=='USD'||Number(c.amount?.value)!==2)fail('mismatch');
 if(['REFUNDED','PARTIALLY_REFUNDED','REVERSED','DECLINED','FAILED'].includes(c.status)) {
  await run(e,"UPDATE plus_orders SET status='refunded' WHERE id=?",o.id);return false;
 }
 if(p.status!=='COMPLETED'||c.status!=='COMPLETED')return false;
 await activate(e,o,'paypal:'+c.id,Date.parse(c.create_time));return true;
}
export async function confirmDirectOrder(e,user,b) {
 if(typeof b.orderId!=='string')fail('invalid');
 const o=await first(e,joined+' WHERE o.id=? AND o.user_id=?',b.orderId,user);if(!o)fail('missing');
 if(o.test!==(liveMode(e)?0:1))fail('unavailable');
 if(o.provider==='paypal'&&o.provider_id)await reconcilePaypal(e,o,true);
 const result=await first(e,"SELECT id FROM plus_orders WHERE user_id=? AND status='paid' AND (id=? OR id LIKE ?) AND period_end>?",user,o.id,o.id+':%',Date.now());
 if(!result)fail('processing');
 return {ok:true,test:!!o.test};
}
export async function cancelDirectRenewal(e,user) {
 const {results}=await e.DB.prepare(joined+" WHERE o.user_id=? AND o.method='card' AND p.provider='payapp' AND p.provider_id IS NOT NULL AND p.cancelled=0").bind(user).all();
 for(const o of results) {
  await payapp(e,{cmd:'rebillCancel',rebill_no:o.provider_id});
  await run(e,'UPDATE plus_provider_orders SET cancelled=1 WHERE order_id=?',o.id);
 }
 await run(e,'UPDATE plus_customers SET renew=0 WHERE user_id=?',user);
}
export async function cancelDirectCheckout(e,user,id) {
 let o=await first(e,joined+" WHERE o.id=? AND o.user_id=? AND o.status='pending'",id,user);
 if(!o)fail('missing');
 const locked=await run(e,'UPDATE plus_orders SET locked_until=? WHERE id=? AND locked_until<?',Date.now()+60000,o.id,Date.now());
 if(!locked.meta.changes)fail('processing');
 try {
  o=await first(e,joined+' WHERE o.id=?',id);
  if(o.status!=='pending')fail('processing');
  if(o.create_started&&!o.provider_id)fail('processing');
  if(o.provider==='payapp'&&o.provider_id)await payapp(e,o.method==='card'?{cmd:'rebillCancel',rebill_no:o.provider_id}:{cmd:'paycancel',mul_no:o.provider_id,cancelmemo:'Customer closed unpaid checkout',cancelmode:'ready'});
  if(o.provider==='paypal'&&o.provider_id) {
   const p=await paypal(e,`/v2/checkout/orders/${encodeURIComponent(o.provider_id)}`);validatePaypal(e,o,p);
   if(p.status==='COMPLETED')fail('processing');
  }
  await run(e,'UPDATE plus_provider_orders SET cancelled=1 WHERE order_id=?',o.id);
  await run(e,"UPDATE plus_orders SET status='cancelled' WHERE id=? AND status='pending'",o.id);
 } finally {await run(e,'UPDATE plus_orders SET locked_until=0 WHERE id=?',o.id);}
}
export async function directWebhook(req,e) {
 if(new URL(req.url).pathname==='/billing/paypal/webhook') {
  if(!e.PAYPAL_WEBHOOK_ID)fail('unavailable');
  const event=await req.json();
  const verification=await paypal(e,'/v1/notifications/verify-webhook-signature',{auth_algo:req.headers.get('paypal-auth-algo'),cert_url:req.headers.get('paypal-cert-url'),transmission_id:req.headers.get('paypal-transmission-id'),transmission_sig:req.headers.get('paypal-transmission-sig'),transmission_time:req.headers.get('paypal-transmission-time'),webhook_id:e.PAYPAL_WEBHOOK_ID,webhook_event:event});
  if(verification.verification_status!=='SUCCESS')fail('signature');
  const id=event.event_type?.startsWith('CHECKOUT.ORDER.')?event.resource?.id:event.resource?.supplementary_data?.related_ids?.order_id;
  let capture=event.resource?.supplementary_data?.related_ids?.capture_id||event.resource?.id;
  // Refund events identify the refund, with an "up" link to its original capture.
  // Extract only the capture ID; never fetch a URL supplied by an event.
  if(event.event_type==='PAYMENT.CAPTURE.REFUNDED') {
   const up=event.resource?.links?.find(l=>l.rel==='up')?.href;
   if(up) {let u;try{u=new URL(up);}catch{fail('mismatch');}
    if(!['https://api.paypal.com','https://api-m.paypal.com','https://api.sandbox.paypal.com','https://api-m.sandbox.paypal.com'].includes(u.origin)||!/^\/v2\/payments\/captures\/[A-Za-z0-9]+$/.test(u.pathname))fail('mismatch');
    capture=u.pathname.split('/').at(-1);
   }
  }
  const o=id?await first(e,joined+" WHERE p.provider='paypal' AND p.provider_id=?",id):await first(e,joined+" WHERE p.provider='paypal' AND o.payment_key=?",'paypal:'+capture);
  if(o)await reconcilePaypal(e,o,event.event_type==='CHECKOUT.ORDER.APPROVED');
  return new Response('OK');
 }
 const raw=await req.text();if(raw.length>32768)fail('invalid');
 const b=Object.fromEntries(new URLSearchParams(raw));
 if(!await equalSecret(b.userid,e.PAYAPP_USER_ID)||!await equalSecret(b.linkkey,e.PAYAPP_LINK_KEY)||!await equalSecret(b.linkval,e.PAYAPP_LINK_VALUE)||!await equalSecret(b.hash?.toLowerCase(),await paymentHash((e.PAYAPP_USER_ID||'')+(b.responsedate||'')+(e.PAYAPP_REQUEST_KEY||''))))fail('signature');
 if(!Number.isFinite(stamp(b.responsedate))||stamp(b.responsedate)>Date.now()+300000)fail('signature');
 const o=await first(e,joined+" WHERE o.id=? AND p.provider='payapp'",b.var1);if(!o)fail('missing');
 if(!await equalSecret(b.var2,o.nonce)||o.test)fail('mismatch');
 const state=Number(b.pay_state),refund=[9,64,70,71].includes(state),mul=refund?(b.orig_mul_no||b.mul_no):b.mul_no;
 if(!/^\d{1,30}$/.test(mul||''))fail('mismatch');
 if((o.method==='card'?b.rebill_no:(b.orig_mul_no||b.mul_no))!==o.provider_id)fail('mismatch');
 if(Number(refund?(b.orig_price||b.price):b.price)!==o.amount)fail('mismatch');
 const paymentKey='payapp:'+mul;
 if(refund) {
  // A refund that arrives before its payment is a tombstone, never a future access grant.
  const id=o.method==='card'?o.id+':'+mul:o.id;
  if(o.method==='card')await run(e,"INSERT OR IGNORE INTO plus_orders(id,user_id,method,amount,currency,status,payment_key,created,expires,consent,test) VALUES(?,?,'card',2900,'KRW','refunded',?,?,?,'monthly-2900-v1',0)",id,o.user_id,paymentKey,Date.now(),Date.now());
  await run(e,"UPDATE plus_orders SET status='refunded' WHERE id=?",id);
  if(o.method==='card') {
   // Refunding an old subscription must not cancel a newer subscription on the same account.
   if(!o.cancelled)await payapp(e,{cmd:'rebillCancel',rebill_no:o.provider_id});
   await run(e,'UPDATE plus_provider_orders SET cancelled=1 WHERE order_id=?',o.id);
   await run(e,"UPDATE plus_customers SET renew=CASE WHEN EXISTS(SELECT 1 FROM plus_orders a JOIN plus_provider_orders p ON p.order_id=a.id WHERE a.user_id=? AND a.method='card' AND a.status='registered' AND p.cancelled=0) THEN 1 ELSE 0 END WHERE user_id=?",o.user_id,o.user_id);
  }
 } else if([8,32].includes(state)) {
  await run(e,"UPDATE plus_orders SET status='cancelled' WHERE id=? AND status='pending'",o.id);
 } else if(state===4) {
  const time=approvedTime(b.pay_date);if(!Number.isFinite(time)||time>Date.now()+300000||time<o.created-300000)fail('mismatch');
  const expected={card:1,tosspay:25,kakaopay:15}[o.method];if(Number(b.pay_type)!==expected)fail('mismatch');
  if(o.method==='card') {
   const end=payappEnd(time),id=o.id+':'+mul;
   await run(e,"INSERT OR IGNORE INTO plus_orders(id,user_id,method,amount,currency,status,payment_key,created,expires,period_start,period_end,consent,test) VALUES(?,?,'card',2900,'KRW','paid',?,?,?,?,?,'monthly-2900-v1',0)",id,o.user_id,paymentKey,time,time,time,end);
   await run(e,"UPDATE plus_orders SET status='registered' WHERE id=? AND status='pending'",o.id);
   // Read the immutable receipt: duplicate/out-of-order notifications must not move the next date.
   await run(e,"UPDATE plus_customers SET renew=CASE WHEN EXISTS(SELECT 1 FROM plus_provider_orders WHERE order_id=? AND cancelled=1) THEN 0 ELSE 1 END,next_at=(SELECT MAX(period_end) FROM plus_orders WHERE user_id=? AND method='card' AND status='paid' AND test=0) WHERE user_id=?",o.id,o.user_id,o.user_id);
  } else await activate(e,o,paymentKey,time);
 }
 return new Response('SUCCESS');
}
