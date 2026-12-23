// A discount is relative to current asking prices, never claimed as a completed-sale value.
const stamp = n => new Date(n).toISOString().slice(0,19).replace('T',' ');
const median = xs => {const a=[...xs].sort((a,b)=>a-b),m=a.length>>1; return a.length%2?a[m]:(a[m-1]+a[m])/2;};
const stable = v => v && typeof v==='object' ? JSON.stringify(Object.fromEntries(Object.keys(v).sort().map(k=>[k,typeof v[k]==='object'?stable(v[k]):v[k]]))) : String(v);
// Same options = same key. Equipment also keeps its parsed options, to compare "no worse than" with other copies.
const FRESH=2*36e5, MAX_DEALS=200;
function group(r) {
  if(r.item>=2000000 && r.item<5000000) return {key:String(r.item),o:null}; // Stackable items share a unit price.
  let o; try{o=JSON.parse(r.opts);}catch{return null;}
  // Missing equipment stats or upgrade state cannot establish equivalent equipment.
  if(!o?.stats || !Object.keys(o.stats).length || !Number.isInteger(o.slots) || !Number.isInteger(o.used))return null;
  return {key:`${r.item}:${stable(o)}`,o};
}
// a is at least as good as b: every stat and the upgrades left.
function noWorse(a,b){
  if(a.slots<b.slots)return false;
  for(const k in b.stats)if((a.stats[k]||0)<b.stats[k])return false;
  for(const k in a.stats)if(a.stats[k]<(b.stats[k]||0))return false;
  return true;
}
// Over 80% under every other shop is a missing digit, a bait or junk far more often than a find (12/23: 몽둥이 40 against
// "35,000", which others list at 99; 4 of 39 deals were 89-99% off).
export const MIN_SAVING=10000, MIN_SELLERS=5, MAX_OFF=80;
const isDeal=(price,ref)=>{const off=Math.floor((1-price/ref)*100);return off>=20&&off<=MAX_OFF&&ref-price>=MIN_SAVING;};
const dealOf=(r,ref,sellers)=>({id:r.id,item:r.item,price:r.price,reference:ref,discount:Math.floor((1-r.price/ref)*100),saving:ref-r.price,sellers,seller:r.seller,channel:r.channel,room:r.room,seen:r.seen,opts:r.item<2000000?JSON.parse(r.opts):null});
const order=(a,b)=>b.saving-a.saving||b.discount-a.discount;
// The asking prices of the last 24 h, fed in parts so a day of listings never sits in memory at once.
export function priceBook(now=Date.now()){
  const cutoff=stamp(now-864e5), fresh=stamp(now-FRESH), end=stamp(now), groups=new Map(), byItem=new Map(), recent=[], keys=new Map();
  const keyOf=r=>{const id=r.item>=2000000?String(r.item):`${r.item}|${r.opts}`;let g=keys.get(id);if(g===undefined)keys.set(id,g=group(r));return g;};
  function add(rows){
    for(const r of rows){
      if(!Number.isSafeInteger(r.price)||r.price<1||r.price>1e10||r.sold||r.seen<cutoff||r.seen>end||(r.gone_at&&r.gone_at>=r.seen))continue;
      const k=keyOf(r);if(!k)continue;
      let g=groups.get(k.key);
      if(!g){g={o:k.o,shops:new Map()};groups.set(k.key,g);if(k.o)(byItem.get(r.item)||byItem.set(r.item,[]).get(r.item)).push(g);}
      // One price per competing seller; a single shop cannot inflate the reference.
      g.shops.set(r.seller,Math.min(g.shops.get(r.seller)??Infinity,r.price));
      if(r.seen>=fresh)recent.push([r,g]);
    }
  }
  function reference(item,g,seller){
    let shops=new Map(g.shops);shops.delete(seller);
    if(shops.size<MIN_SELLERS){
      if(!g.o)return null;
      // Rolled gear rarely has five identical copies: compare with copies that are the same or worse instead.
      for(const x of byItem.get(item))if(x!==g&&noWorse(g.o,x.o))for(const [s,p] of x.shops)if(s!==seller)shops.set(s,Math.min(shops.get(s)??Infinity,p));
      if(shops.size<MIN_SELLERS)return null;
    }
    const asks=[...shops.values()].sort((a,b)=>a-b);
    let ref=median(asks);
    // Sellers who do not agree set no going rate: joke asks made a 40-meso Sword "worth" 1.1 billion (12/23).
    // Nor when even the second cheapest shop asks a small part of it: that item sells for less than the middle says.
    if(ref>asks[Math.floor((asks.length-1)/4)]*4||ref>asks[1]*5)return null;
    // A deal is among the cheapest: at most one other shop in ten (always one) may ask the same or less.
    const top=asks[Math.max(1,Math.floor(asks.length/10))]-1;
    // A strictly better copy on sale for less makes a higher reference meaningless (12/22: 8-attack gloves "worth" 9.4M
    // while 12-attack ones sold for 1.2M).
    if(g.o)for(const x of byItem.get(item))if(x!==g&&noWorse(x.o,g.o)&&!noWorse(g.o,x.o))for(const [s,p] of x.shops)if(s!==seller&&p<ref)ref=p;
    return {ref:Math.round(ref),sellers:shops.size,top};
  }
  function deals(){
    const best=new Map();
    for(const [r,g] of recent){
      const v=reference(r.item,g,r.seller);if(!v||r.price>v.top||!isDeal(r.price,v.ref))continue;
      // The same seller's identical copies are one line: the cheapest.
      const id=`${r.seller}|${keyOf(r).key}`,old=best.get(id);
      if(!old||r.price<old.price||(r.price===old.price&&r.seen>old.seen))best.set(id,dealOf(r,v.ref,v.sellers));
    }
    return [...best.values()].sort(order).slice(0,MAX_DEALS);
  }
  // Going rates per key for the members' live pass between two cron runs.
  function refs(){
    const out={};
    for(const [key,g] of groups){if(g.shops.size<=MIN_SELLERS)continue;const v=reference(Number(key.split(':')[0]),g,null);if(v&&v.ref>MIN_SAVING*1.25)out[key]=[v.ref,v.sellers-1,v.top];}
    return out;
  }
  return {add,deals,refs};
}
export function findDeals(rows, now=Date.now()) {const b=priceBook(now);b.add(rows);return b.deals();}
const summary=(deals,at)=>({at,deals,count:deals.length,items:new Set(deals.map(r=>r.item)).size,maxDiscount:deals.length?Math.max(...deals.map(r=>r.discount)):null});
const COLS='id,item,price,sold,seller,channel,room,last_seen AS seen,opts,gone_at';
// Built only by the cron (refreshDeals, every 15 min): the 24 h listing read is ~120k rows, and running it inside
// visitor requests let several requests rebuild it at once and overload D1 (owner 2026-12-08). Requests read the
// stored copy, however old; only a missing copy is built in the request (first run after a fresh database).
// Read in 3-hour parts, one after another. Until 12/23 a LIMIT 20000 cut the "24 h" to the last 5-6 h, so items with
// few sellers never reached five and 9 in 10 of the saved mesos were missing from the list.
export async function refreshDeals(env,now=Date.now()){
  const book=priceBook(now), PART=3*36e5;
  for(let t=now-864e5;t<=now;t+=PART){
    const {results}=await env.DB.prepare(`SELECT ${COLS} FROM listings WHERE last_seen>=? AND last_seen<? AND sold=0`).bind(stamp(t),stamp(Math.min(t+PART,now+1000))).all();
    book.add(results);
  }
  const deals=book.deals(), data=summary(deals,now);
  data.gone=await goneDeals(env,deals,now).catch(()=>[]);
  const put=env.DB.prepare('INSERT OR REPLACE INTO snapshots(key,json,at) VALUES(?,?,?)');
  await put.bind('plus-refs-v1',JSON.stringify(book.refs()),String(now)).run();
  await put.bind('plus-deals-v1',JSON.stringify(data),String(now)).run();
  return data;
}
// Members see new finds within a minute, not at the next cron run: listings seen since the snapshot are priced with the
// stored going rates, and deals that sold, closed or were last seen over 2 h ago drop out. One small indexed read,
// shared for 45 s by everyone on the same worker instance.
let live=null;
export async function liveDeals(env,now=Date.now()){
  if(live&&live.db===env.DB&&now-live.t<45000&&now>=live.t)return live.data;
  const base=await loadDeals(env,now);
  try{
    if(now-base.at<45000)return base;
    const refs=JSON.parse((await env.DB.prepare("SELECT json FROM snapshots WHERE key='plus-refs-v1'").first())?.json||'null');
    if(!refs)return base;
    const {results}=await env.DB.prepare(`SELECT ${COLS} FROM listings WHERE last_seen>=? AND last_seen<=? AND sold=0 ORDER BY last_seen DESC LIMIT 5000`).bind(stamp(Math.max(base.at,now-FRESH)),stamp(now)).all();
    const {results:left}=await env.DB.prepare('SELECT id FROM listings WHERE id IN (SELECT value FROM json_each(?)) AND (sold=1 OR gone_at>=last_seen)').bind(JSON.stringify(base.deals.map(d=>d.id))).all();
    const gone=new Set(left.map(r=>r.id)), fresh=stamp(now-FRESH), best=new Map(), id=d=>`${d.seller}|${d.item}|${d.opts?stable(d.opts):''}`;
    const put=d=>{const old=best.get(id(d));if(!old||d.price<old.price||(d.price===old.price&&d.seen>old.seen))best.set(id(d),d);};
    for(const d of base.deals)if(!gone.has(d.id)&&d.seen>=fresh)put(d);
    for(const r of results){
      if(!Number.isSafeInteger(r.price)||r.price<1||(r.gone_at&&r.gone_at>=r.seen))continue;
      const v=refs[group(r)?.key];if(v&&r.price<=v[2]&&isDeal(r.price,v[0]))put(dealOf(r,v[0],v[1]));
    }
    const data={...base,...summary([...best.values()].sort(order).slice(0,MAX_DEALS),now)};
    live={db:env.DB,t:now,data};return data;
  }catch{return base;}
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
