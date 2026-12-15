// A discount is relative to current asking prices, never claimed as a completed-sale value.
const stamp = n => new Date(n).toISOString().slice(0,19).replace('T',' ');
const median = xs => {const a=[...xs].sort((a,b)=>a-b),m=a.length>>1; return a.length%2?a[m]:(a[m-1]+a[m])/2;};
const stable = v => v && typeof v==='object' ? JSON.stringify(Object.fromEntries(Object.keys(v).sort().map(k=>[k,typeof v[k]==='object'?stable(v[k]):v[k]]))) : String(v);
function group(r) {
  if(r.item>=2000000 && r.item<5000000) return String(r.item); // Stackable items share a unit price.
  let o; try{o=JSON.parse(r.opts);}catch{return null;}
  // Missing equipment stats or upgrade state cannot establish equivalent equipment.
  if(!o?.stats || !Object.keys(o.stats).length || !Number.isInteger(o.slots) || !Number.isInteger(o.used))return null;
  return `${r.item}:${stable(o)}`;
}
export const MIN_SAVING=10000;
export function findDeals(rows, now=Date.now()) {
  const cutoff=stamp(now-864e5), fresh=stamp(now-2*36e5), end=stamp(now), groups=new Map();
  for(const r of rows){
    if(!Number.isSafeInteger(r.price)||r.price<1||r.price>1e10||r.sold||r.seen<cutoff||r.seen>end||(r.gone_at&&r.gone_at>=r.seen))continue;
    const key=group(r);if(!key)continue;
    (groups.get(key)||groups.set(key,[]).get(key)).push(r);
  }
  const deals=[];
  for(const rs of groups.values())for(const r of rs){
    if(r.seen<fresh)continue;
    // One price per competing seller; a single shop cannot inflate the reference.
    const shops=new Map();
    for(const other of rs)if(other.seller!==r.seller)shops.set(other.seller,Math.min(shops.get(other.seller)??Infinity,other.price));
    if(shops.size<5)continue;
    const reference=median([...shops.values()]), discount=Math.floor((1-r.price/reference)*100);
    // A deal has to save real money (owner 2026-12-15): ranked by percent, 18-meso etc drops and 2,000-meso junk scrolls
    // filled all 60 slots and hid a 444k glove at 150k. Now at least MIN_SAVING meso, biggest saving first.
    if(discount<20||reference-r.price<MIN_SAVING)continue;
    deals.push({id:r.id,item:r.item,price:r.price,reference,discount,saving:reference-r.price,sellers:shops.size,seller:r.seller,channel:r.channel,room:r.room,seen:r.seen,opts:r.item<2000000?JSON.parse(r.opts):null});
  }
  return deals.sort((a,b)=>b.saving-a.saving||b.discount-a.discount).slice(0,200);
}
// Built only by the cron (refreshDeals, every 15 min): the 24 h listing read is ~200k rows, and running it inside
// visitor requests let several requests rebuild it at once and overload D1 (owner 2026-12-08). Requests read the
// stored copy, however old; only a missing copy is built in the request (first run after a fresh database).
export async function refreshDeals(env,now=Date.now()){
  const {results}=await env.DB.prepare('SELECT id,item,price,sold,seller,channel,room,last_seen AS seen,opts,gone_at FROM listings WHERE last_seen>=? AND last_seen<=? AND sold=0 ORDER BY last_seen DESC LIMIT 20000').bind(stamp(now-864e5),stamp(now)).all();
  const deals=findDeals(results,now), data={at:now,deals,count:deals.length,items:new Set(deals.map(r=>r.item)).size,maxDiscount:deals.length?Math.max(...deals.map(r=>r.discount)):null};
  data.gone=await goneDeals(env,deals,now).catch(()=>[]);
  await env.DB.prepare("INSERT OR REPLACE INTO snapshots(key,json,at) VALUES('plus-deals-v1',?,?)").bind(JSON.stringify(data),String(now)).run();
  return data;
}
// Deals that left the market (owner 2026-12-08: free players did not feel what the 5-minute delay costs). A deal in the
// previous snapshot that is missing now, and whose listing is sold or gone, is kept for 24 h with how many minutes it
// stayed listed (first_seen → gone_at). Only the dropped ids are read (≤ 60 rows by primary key), never a scan.
export function minutesListed(first,gone){const a=Date.parse(String(first).replace(' ','T')+'Z'),b=Date.parse(String(gone).replace(' ','T')+'Z');return Number.isFinite(a)&&Number.isFinite(b)&&b>=a?Math.round((b-a)/6e4):null;}
async function goneDeals(env,deals,now){
  const prev=JSON.parse((await env.DB.prepare("SELECT json FROM snapshots WHERE key='plus-deals-v1'").first())?.json||'null');
  const keep=(prev?.gone||[]).filter(g=>g.t>=now-864e5), known=new Set(keep.map(g=>g.id)), live=new Set(deals.map(d=>d.id));
  const dropped=(prev?.deals||[]).filter(d=>!live.has(d.id)&&!known.has(d.id));
  if(!dropped.length)return keep;
  const {results}=await env.DB.prepare('SELECT id,sold,gone_at,first_seen,last_seen FROM listings WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(dropped.map(d=>d.id))).all();
  const byId=new Map((results||[]).map(r=>[r.id,r]));
  // Gone = marked sold or reported gone only. "Not seen for 2 h" is NOT counted: the collectors may simply not have
  // visited that room again, so it would claim sales that never happened (owner asked, 2026-12-08). Minutes only when known.
  for(const d of dropped){const r=byId.get(d.id);if(!r||!(r.sold||r.gone_at))continue;const m=r.gone_at?minutesListed(r.first_seen,r.gone_at):null;keep.push({id:d.id,item:d.item,discount:d.discount,min:m,t:now});}
  return keep.slice(-300);
}
export function goneSummary(gone){const all=gone||[],ms=all.map(g=>g.min).filter(Number.isFinite);return all.length?{n:all.length,medianMin:ms.length>=3?Math.round(median(ms)):null,within30:ms.filter(m=>m<=30).length}:null;}
export async function loadDeals(env,now=Date.now()){
  const cached=await env.DB.prepare("SELECT json,at FROM snapshots WHERE key='plus-deals-v1'").first();
  if(cached)return JSON.parse(cached.json);
  return refreshDeals(env,now);
}

export function dealDistribution(deals) {
  const buckets=[{min:20,max:29},{min:30,max:39},{min:40,max:49},{min:50,max:100}]
    .map(b=>({...b,count:deals.filter(d=>d.discount>=b.min&&d.discount<=b.max).length}));
  return {buckets,total:deals.length,medianDiscount:deals.length?Math.round(median(deals.map(d=>d.discount))):null};
}
