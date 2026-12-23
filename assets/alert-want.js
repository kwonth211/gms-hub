// The option condition of a price alert (owner 2026-12-23: "옵션 같은거 불편한거 없는지"). Two paying members asked for 14M
// gloves and a 500K overall and got a DM for every 12,000 clean copy: a price alone cannot say "a good roll".
// want = { stat: 'PAD', min: 5 } and/or { slots: 3 }. Pure: the worker, the alerts page and the item panel share it.
export const WANT_STATS = { PAD: ['공격력', 'ATT'], MAD: ['마력', 'M.ATT'], STR: ['STR', 'STR'], DEX: ['DEX', 'DEX'], INT: ['INT', 'INT'], LUK: ['LUK', 'LUK'], ACC: ['명중', 'Accuracy'], EVA: ['회피', 'Avoid'], PDD: ['방어력', 'DEF'], MHP: ['HP', 'HP'], Speed: ['이동속도', 'Speed'], Jump: ['점프력', 'Jump'] };
export const isGear = (item) => item > 0 && item < 2000000;
export function cleanWant(v) {
  let o = v;
  if (typeof v === 'string') { try { o = JSON.parse(v); } catch { return null; } }
  if (!o || typeof o !== 'object') return null;
  const out = {}, min = Number(o.min), slots = Number(o.slots);
  if (Object.hasOwn(WANT_STATS, o.stat) && Number.isInteger(min) && min >= 1 && min <= 5000) { out.stat = o.stat; out.min = min; }
  if (Number.isInteger(slots) && slots >= 1 && slots <= 20) out.slots = slots;
  return Object.keys(out).length ? out : null;
}
// A copy whose options were not read cannot prove it fits, so it does not alert.
export function wantOk(want, opts) {
  if (!want) return true;
  let o = opts;
  if (typeof opts === 'string') { try { o = JSON.parse(opts); } catch { return false; } }
  if (!o) return false;
  if (want.stat && !((o.stats?.[want.stat] || 0) >= want.min)) return false;
  if (want.slots && !(o.slots >= want.slots)) return false;
  return true;
}
export function wantText(want, ko) {
  if (!want) return '';
  return [want.stat ? (ko ? `${WANT_STATS[want.stat][0]} ${want.min} 이상` : `${WANT_STATS[want.stat][1]} ${want.min}+`) : '',
    want.slots ? (ko ? `업횟 ${want.slots} 이상` : `${want.slots}+ slots left`) : ''].filter(Boolean).join(' · ');
}
// What copies ask now, split the way buyers choose: untouched ones and each value of the stat scrolls raise.
// rows: /market/listings (opts parsed). Returns { clean, stat, by: [{ v, price, n }], low } or null.
export function askHints(rows) {
  const open = (rows || []).filter((r) => !r.sold && r.price > 0 && r.opts?.stats);
  if (open.length < 3) return null;
  const mid = (xs) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)];
  const clean = open.filter((r) => r.opts.clean).map((r) => r.price), done = open.filter((r) => r.opts.ups > 0), cnt = {};
  const base = {};
  const plain = open.filter((r) => r.opts.clean);
  // The usual untouched value: rolls vary a little, so a lower one would call every normal copy an improved one.
  for (const k of Object.keys(WANT_STATS)) base[k] = plain.length ? mid(plain.map((r) => r.opts.stats[k] || 0)) : 9999;
  for (const r of done) for (const k of Object.keys(WANT_STATS)) if (base[k] < 9999 && (r.opts.stats[k] || 0) > base[k]) cnt[k] = (cnt[k] || 0) + 1;
  // Defence and accuracy move along the way; a stat people pay for goes first whenever a few copies have it.
  const side = (k) => (['PDD', 'ACC', 'EVA', 'MHP'].includes(k) ? 1 : 0);
  const stat = Object.keys(WANT_STATS).filter((k) => cnt[k] >= 2).sort((a, b) => side(a) - side(b) || cnt[b] - cnt[a])[0] || null, g = {};
  if (stat) for (const r of done) (g[r.opts.stats[stat] || 0] ||= []).push(r.price);
  const by = Object.entries(g).map(([v, ps]) => ({ v: Number(v), price: mid(ps), n: ps.length })).filter((x) => x.v > base[stat] && x.n >= 2).sort((a, b) => a.v - b.v);
  return { clean: clean.length >= 3 ? mid(clean) : null, stat, by };
}
