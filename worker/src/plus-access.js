// One server-owned entitlement for the dashboard and alert quota.
export async function entitlement(env,user,now=Date.now()){
 if(!user)return {active:false,until:null};
 const row=await env.DB.prepare("SELECT MAX(period_end) AS until FROM plus_orders WHERE user_id=? AND status='paid' AND test=0 AND period_start<=?").bind(user,now).first();
 return {active:!!row?.until&&row.until>now,until:row?.until||null};
}
export const FREE_ALERTS=10, PLUS_ALERTS=30;
export async function alertLimit(env,user){return (await entitlement(env,user)).active?PLUS_ALERTS:FREE_ALERTS;}
