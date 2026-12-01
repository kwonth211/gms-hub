// First-party anonymous journeys: first landing attribution, 30-minute inactivity, shared across tabs.
// Never store this key in account settings. No account, item, typed text or full referring URL is sent.
(() => {
 if (typeof document === 'undefined') return;
 const api=document.body?.dataset.priceApi, key='gms-journey-v1', idle=1800000;
 const clean=v=>/^[a-z0-9][a-z0-9_.-]{0,59}$/i.test(v||'') ? v.toLowerCase() : '';
 function disabled(){try{return !api || navigator.webdriver || /bot|crawl|spider|headless|lighthouse/i.test(navigator.userAgent) || ['localhost','127.0.0.1','[::1]'].includes(location.hostname) || localStorage.getItem('gmshub_internal')==='1' || new URLSearchParams(location.search).get('internal')==='1';}catch{return true;}}
 function attribution(){
  const q=new URLSearchParams(location.search), source=clean(q.get('utm_source'));
  if(source)return {source,medium:clean(q.get('utm_medium'))||'campaign',campaign:clean(q.get('utm_campaign'))};
  let ref='';try{const h=new URL(document.referrer).hostname;if(h!==location.hostname&&!h.endsWith('.gms-hub.com'))ref=clean(h);}catch{}
  return {source:ref||'unknown',medium:ref?'referral':'unknown',campaign:''};
 }
 function current(){
  if(disabled())return null;
  try{
   const now=Date.now();let f=JSON.parse(localStorage.getItem(key)||'null');
   if(!f || typeof f.id!=='string' || now-f.last>idle || now<f.last)f={id:crypto.randomUUID(),last:now,sent:[],landing:location.pathname,lang:document.documentElement.lang,...attribution()};
   f.last=now;localStorage.setItem(key,JSON.stringify(f));return f;
  }catch{return null;}
 }
 function event(name){
  if(!['visit','market','alert_start','login_start','pricing','checkout','error'].includes(name))return;
  const f=current();if(!f||f.sent.includes(name))return;
  const body=JSON.stringify({id:f.id,event:name,source:f.source,medium:f.medium,campaign:f.campaign,landing:f.landing,lang:f.lang});
  try{f.sent.push(name);localStorage.setItem(key,JSON.stringify(f));if(navigator.sendBeacon?.(api+'/journey/event',body))return;}catch{}
  fetch(api+'/journey/event',{method:'POST',headers:{'Content-Type':'text/plain'},body,keepalive:true}).catch(()=>{try{const latest=JSON.parse(localStorage.getItem(key));if(latest?.id===f.id){latest.sent=latest.sent.filter(x=>x!==name);localStorage.setItem(key,JSON.stringify(latest));}}catch{}});
 }
 function loginUrl(href){
  const u=new URL(href,location.href);
  if(u.origin===new URL(api).origin && u.pathname==='/discord/oauth/start'){
   event('login_start');const f=current();if(f)u.searchParams.set('journey',f.id);
  }
  return u.href;
 }
 function track(name,p={}){
  if(name==='market_item' && p.result!=='error')event('market');
  if(name==='price_alert_start')event('alert_start');
  if(name==='plus_pricing')event('pricing');
  if(name==='plus_checkout')event('checkout');
  if(name==='plus_error')event('error');
 }
 globalThis.gmsJourney={id:()=>current()?.id||null,event,track,loginUrl};
 document.addEventListener('click',e=>{const a=e.target.closest('a[href]');if(a && a.href.includes('/discord/oauth/start'))a.href=loginUrl(a.href);},{capture:true});
 // Keep a long read in the same session without sending repeated events.
 let touched=0;for(const name of ['pointerdown','keydown','scroll'])document.addEventListener(name,()=>{if(Date.now()-touched>60000){touched=Date.now();current();}},{passive:true});
 event('visit');
})();
