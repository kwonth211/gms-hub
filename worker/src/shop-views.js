// 상점 조회수 (owner 2026-12-13: "내 상점 조회수도 좋고"): how many people opened a scanned shop today. A shop window
// opened on home/market/sell/scan/item pages, /trade/ or the shop page counts once per person per shop per KST day
// (visitor hash, never the IP itself). Shown on the booths ("오늘 N명 봄"), in the shop window and to the owner after a scan.
//   POST /market/shop-view  { seller }      -> { today }
//   GET  /market/shop-views?n=<seller>      -> { today, week }
// Tables are made by the worker on first use (like guilds.js); rows are tiny and pruned daily.
export const kstDay = (t = Date.now()) => new Date(t + 9 * 3600000).toISOString().slice(0, 10);
const NAME = /^[A-Za-z0-9]{2,13}$/;
let ready = null;
export function ensureShopViews(env) {
  ready ||= env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS shop_views (day TEXT NOT NULL, seller TEXT NOT NULL COLLATE NOCASE, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, seller))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS shop_view_seen (day TEXT NOT NULL, seller TEXT NOT NULL COLLATE NOCASE, who TEXT NOT NULL, PRIMARY KEY (day, seller, who))'),
  ]).catch((e) => { ready = null; throw e; });
  return ready;
}

export async function noteShopView(env, seller, who) {
  if (!NAME.test(String(seller || ''))) return { error: 'bad seller', status: 400 };
  await ensureShopViews(env);
  const day = kstDay();
  const r = await env.DB.prepare('INSERT OR IGNORE INTO shop_view_seen (day, seller, who) VALUES (?, ?, ?)').bind(day, seller, who).run();
  if (r.meta?.changes) {
    await env.DB.prepare('INSERT INTO shop_views (day, seller, n) VALUES (?, ?, 1) ON CONFLICT (day, seller) DO UPDATE SET n = n + 1').bind(day, seller).run();
  }
  const row = await env.DB.prepare('SELECT n FROM shop_views WHERE day = ? AND seller = ?').bind(day, seller).first();
  return { today: row?.n || 0 };
}

export async function shopViews(env, seller) {
  if (!NAME.test(String(seller || ''))) return { error: 'bad seller', status: 400 };
  await ensureShopViews(env);
  const r = await env.DB.prepare('SELECT COALESCE(SUM(CASE WHEN day = ? THEN n END), 0) AS today, COALESCE(SUM(n), 0) AS week FROM shop_views WHERE seller = ? AND day >= ?')
    .bind(kstDay(), seller, kstDay(Date.now() - 6 * 864e5)).first();
  return { today: r?.today || 0, week: r?.week || 0 };
}

// Today's counts for a list of sellers (the scan-shops snapshot), one read.
export async function viewsFor(env, sellers) {
  if (!sellers.length) return new Map();
  await ensureShopViews(env);
  const { results } = await env.DB.prepare('SELECT v.seller, v.n FROM shop_views v JOIN json_each(?) k ON v.seller = k.value WHERE v.day = ?')
    .bind(JSON.stringify(sellers), kstDay()).all();
  return new Map((results || []).map((r) => [r.seller.toLowerCase(), r.n]));
}

export async function pruneShopViews(env) {
  await ensureShopViews(env);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM shop_view_seen WHERE day < ?').bind(kstDay(Date.now() - 2 * 864e5)),
    env.DB.prepare('DELETE FROM shop_views WHERE day < ?').bind(kstDay(Date.now() - 30 * 864e5)),
  ]);
}
