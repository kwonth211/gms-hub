// A 30-minute anonymous funnel, separate from campaign attribution. Never sends account, item, phone or payment data.
(() => {
 if(typeof document==='undefined')return;
 const api=document.body?.dataset.priceApi;if(!api)return;
 const allowed=new Set(['click','impression','preview','pricing','compare','checkout','error','limit','shop']);
 let disabled=false,flow;
 try{disabled=navigator.webdriver||/bot|crawl|spider|headless|lighthouse/i.test(navigator.userAgent)||['localhost','127.0.0.1','[::1]'].includes(location.hostname)||localStorage.getItem('gmshub_internal')==='1'||new URLSearchParams(location.search).get('internal')==='1';}catch{disabled=true;}
 const FROM=new Set(['market','today','item','home','menu']);
 const sourceOf=()=>{try{const f=new URLSearchParams(location.search).get('from');if(FROM.has(f))return f;}catch{}return location.pathname.includes('/alerts')?'alerts':'direct';};
 function current(){
  if(disabled)return null;
  try{
   flow=JSON.parse(sessionStorage.getItem('gms-plus-flow')||'null');
   const journey=globalThis.gmsJourney?.id();
   if(journey && flow?.id!==journey)flow={id:journey,source:sourceOf(),last:Date.now(),sent:[]};
   if(!flow||Date.now()-flow.last>1800000)flow={id:crypto.randomUUID(),source:sourceOf(),last:Date.now(),sent:[]};
   flow.last=Date.now();sessionStorage.setItem('gms-plus-flow',JSON.stringify(flow));return flow;
  }catch{return null;}
 }
 function event(name,source){
  if(!allowed.has(name))return;
  const f=current();if(!f)return;
  if(source&&f.source==='direct')f.source=source;
  if(f.sent.includes(name))return;
  const data={id:f.id,event:name,source:f.source,lang:document.documentElement.lang==='ko'?'ko':'en'};
  f.sent.push(name);try{sessionStorage.setItem('gms-plus-flow',JSON.stringify(f));}catch{}
  globalThis.track?.('plus_'+name,{entry_point:f.source});
  const body=JSON.stringify(data);try{if(navigator.sendBeacon?.(api+'/plus/event',body))return;}catch{}
  fetch(api+'/plus/event',{method:'POST',headers:{'Content-Type':'text/plain'},body,keepalive:true}).catch(()=>{});
 }
 globalThis.gmsPlus={event,id:()=>current()?.id||null};
 // Impressions count only after at least half of the component is visible for one second.
 const timers=new WeakMap();
 const observer=new IntersectionObserver(entries=>{for(const entry of entries){const el=entry.target;clearTimeout(timers.get(el));if(entry.isIntersecting&&entry.intersectionRatio>=.5)timers.set(el,setTimeout(()=>{if(document.visibilityState!=='hidden'){event(el.dataset.plusView,el.dataset.plusSource);observer.unobserve(el);}},1000));}},{threshold:[0,.5]});
 document.querySelectorAll('[data-plus-view]').forEach(el=>observer.observe(el));
 document.addEventListener('click',e=>{const el=e.target.closest('[data-plus-click]');if(el)event(el.dataset.plusClick==='shop'?'shop':'click',el.dataset.plusSource);},{capture:true,passive:true});
 // Deal-radar cards: live counts from the public summary (aggregate numbers only). Static text stays if it fails.
 const saved=(d,ko)=>{const n=(d.top||[]).filter(x=>x[1]<=80).reduce((s,x)=>s+Number(x[2]||0),0);return ko&&n>=1e4?`${Math.floor(n/1e4).toLocaleString('ko-KR')}만`:n.toLocaleString('en-US');};
 const teasers=document.querySelectorAll('[data-plus-teaser]');
 if(teasers.length)fetch(api+'/plus/summary').then(r=>r.ok?r.json():null).then(d=>{
  if(!d||!(d.count>0))return;
  const ko=document.documentElement.lang==='ko',n=d.count>=200?(ko?'200개 이상':'200+'):(ko?d.count+'개':String(d.count));
  for(const t of teasers){
   const line=t.querySelector('[data-pt-line]'),sub=t.querySelector('[data-pt-sub]');
   if(line)line.innerHTML=ko?`지금 시세보다 20% 이상 싼 매물 <em>${n}</em> · 다 사면 <em>${saved(d,ko)}</em> 메소 절약`:`<em>${n}</em> listings 20%+ under the going price · <em>${saved(d,ko)}</em> mesos saved in all`;
   // What the 5-minute delay costs: deals that vanished in the last 24 h and how fast (shown once there are a few).
   const g=d.gone;
   if(sub)sub.textContent=g&&g.n>=3?(ko?`최근 24시간 급매 ${Number(g.n)}개가 이미 팔리거나 내려갔어요${g.medianMin!=null?` · 절반은 ${Number(g.medianMin)}분 안에`:''} · 무료는 5분 늦게 봐요`:`${Number(g.n)} deals already sold or pulled in 24 h${g.medianMin!=null?` · half within ${Number(g.medianMin)} min`:''} · free view is 5 min late`):(ko?`아이템 ${Number(d.items)}종 · 판매자와 위치까지 한 번에`:`${Number(d.items)} items · seller and spot in one place`);
  }
 }).catch(()=>{});
 if(document.querySelector('[data-plus]'))event(document.querySelector('[data-plus]').dataset.checkout==='true'?'pricing':'preview');
})();
