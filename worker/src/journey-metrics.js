const CLIENT = new Set(['visit','market','alert_start','login_start','pricing','checkout','error']);
const SERVER = new Set(['login_complete','alert_saved','delivered']);
export const validJourney = id => typeof id === 'string' && /^[a-zA-Z0-9-]{20,48}$/.test(id);
const token = (value, fallback = '') => typeof value === 'string' && /^[a-z0-9][a-z0-9_.-]{0,59}$/i.test(value) ? value.toLowerCase() : fallback;
export async function handleJourneyEvent(req, env) {
 if (/bot|crawl|spider|headless|lighthouse/i.test(req.headers.get('User-Agent') || '')) return;
 const raw = await req.text(); if (raw.length > 900) return;
 let b; try { b = JSON.parse(raw); } catch { return; }
 if (!validJourney(b?.id) || !CLIENT.has(b.event)) return;
 const now = Date.now(), day = new Date(now + 9*3600000).toISOString().slice(0,10);
 const landing = /^\/(ko|en|ja|zh)\/[a-z0-9/_-]{0,100}$/.test(b.landing || '') ? b.landing : '/';
 const ua = req.headers.get('User-Agent') || '', device = /iPad|Tablet/.test(ua) ? 'tablet' : /Mobi|Android|iPhone/.test(ua) ? 'mobile' : 'desktop';
 // Fixed column allowlist. Timestamp is the FIRST occurrence, never a browser-supplied time.
 await env.DB.prepare(`INSERT INTO journey_sessions(id,day,created,source,medium,campaign,landing,lang,device,${b.event}) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET ${b.event}=excluded.${b.event} WHERE ${b.event}=0`)
  .bind(b.id,day,now,token(b.source,'unknown'),token(b.medium,'unknown'),token(b.campaign),landing,['ko','en','ja','zh'].includes(b.lang)?b.lang:'en',device,now).run();
}
// Analytics must never make login, alert creation or delivery fail.
export async function markJourney(env, id, stage) {
 if (!validJourney(id) || !SERVER.has(stage)) return;
 try { await env.DB.prepare(`UPDATE journey_sessions SET ${stage}=? WHERE id=? AND ${stage}=0 AND created>?`).bind(Date.now(),id,Date.now()-90*86400000).run(); } catch {}
}
export async function linkAlertJourney(env, id, user, item) {
 if (!validJourney(id)) return;
 try {
  await env.DB.prepare(`INSERT INTO alert_journeys(user_id,item,journey_id) SELECT ?,?,id FROM journey_sessions WHERE id=? AND created>? ON CONFLICT(user_id,item) DO UPDATE SET journey_id=excluded.journey_id`).bind(user,item,id,Date.now()-86400000).run();
  await markJourney(env,id,'alert_saved');
 } catch {}
}
export async function markAlertDelivery(env, user, item) {
 try {
  const row = await env.DB.prepare('SELECT journey_id FROM alert_journeys WHERE user_id=? AND item=?').bind(user,item).first();
  if(row) await markJourney(env,row.journey_id,'delivered');
 } catch {}
}
export async function unlinkAlertJourney(env,user,item) {
 try { await env.DB.prepare('DELETE FROM alert_journeys WHERE user_id=? AND item=?').bind(user,item).run(); } catch {}
}
export async function journeyMetrics(env, day) {
 const all = async(sql,...args)=>(await env.DB.prepare(sql).bind(...args).all()).results;
 try {
  const fields = [...CLIENT,...SERVER].map(k=>`SUM(CASE WHEN ${k}>0 THEN 1 ELSE 0 END) AS ${k}`).join(',');
  const [stages,sources] = await Promise.all([
   all(`SELECT COUNT(*) AS sessions,${fields},SUM(CASE WHEN alert_start>0 AND alert_saved>=alert_start THEN 1 ELSE 0 END) AS started_saved,SUM(CASE WHEN login_start>0 AND login_complete>=login_start THEN 1 ELSE 0 END) AS started_login,SUM(CASE WHEN alert_saved>0 AND delivered>=alert_saved THEN 1 ELSE 0 END) AS saved_delivered FROM journey_sessions WHERE day=?`,day),
   all(`SELECT source,medium,campaign,COUNT(*) AS sessions,SUM(alert_saved>0) AS saved,SUM(delivered>0) AS delivered,SUM(checkout>0) AS checkout,SUM(CASE WHEN EXISTS(SELECT 1 FROM plus_order_attribution a JOIN plus_orders o ON o.id=a.order_id WHERE a.funnel_id=j.id AND o.test=0 AND o.period_start IS NOT NULL AND o.status IN ('paid','refunded')) THEN 1 ELSE 0 END) AS paid FROM journey_sessions j WHERE day=? GROUP BY source,medium,campaign ORDER BY sessions DESC LIMIT 100`,day)
  ]);
  return {day,stages:stages[0],sources};
 } catch { return {error:'이용 흐름 지표를 불러오지 못했어요.'}; }
}
export async function pruneJourneyMetrics(env) {
 const cutoff=Date.now()-90*86400000;
 await env.DB.prepare('DELETE FROM alert_journeys WHERE journey_id IN (SELECT id FROM journey_sessions WHERE created<?)').bind(cutoff).run();
 await env.DB.prepare('DELETE FROM journey_sessions WHERE created<?').bind(cutoff).run();
}
