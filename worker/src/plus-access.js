// One server-owned entitlement for the dashboard and alert quota.
export async function entitlement(env,user,now=Date.now()){
 if(!user)return {active:false,until:null};
 const row=await env.DB.prepare("SELECT MAX(period_end) AS until FROM plus_orders WHERE user_id=? AND status='paid' AND test=0 AND period_start<=?").bind(user,now).first();
 return {active:!!row?.until&&row.until>now,until:row?.until||null};
}
// null is the JSON-safe unlimited quota; only server-verified paid access grants it.
export const FREE_ALERTS=10, PLUS_ALERTS=null;
export async function alertLimit(env,user){return (await entitlement(env,user)).active?PLUS_ALERTS:FREE_ALERTS;}
// Free visitors see a shop listing five minutes after the scanner first saw it, so the cheapest new stock is not
// snapped up by whoever refreshes fastest (owner, 2026-12-07). Plus sees it at once.
export const LIVE_DELAY_MS=5*60000;
export async function plusViewer(env,req,readSession){
 const token=(req.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'');
 if(!token)return false;
 const s=await readSession(env.DISCORD_CLIENT_SECRET,token).catch(()=>null);
 return s?.u?(await entitlement(env,s.u)).active:false;
}
