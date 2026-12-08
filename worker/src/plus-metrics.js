const EVENTS={click:'click',impression:'impression',preview:'preview',pricing:'pricing',compare:'compare',checkout:'checkout',error:'error',limit:'limit_hit',shop:'shop'};
const SOURCES=['market_radar','plans','sticky','account','alerts','limit','comparison','hero','locked_chart','locked_deals','navigation','market','today','item','home','menu','direct'];
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9-]{20,48}$/.test(id);
export async function handlePlusEvent(req,env){
 if(/bot|crawl|spider|headless|lighthouse/i.test(req.headers.get('User-Agent')||''))return;
 const raw=await req.text();if(raw.length>800)return;
 let b;try{b=JSON.parse(raw);}catch{return;}
 const column=EVENTS[b?.event];if(!column||!validId(b?.id))return;
 const source=SOURCES.includes(b.source)?b.source:'direct',lang=b.lang==='ko'?'ko':'en';
 const ua=req.headers.get('User-Agent')||'',device=/iPad|Tablet/.test(ua)?'tablet':/Mobi|Android|iPhone/.test(ua)?'mobile':'desktop';
 const now=Date.now(),day=new Date(now+9*3600000).toISOString().slice(0,10);
 // Column names come only from the fixed map; repeat events do not write again.
 await env.DB.prepare(`INSERT INTO plus_funnel(id,day,created,source,device,lang,${column}) VALUES(?,?,?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET ${column}=1 WHERE ${column}=0`).bind(b.id,day,now,source,device,lang).run();
}
export async function attributePlusOrder(env,orderId,funnelId){
 if(!validId(funnelId))return;
 // Attribution is optional and cannot change an order, a payment, or an entitlement.
 await env.DB.prepare(`INSERT OR IGNORE INTO plus_order_attribution(order_id,funnel_id) SELECT ?,id FROM plus_funnel WHERE id=? AND created>?`).bind(orderId,funnelId,Date.now()-24*3600000).run();
}
export async function plusMetrics(env,day,now=Date.now()){
 const start=Date.parse(day+'T00:00:00+09:00'),end=Math.min(start+86400000,now);
 if(!Number.isFinite(start))return {error:'invalid day'};
 const all=async(sql,...args)=>(await env.DB.prepare(sql).bind(...args).all()).results;
 try{
  const fields=Object.values(EVENTS).map(k=>`COALESCE(SUM(${k}),0) AS ${k}`).join(',');
  const [stages,sources,devices,paid,active,usage,days,methods]=await Promise.all([
   all(`SELECT COUNT(*) AS sessions,${fields} FROM plus_funnel WHERE day=?`,day),
   all(`SELECT f.source,COUNT(*) AS sessions,SUM(f.impression) AS impression,SUM(f.click) AS click,SUM(f.preview) AS preview,SUM(f.pricing) AS pricing,SUM(f.checkout) AS checkout,SUM(CASE WHEN EXISTS(SELECT 1 FROM plus_order_attribution a JOIN plus_orders o ON o.id=a.order_id WHERE a.funnel_id=f.id AND o.test=0 AND o.period_start IS NOT NULL AND o.status IN ('paid','refunded')) THEN 1 ELSE 0 END) AS paid FROM plus_funnel f WHERE f.day=? GROUP BY f.source ORDER BY sessions DESC`,day),
   all(`SELECT device,lang,COUNT(*) AS sessions,SUM(pricing) AS pricing,SUM(checkout) AS checkout FROM plus_funnel WHERE day=? GROUP BY device,lang ORDER BY sessions DESC`,day),
   all(`SELECT currency,COUNT(*) AS purchases,SUM(amount) AS gross,SUM(CASE WHEN status='refunded' THEN 1 ELSE 0 END) AS refunded,SUM(CASE WHEN status='paid' THEN amount ELSE 0 END) AS retained FROM plus_orders WHERE test=0 AND period_start>=? AND period_start<? AND status IN ('paid','refunded') GROUP BY currency`,start,end),
   all(`SELECT COUNT(DISTINCT user_id) AS n FROM plus_orders WHERE test=0 AND status='paid' AND period_start<=? AND period_end>?`,now,now),
   all(`SELECT SUM(CASE WHEN n>=10 THEN 1 ELSE 0 END) AS atFreeLimit,SUM(CASE WHEN n>10 THEN 1 ELSE 0 END) AS aboveFreeLimit,COUNT(*) AS alertUsers FROM (SELECT user_id,COUNT(*) n FROM discord_alerts GROUP BY user_id)`),
   all(`SELECT day,COUNT(*) AS sessions,SUM(impression) AS impression,SUM(click) AS click,SUM(preview) AS preview,SUM(pricing) AS pricing,SUM(checkout) AS checkout FROM plus_funnel WHERE day>=? AND day<=? GROUP BY day ORDER BY day`,new Date(start+9*3600000-13*86400000).toISOString().slice(0,10),day),
   all(`SELECT method,COUNT(*) AS orders,SUM(CASE WHEN period_start IS NOT NULL AND status IN ('paid','refunded') THEN 1 ELSE 0 END) AS paid,SUM(CASE WHEN status='refunded' THEN 1 ELSE 0 END) AS refunded,SUM(CASE WHEN status IN ('pending','processing') THEN 1 ELSE 0 END) AS pending FROM plus_orders WHERE test=0 AND created>=? AND created<? GROUP BY method`,start,end)
  ]);
  return {stages:stages[0],sources,devices,methods,payments:paid,active:active[0]?.n||0,usage:usage[0],daily:days,day,at:now};
 }catch{return {error:'Plus 지표를 불러오지 못했어요.'};}
}

export async function prunePlusMetrics(env){
 const cutoff=Date.now()-90*86400000;
 await env.DB.prepare('DELETE FROM plus_order_attribution WHERE funnel_id IN (SELECT id FROM plus_funnel WHERE created<?)').bind(cutoff).run();
 await env.DB.prepare('DELETE FROM plus_funnel WHERE created<?').bind(cutoff).run();
}
