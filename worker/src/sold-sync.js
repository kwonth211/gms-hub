import { refreshItemMarket } from './market-browser.js';
// Owner-only: sales the Mac mini reader saw elsewhere ("found sold out"), matched to listings we already recorded.
// A listing turns sold only when the sale is newer than our own last sighting; listings we never saw are not added.
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;

export function validSales(body, known, now = Date.now()) {
  if (!body || !Array.isArray(body.sales) || !body.sales.length || body.sales.length > 1000) return null;
  const out = [];
  for (const s of body.sales) {
    if (!s || typeof s.seller !== 'string' || !/^[A-Za-z0-9]{2,13}$/.test(s.seller)) continue;
    const item = Number(s.item), price = Number(s.price);
    if (!known.has(item) || !Number.isSafeInteger(price) || price < 1 || price > 1e10) continue;
    if (typeof s.time !== 'string' || !STAMP.test(s.time)) continue;
    const t = Date.parse(s.time);
    if (!Number.isFinite(t) || t > now + 120000 || now - t > 2 * 86400000) continue;
    out.push({ seller: s.seller, item, price, seen: new Date(t).toISOString().slice(0, 19).replace('T', ' ') });
  }
  return out;
}

export async function handleSoldSync(req, env, known, owner) {
  if (req.method !== 'POST') return reply({ error: 'method' }, 405);
  if (!owner) return reply({ error: 'forbidden' }, 403);
  const sales = validSales(await req.json().catch(() => null), await known());
  if (!sales) return reply({ error: 'bad body' }, 400);
  // INDEXED BY: without it the planner picks listings_item (item, last_seen) and scans every older row of a busy item
  // (12/8: 500 sales overloaded D1). The unique index finds the row by seller, item and price directly.
  const stmt = env.DB.prepare(`UPDATE listings INDEXED BY sqlite_autoindex_listings_1 SET sold = 1, last_seen = ?4
    WHERE seller = ?1 AND item = ?2 AND price = ?3 AND sold = 0 AND last_seen < ?4`);
  let changed = 0;
  const items = new Set();
  for (let i = 0; i < sales.length; i += 25) {
    const part = sales.slice(i, i + 25);
    const res = await env.DB.batch(part.map((s) => stmt.bind(s.seller, s.item, s.price, s.seen)));
    res.forEach((r, k) => { const n = r.meta?.changes || 0; changed += n; if (n) items.add(part[k].item); });
  }
  if (items.size) await refreshItemMarket(env, [...items]).catch(() => null);
  return reply({ ok: true, received: sales.length, changed });
}
