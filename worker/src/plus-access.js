// One server-owned entitlement for the dashboard and alert quota.
export async function entitlement(env,user,now=Date.now()){
 if(!user)return {active:false,until:null};
 const row=await env.DB.prepare("SELECT MAX(period_end) AS until FROM plus_orders WHERE user_id=? AND status='paid' AND test=0 AND period_start<=?").bind(user,now).first();
 return {active:!!row?.until&&row.until>now,until:row?.until||null};
}
// null is the JSON-safe unlimited quota; only server-verified paid access grants it.
export const FREE_ALERTS=10, PLUS_ALERTS=null;
export async function alertLimit(env,user){return (await entitlement(env,user)).active?PLUS_ALERTS:FREE_ALERTS;}
