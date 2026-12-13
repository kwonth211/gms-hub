import { parseOptions } from "./item-options.js";
import { parseOptionFilter, optionFilterEntries } from '../../assets/option-filter.js';
import { priceRows } from '../../assets/price-basis.js';
// Browsable market data. Asking listings, retained observations and anonymous price reports are distinct datasets.
const DAY = 86400000;
const COUNT_LIMIT = 10000;
// The owner's own collectors. Only their listings reach free visitors late (LIVE_DELAY_MS); players' scans show at once.
export const OWN_COLLECTORS = "('collector:shop','batch:market')";
const own = (r) => r.reporter === 'collector:shop' || r.reporter === 'batch:market';
const stamp = (n) => new Date(n).toISOString().slice(0, 19).replace("T", " ");
const median = (xs) => {
  if (!xs.length) return null;
  const a = [...xs].sort((a, b) => a - b),
    m = a.length >> 1;
  return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
};
const all = (env, sql, args = []) =>
  env.DB.prepare(sql)
    .bind(...args)
    .all()
    .then((r) => r.results);
// Summary of one item's listings: open = asking within the last day, records = everything in the 7-day window.
// Counts take every listing; the prices of equipment take its clean copies only (assets/price-basis.js). basis=false
// is for a view already narrowed to one set of options, whose prices are its own.
export function summarizeItem(item, rs, current, basis = true) {
  const open = rs.filter((r) => !r.sold && r.seen >= current),
    sold = rs.filter((r) => r.sold && r.seen >= current);
  const priced = basis ? priceRows(item, rs) : rs,
    pOpen = priced.filter((r) => !r.sold && r.seen >= current).map((r) => r.price),
    pSold = priced.filter((r) => r.sold && r.seen >= current).map((r) => r.price);
  return {
    item,
    open: open.length,
    records: rs.length,
    median: median(pOpen),
    low: pOpen.length ? Math.min(...pOpen) : null,
    soldMedian: median(pSold),
    sold: sold.length,
    shops: new Set(open.map((r) => JSON.stringify([r.seller, r.channel, r.room]))).size,
    last: rs.reduce((a, r) => (r.seen > a ? r.seen : a), "") || null,
  };
}

// D1 runs a batch as one transaction; the test double may not have batch(), so fall back to running in order.
const runAll = async (env, stmts) => {
  if (!stmts.length) return [];
  if (typeof env.DB.batch === "function") return env.DB.batch(stmts);
  const out = [];
  for (const st of stmts) out.push(await st.run());
  return out;
};

// records = observations over the last 7 days, summed from item_daily (at most 7 small rows) instead of re-reading a
// week of raw listings on every collector run. last keeps its old value when the item has nothing in the last day.
// Unchanged rows are not rewritten (an unchanged upsert would still cost a write).
const marketUpsert = (env, m, since) =>
  env.DB.prepare(`INSERT INTO item_market (item,open,records,median,low,sold_median,sold,shops,last,at)
    VALUES (?1,?2,COALESCE((SELECT SUM(n+sold) FROM item_daily WHERE item=?1 AND day>=?10),?3),?4,?5,?6,?7,?8,?9,datetime('now'))
    ON CONFLICT (item) DO UPDATE SET open=excluded.open, records=excluded.records,
    median=excluded.median, low=excluded.low, sold_median=excluded.sold_median, sold=excluded.sold, shops=excluded.shops,
    last=COALESCE(excluded.last, item_market.last), at=excluded.at
    WHERE excluded.open IS NOT item_market.open OR excluded.records IS NOT item_market.records OR excluded.median IS NOT item_market.median
      OR excluded.low IS NOT item_market.low OR excluded.sold_median IS NOT item_market.sold_median OR excluded.sold IS NOT item_market.sold
      OR excluded.shops IS NOT item_market.shops OR COALESCE(excluded.last, item_market.last) IS NOT item_market.last`)
    .bind(m.item, m.open, m.records, m.median, m.low, m.soldMedian, m.sold, m.shops, m.last, since);

// One item's day in item_daily: quartiles of the asking prices seen that day (same picks as the charts always used).
// n and sold count every listing; the quartiles of equipment come from its clean copies (see summarizeItem).
export function dayRow(item, day, rs, basis = true) {
  const asks = rs.filter((r) => !r.sold).length;
  const ps = (basis ? priceRows(item, rs) : rs).filter((r) => !r.sold).map((r) => r.price).sort((a, b) => a - b);
  const q = (f) => (ps.length ? ps[Math.min(ps.length - 1, Math.floor(f * (ps.length - 1) + 0.5))] : null);
  return { item, day, low: ps[0] ?? null, p25: q(0.25), median: median(ps), p75: q(0.75), high: ps.at(-1) ?? null, n: asks, sold: rs.length - asks };
}
// replace=true: today's row is recomputed from all of today's sightings. replace=false (retention, gap filling) never
// touches a day that already has a row, so frozen past days are never overwritten with a partial view.
const dailyUpsert = (env, d, replace) =>
  env.DB.prepare(`INSERT INTO item_daily (item,day,low,p25,median,p75,high,n,sold) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT (item,day) DO ${replace ? `UPDATE SET low=excluded.low, p25=excluded.p25, median=excluded.median, p75=excluded.p75,
      high=excluded.high, n=excluded.n, sold=excluded.sold
      WHERE excluded.n IS NOT item_daily.n OR excluded.sold IS NOT item_daily.sold OR excluded.low IS NOT item_daily.low
        OR excluded.p25 IS NOT item_daily.p25 OR excluded.median IS NOT item_daily.median OR excluded.p75 IS NOT item_daily.p75
        OR excluded.high IS NOT item_daily.high` : "NOTHING"}`)
    .bind(d.item, d.day, d.low, d.p25, d.median, d.p75, d.high, d.n, d.sold);

// Called after every write of listings (collector run, player upload): only those items are re-read, and only their
// last day of listings (through the (item,last_seen) index). One transaction updates today's daily row first, then the
// summary row that sums the week from it. Ids go in as one JSON parameter (D1 allows 100 bound parameters a query).
export async function refreshItemMarket(env, ids, now = Date.now()) {
  const list = [...new Set(ids)].filter(Number.isInteger);
  if (!list.length) return 0;
  const current = stamp(now - DAY), today = stamp(now).slice(0, 10), week = stamp(now - 6 * DAY).slice(0, 10);
  const rows = await all(env,
    "SELECT item,price,sold,seller,channel,room,last_seen AS seen,opts FROM listings WHERE item IN (SELECT value FROM json_each(?)) AND last_seen >= ? AND last_seen <= ?",
    [JSON.stringify(list), current, stamp(now)]);
  const by = new Map(list.map((id) => [id, []]));
  for (const r of rows) by.get(r.item)?.push(r);
  const stmts = [];
  for (const [item, rs] of by) {
    const todays = rs.filter((r) => r.seen >= today);
    if (todays.length) stmts.push(dailyUpsert(env, dayRow(item, today, todays), true));
  }
  for (const [item, rs] of by) stmts.push(marketUpsert(env, summarizeItem(item, rs, current), week));
  for (let i = 0; i < stmts.length; i += 100) await runAll(env, stmts.slice(i, i + 100));
  return list.length;
}

// Safety net, once a day: every item seen in the last day is re-summarised, in case a refresh after a write failed.
export async function reconcileItemMarket(env, now = Date.now()) {
  const ids = await all(env, "SELECT DISTINCT item FROM listings WHERE last_seen >= ? AND last_seen <= ?", [stamp(now - DAY), stamp(now)]);
  for (let i = 0; i < ids.length; i += 60) await refreshItemMarket(env, ids.slice(i, i + 60).map((r) => r.item), now);
  return ids.length;
}

// Distinct open shops across all items: one scan of the last day, kept 2 hours.
export async function openShops(env, current) {
  const kept = await env.DB.prepare("SELECT json, at FROM snapshots WHERE key = 'market-shops'").first().catch(() => null);
  if (kept && Date.now() - Date.parse(`${kept.at.replace(" ", "T")}Z`) < 120 * 60000) return JSON.parse(kept.json);
  const r = await env.DB.prepare("SELECT COUNT(DISTINCT seller || '|' || channel || '|' || room) AS n FROM listings WHERE last_seen >= ? AND last_seen <= ? AND sold = 0").bind(current, stamp(Date.now())).first();
  await env.DB.prepare("INSERT OR REPLACE INTO snapshots (key,json,at) VALUES ('market-shops',?,datetime('now'))").bind(JSON.stringify(r.n)).run();
  return r.n;
}

export async function marketCatalog(env) {
  const now = Date.now(),
    since = stamp(now - 7 * DAY),
    current = stamp(now - DAY),
    end = stamp(now);
  let sums = await all(env, "SELECT item,open,records,median,low,sold_median AS soldMedian,sold,shops,last FROM item_market WHERE last >= ? AND last <= ?", [since, end]).catch(() => null);
  let rows = null;
  if (!sums || !sums.length) {
    // First run (empty table): one full scan fills item_market; after that the collector keeps it current.
    rows = await all(env, "SELECT item,price,sold,seller,channel,room,last_seen AS seen,opts FROM listings WHERE last_seen >= ? AND last_seen <= ?", [since, end]);
    const g = new Map();
    for (const r of rows) (g.get(r.item) || g.set(r.item, []).get(r.item)).push(r);
    sums = [...g].map(([item, rs]) => summarizeItem(item, rs, current));
    for (let i = 0; i < sums.length; i += 50) await runAll(env, sums.slice(i, i + 50).map((m) => marketUpsert(env, m, stamp(now - 6 * DAY).slice(0, 10)))).catch(() => null);
  }
  // A row last refreshed more than a day ago has no open listings left, whatever it said when it was written.
  for (const m of sums) if (!m.last || m.last < current) Object.assign(m, { open: 0, median: null, low: null, soldMedian: null, sold: 0, shops: 0 });
  const reports = await all(
    env,
    "SELECT item,COUNT(*) AS reports FROM prices WHERE created_at >= ? AND created_at <= ? GROUP BY item",
    [since, end],
  );
  const groups = new Map(sums.map((m) => [m.item, m]));
  for (const r of reports) if (!groups.has(r.item)) groups.set(r.item, null);
  const reportCounts = new Map(reports.map((r) => [r.item, r.reports]));
  // Reference prices cover items with no scans of our own, so the catalogue lists (nearly) every traded item.
  const refs = await all(env, "SELECT item, typical, day, week, sales FROM item_summary", []).catch(() => []);
  const refBy = new Map(refs.map((r) => [r.item, r]));
  // Day-over-day move from OUR daily medians (item_daily, one row per item and UTC day, kept current by every collector
  // run), not the reference summary's `day`: that column stopped being refreshed on 2026-11-13, so "today's risers"
  // were four days old. The latest day with enough asking prices (20 or more, so a handful of odd listings cannot swing it) is compared with
  // the day before it. Gear whose price depends on its options can still swing with the mix of listings seen.
  const d0 = end.slice(0, 10), d1 = stamp(now - DAY).slice(0, 10), d2 = stamp(now - 2 * DAY).slice(0, 10);
  const daily = await all(env, "SELECT item, day, median FROM item_daily WHERE day >= ? AND n >= 20 AND median > 0", [d2]).catch(() => []);
  const medBy = new Map();
  for (const r of daily) (medBy.get(r.item) || medBy.set(r.item, {}).get(r.item))[r.day] = r.median;
  const ownDay = (item) => {
    const m = medBy.get(item);
    if (!m) return null;
    const cur = m[d0] != null ? d0 : m[d1] != null ? d1 : null;
    const prev = cur === d0 ? m[d1] : cur === d1 ? m[d2] : null;
    return cur && prev ? Math.round((m[cur] / prev - 1) * 1000) / 10 : null;
  };
  for (const r of refs) if (!groups.has(r.item)) groups.set(r.item, null);
  const items = [...groups]
    .map(([item, m]) => ({
      ...(m || { item, open: 0, records: 0, median: null, low: null, soldMedian: null, sold: 0, shops: 0, last: null }),
      reports: reportCounts.get(item) || 0,
      typical: refBy.get(item)?.typical ?? null,
      typicalDay: ownDay(item),
      sales: refBy.get(item)?.sales ?? null,
    }))
    .sort((a, b) => b.open - a.open || a.item - b.item);
  // The 30-day "ever recorded" id list only grows and scans the whole window, so it is kept six hours in snapshots
  // instead of being recomputed with every catalog refresh.
  // The refresh asks item by item through the (item, last_seen) index and adds to the stored list (2026-11-28: the old
  // DISTINCT over 30 days of listings read 1.26 million rows inside a /market/catalog request; this reads about 3,400).
  // Items are never dropped, so the two rare ones whose only listings predate item_market stay listed.
  const kept = await env.DB.prepare("SELECT json, at FROM snapshots WHERE key = 'market-recorded'").first();
  let recorded = kept && Date.now() - Date.parse(`${kept.at.replace(" ", "T")}Z`) < 6 * 3600000 ? JSON.parse(kept.json) : null;
  if (!recorded) {
    const found = await all(
      env,
      "SELECT m.item FROM item_market m WHERE EXISTS (SELECT 1 FROM listings l WHERE l.item = m.item AND l.last_seen >= ?) UNION SELECT DISTINCT item FROM prices WHERE created_at >= ?",
      [stamp(now - 30 * DAY), stamp(now - 30 * DAY)],
    );
    const ids = new Set([...(kept ? JSON.parse(kept.json) : []), ...found].map((r) => r.item));
    recorded = [...ids].sort((a, b) => a - b).map((item) => ({ item }));
    await env.DB.prepare("INSERT OR REPLACE INTO snapshots (key,json,at) VALUES ('market-recorded',?,datetime('now'))").bind(JSON.stringify(recorded)).run();
  }
  const fresh = new Set(sums.map((m) => m.item));
  for (const r of recorded) fresh.delete(r.item);
  for (const item of fresh) recorded.push({ item });
  return {
    asOf: new Date(now).toISOString(),
    windowDays: 7,
    items,
    recordedIds: recorded.map((r) => r.item),
    stats: {
      open: sums.reduce((n, m) => n + m.open, 0),
      shops: await openShops(env, current),
      items: items.length,
      records: sums.reduce((n, m) => n + m.records, 0),
    },
  };
}
const OPT_STATS = new Set(["PAD", "MAD", "STR", "DEX", "INT", "LUK", "ACC", "EVA", "MHP", "MMP", "PDD", "MDD", "Speed", "Jump", "CRT", "CRD"]);
function integer(p, key, min, max, fallback) {
  if (!p.has(key) || p.get(key) === "") return fallback;
  const n = Number(p.get(key));
  if (!Number.isInteger(n) || n < min || n > max) throw new Error("bad " + key);
  return n;
}
export async function browseListings(env, p, delay = 0) {
  const now = Date.now(),
    days = integer(p, "days", 1, 30, 7),
    limit = integer(p, "limit", 1, 100, 50),
    page = integer(p, "page", 1, 100000, 1);
  const state = p.get("state") || "open",
    sort = p.get("sort") || "recent";
  if (
    !["open", "sold", "stale", "all"].includes(state) ||
    !["recent", "price", "high"].includes(sort)
  )
    throw Error("bad filter");
  const args = [stamp(now - days * DAY), stamp(now)],
    where = ["last_seen >= ?", "last_seen <= ?"];
  if (p.has("since")) {
    const since = Date.parse(p.get("since"));
    if (
      !Number.isFinite(since) ||
      since > now ||
      since < now - days * DAY - 60000
    )
      throw Error("bad since");
    where.push("last_seen >= ?");
    args.push(stamp(since));
  }
  // One lower bound, the tightest: with two, SQLite could range-scan the whole 7-day window to answer a 1-day question.
  if (state === "open") {
    where.push("sold=0");
    if (args[0] < stamp(now - DAY)) args[0] = stamp(now - DAY);
  }
  if (state === "sold") where.push("sold=1");
  if (state === "stale") {
    where.push("sold=0", "last_seen < ?");
    args.push(stamp(now - DAY));
  }
  // The collectors' listings first seen less than `delay` ago stay hidden (free visitors: LIVE_DELAY_MS in plus-access.js).
  const cutoff = stamp(now - delay);
  if (delay > 0) {
    where.push(`(first_seen <= ? OR reporter NOT IN ${OWN_COLLECTORS})`);
    args.push(cutoff);
  }
  for (const [key, max] of [
    ["channel", 40],
    ["room", 101],
    ["item", 9999999],
  ]) {
    const n = integer(p, key, key === "item" ? 1000000 : 1, max, null);
    if (n !== null) {
      where.push(key + " = ?");
      args.push(n);
    }
  }
  if (p.has("ids")) {
    const ids = p.get("ids").split(",").map(Number);
    if (
      ids.length > 200 ||
      ids.some((n) => !Number.isInteger(n) || n < 1000000 || n > 9999999)
    )
      throw Error("bad ids");
    where.push("item IN (SELECT value FROM json_each(?))");
    args.push(JSON.stringify(ids));
  }
  const seller = p.get("seller") || "";
  // A clicked seller name arrives with the stored spelling, so "seller = ?" walks the (seller, …) unique index and reads a
  // few rows; only when that finds nothing is it asked again ignoring case. COLLATE NOCASE and LIKE cannot use the index
  // and read the whole window (2026-11-28 D1 insights: ~105k rows per click). A typed partial name keeps its full window
  // (575k rows for 7 days, about twice a week): narrowing it hid older listings in the 전체 기록 / 24시간 경과 views.
  let sellerAt = -1;
  if (seller) {
    if (!/^[A-Za-z0-9]{1,13}$/.test(seller)) throw Error("bad seller");
    sellerAt = where.length;
    where.push(p.get("exact") === "1" ? "seller = ?" : "seller LIKE ? ESCAPE '\\'");
    args.push(p.get("exact") === "1" ? seller : "%" + seller + "%");
  }
  for (const [key, op] of [
    ["min", ">="],
    ["max", "<="],
  ]) {
    const n = integer(p, key, 1, 1e10, null);
    if (n !== null) {
      where.push("price " + op + " ?");
      args.push(n);
    }
  }
  // One option stat at an exact value ("48 slain" = Steel Slain with 48 attack): only listings whose reader sent options.
  if (p.has("stat")) {
    const key = p.get("stat"), val = integer(p, "val", 0, 999, null);
    if (!OPT_STATS.has(key) || val === null) throw Error("bad stat");
    where.push(`json_extract(opts, '$.stats.${key}') = ?`);
    args.push(val);
  }
  {
    const simple = simpleOptionWhere(p);
    if (simple.out.length && integer(p, 'item', 1000000, 9999999, null) === null) throw Error('bad option search');
    where.push(...simple.out); args.push(...simple.args);
  }
  if (p.has('opts')) {
    const filter = parseOptionFilter(p.get('opts'));
    // Exact comparisons are scoped to one item, using its existing index.
    if (!filter || integer(p, 'item', 1000000, 9999999, null) === null) throw Error('bad opts');
    for (const [path, value] of optionFilterEntries(filter)) {
      where.push('json_extract(opts, ?) = ?');
      args.push(path, value);
    }
  }
  let sqlWhere = where.join(" AND ");
  const
    order =
      sort === "price"
        ? "price ASC, last_seen DESC, id DESC"
        : sort === "high"
          ? "price DESC, last_seen DESC, id DESC"
          : "first_seen DESC, id DESC";
  // A total for navigation must not walk every listing in a 30-day window. Count only the first
  // 10,001 matches; larger results expose a lower bound and one extra row keeps Next working.
  // Cache only genuinely unfiltered views: ids/channel/room must not share a global count.
  const plain = !['since', 'seller', 'min', 'max', 'item', 'ids', 'channel', 'room', 'stat', 'opts', 'scroll', 'gte'].some(key => p.has(key));
  const countKey = `listings-count-v2:${state}:${days}${delay ? "" : ":live"}`;
  const countSql = () => `SELECT COUNT(*) AS n FROM (SELECT 1 FROM listings WHERE ${sqlWhere} LIMIT ${COUNT_LIMIT + 1})`;
  let count = null;
  if (plain) {
    const row = await env.DB.prepare("SELECT json, at FROM snapshots WHERE key = ?").bind(countKey).first().catch(() => null);
    if (row && now - Date.parse(row.at.replace(" ", "T") + "Z") < 10 * 60000) count = JSON.parse(row.json);
  }
  if (!count) {
    count = await env.DB.prepare(countSql()).bind(...args).first();
    if (!count.n && sellerAt >= 0 && p.get("exact") === "1") {
      where[sellerAt] = "seller = ? COLLATE NOCASE";
      sqlWhere = where.join(" AND ");
      count = await env.DB.prepare(countSql()).bind(...args).first();
    }
    if (plain) await env.DB.prepare("INSERT OR REPLACE INTO snapshots (key,json,at) VALUES (?,?,datetime('now'))").bind(countKey, JSON.stringify({ n: count.n })).run().catch(() => {});
  }
  const fetched = await all(
    env,
    "SELECT id,item,price,qty,sold,seller,channel,room,first_seen AS firstSeen,last_seen AS seen,opts,gone_n AS goneN,gone_at AS goneAt,reporter FROM listings " +
      // Newest first walks the first_seen index from the top and stops after one page; with an item filter the item index is cheaper.
      (sort === "recent" && !p.get("item") && !p.get("ids") && sellerAt < 0 ? "INDEXED BY listings_first " : "") +
      "WHERE " +
      sqlWhere +
      " ORDER BY " +
      order +
      " LIMIT ? OFFSET ?",
    [...args, limit + 1, (page - 1) * limit],
  );
  const hasMore = fetched.length > limit, rows = fetched.slice(0, limit), offset = (page - 1) * limit;
  const minimum = rows.length ? offset + rows.length + Number(hasMore) : 0;
  let total = Math.max(Math.min(count.n, COUNT_LIMIT), minimum);
  let totalExact = count.n <= COUNT_LIMIT && total === count.n;
  // Reaching the end gives an exact total even after the bounded count or a stale cache.
  if (!hasMore && (rows.length || page === 1)) { total = offset + rows.length; totalExact = true; }
  return {
    asOf: new Date(now).toISOString(),
    // Equipment options (item-options.js) as an object, only on rows that have them.
    // "팔렸어요" reports count only while no later sighting replaced them (last_seen after the last report = back on sale).
    // Free visitors read the collectors' part of the market as it was `delay` ago: a listing the collector saw again just
    // now (first seen hours ago) shows that sighting no later than that, so its newest pass never shows up live.
    rows: rows.map(({ opts, goneN, goneAt, reporter, ...r }) => {
      if (delay > 0 && r.seen > cutoff && own({ reporter })) r = { ...r, seen: cutoff };
      const out = opts ? { ...r, opts: parseOptions(opts) } : r;
      return goneN && goneAt && goneAt >= r.seen ? { ...out, goneN, goneAt } : out;
    }),
    total,
    totalExact,
    hasMore,
    page,
    limit,
    pages: Math.ceil(total / limit),
    state,
    days,
    delayMin: Math.round(delay / 60000),
  };
}
export async function browseReports(env, p) {
  const limit = integer(p, "limit", 1, 100, 50),
    page = integer(p, "page", 1, 100000, 1),
    days = integer(p, "days", 1, 30, 7),
    item = integer(p, "item", 1000000, 9999999, null);
  const args = [stamp(Date.now() - days * DAY), stamp(Date.now())],
    where = ["created_at >= ?", "created_at <= ?"];
  if (item) {
    where.push("item=?");
    args.push(item);
  }
  const kind = p.get("kind");
  if (kind) {
    if (!["selling", "sold", "buying"].includes(kind)) throw Error("bad kind");
    where.push("kind=?");
    args.push(kind);
  }
  if (p.has("ids")) {
    const ids = p.get("ids").split(",").map(Number);
    if (
      ids.length > 200 ||
      ids.some((n) => !Number.isInteger(n) || n < 1000000 || n > 9999999)
    )
      throw Error("bad ids");
    where.push("item IN (SELECT value FROM json_each(?))");
    args.push(JSON.stringify(ids));
  }
  const sqlWhere = where.join(" AND ");
  const count = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM prices WHERE " + sqlWhere,
  )
    .bind(...args)
    .first();
  const rows = await all(
    env,
    "SELECT id,item,price,kind,created_at AS seen FROM prices WHERE " +
      sqlWhere +
      " ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?",
    [...args, limit, (page - 1) * limit],
  );
  return {
    rows,
    total: count.n,
    page,
    limit,
    pages: Math.ceil(count.n / limit),
    days,
    asOf: new Date().toISOString(),
  };
}
// A listing keeps one price for its whole life (a new price is a new listing), so first_seen..last_seen says it was on
// sale every day in between. Charts get one point per listing per day from that span instead of a stored copy of every
// rescan, which cost about half of all database writes. A sold listing is "sold" only on its last day.
// One point per listing per period (a day by default; the home sparkline also asks for hours) it was on sale.
// Simple option search (owner 2026-12-02): how the piece was scrolled and "this stat at least N". scroll=clean is a
// piece no scroll touched; scroll=3 has exactly three scrolls passed. gte=STR:5 can repeat (at most three stats).
// Listings whose options were not read never match.
export function simpleOptionWhere(p) {
  const out = [], args = [];
  const sc = p.get('scroll');
  if (sc) {
    if (sc === 'clean') out.push("(json_extract(opts,'$.used') = 0 OR json_extract(opts,'$.clean') = 1) AND COALESCE(json_extract(opts,'$.ups'),0) = 0");
    else if (/^(?:[1-9]|1\d|20)$/.test(sc)) { out.push("json_extract(opts,'$.ups') = ?"); args.push(Number(sc)); }
    else throw Error('bad scroll');
  }
  const gte = p.getAll('gte');
  if (gte.length > 3) throw Error('bad gte');
  for (const g of gte) {
    const m = /^([A-Za-z]{2,5}):(-?\d{1,4})$/.exec(g);
    if (!m || !OPT_STATS.has(m[1])) throw Error('bad gte');
    out.push(`json_extract(opts, '$.stats.${m[1]}') >= ?`); args.push(Number(m[2]));
  }
  return { out, args };
}
export function dailyPoints(rows, now, days, span = DAY) {
  const out = [];
  for (const r of rows) {
    const first = Date.parse(`${(r.first_seen || r.seen).replace(" ", "T")}Z`),
      last = Date.parse(`${r.seen.replace(" ", "T")}Z`);
    for (let d = 0; d < days; d++) {
      const to = now - d * span,
        from = to - span;
      if (first > to || last <= from) continue;
      const t = Math.min(last, to);
      out.push({ ...r, sold: r.sold && last <= to && last > from ? 1 : 0, seen: stamp(t) });
    }
  }
  return out;
}
export async function marketHistory(env, p, delay = 0) {
  const item = integer(p, "id", 1000000, 9999999, null);
  if (!item) throw Error("bad item");
  const conditions = [], values = [];
  if (p.has('opts')) {
    const filter = parseOptionFilter(p.get('opts'));
    if (!filter) throw Error('bad opts');
    for (const [path, value] of optionFilterEntries(filter)) {
      conditions.push('json_extract(opts, ?) = ?'); values.push(path, value);
    }
  }
  if (p.has('stat')) {
    const key = p.get('stat'), value = integer(p, 'val', 0, 999, null);
    if (!OPT_STATS.has(key) || value === null) throw Error('bad stat');
    conditions.push('json_extract(opts, ?) = ?'); values.push(`$.stats.${key}`, value);
  }
  {
    const simple = simpleOptionWhere(p);
    conditions.push(...simple.out); values.push(...simple.args);
  }
  const filtered = conditions.length > 0, clause = filtered ? ' AND ' + conditions.join(' AND ') : '';
  const since = stamp(Date.now() - 7 * DAY),
    end = stamp(Date.now()),
    limit = 5000;
  const now = Date.now();
  // Free visitors (delay = LIVE_DELAY_MS): listings first seen in the last five minutes stay out, and a sighting is
  // shown no later than five minutes ago, as in browseListings.
  const cutoff = stamp(now - delay), late = ({ reporter, ...r }) => (delay > 0 && r.seen > cutoff && own({ reporter }) ? { ...r, seen: cutoff } : r);
  const listed = await all(
    env,
    "SELECT id,price,qty,sold,seller,channel,room,first_seen,last_seen AS seen,opts,reporter FROM listings WHERE item=? AND last_seen>=? AND (first_seen<=? OR reporter NOT IN " + OWN_COLLECTORS + ")" + clause,
    [item, filtered ? stamp(now - 30 * DAY) : since, cutoff, ...values],
  );
  const rows = dailyPoints(listed, now, 7)
    .map(({ id, first_seen, opts, ...r }) => late(opts ? {...r, opts:parseOptions(opts)} : r))
    .sort((a, b) => (a.seen < b.seen ? 1 : a.seen > b.seen ? -1 : a.seller < b.seller ? -1 : a.seller > b.seller ? 1 : a.price - b.price));
  // On sale now = the listings above that are unsold and seen in the last day, cheapest first. Taken from the same read
  // instead of a second query (2026-12-13: history was most of the "D1 overloaded" errors; this halves its reads).
  const dayAgo = stamp(now - DAY);
  const current = listed
    .filter((r) => !r.sold && r.seen >= dayAgo && r.seen <= end)
    .sort((a, b) => a.price - b.price || a.id - b.id)
    .slice(0, 10001)
    .map(({ id, first_seen, ...r }) => r);
  // Aggregate only retained, option-bearing listings. Item-wide daily rollups
  // cannot be separated by options and must never fill a filtered chart.
  const days = new Map();
  if (filtered) for (const r of listed) {
    const first = Math.max(Date.parse(r.first_seen.slice(0,10)+'T00:00:00Z'), Date.parse(stamp(now-30*DAY).slice(0,10)+'T00:00:00Z'));
    const last = Math.min(Date.parse(r.seen.slice(0,10)+'T00:00:00Z'), now);
    for (let t=first;t<=last;t+=DAY) {
      const day=stamp(t).slice(0,10), list=days.get(day)||[];
      list.push({price:r.price,sold:r.sold&&day===r.seen.slice(0,10)?1:0}); days.set(day,list);
    }
  }
  return {
    item,
    filtered,
    ...(filtered ? {summary:summarizeItem(item,listed,stamp(now-DAY),false), historyDays:30} : {}),
    rows: rows.slice(0, limit),
    daily: filtered ? [...days].sort(([a],[b])=>a.localeCompare(b)).map(([day,rs])=>({...dayRow(item,day,rs,false),typical:null})) : await dailyHistory(env, item),
    // Listing options ride along so the depth bars can show the stat range in each price band.
    profile: current.slice(0, 10000).map(({ opts, ...r }) => late(opts ? { ...r, opts: parseOptions(opts) } : r)),
    truncated: rows.length > limit,
    profileTruncated: current.length > 10000,
    limit,
    asOf: new Date().toISOString(),
  };
}

// Price history per day for the item panel, over everything kept (at most 120 days): the asking median, quartiles,
// low and high of each day from item_daily (one small row per day, kept current by every collector run) and the
// reference "typical" price saved once a day in item_summary_daily. Days without either are left out, so gaps in
// collection stay visible as gaps.
export async function dailyHistory(env, item) {
  const since = stamp(Date.now() - 120 * DAY).slice(0, 10);
  const [listed, typical] = await Promise.all([
    all(env, "SELECT day, low, p25, median, p75, high, n FROM item_daily WHERE item=? AND day>=? AND n>0", [item, since]),
    all(env, "SELECT day, typical FROM item_summary_daily WHERE item=? AND day>=?", [item, since]),
  ]);
  const byDay = new Map(listed.map((r) => [r.day, r]));
  const typ = new Map(typical.map((r) => [r.day, r.typical]));
  const days = new Set([...byDay.keys(), ...typ.keys()]);
  return [...days].sort().map((day) => {
    const r = byDay.get(day);
    // p25-p75 is the day's "typical range" band, as on MesoWatch.
    return { day, median: r?.median ?? null, p25: r?.p25 ?? null, p75: r?.p75 ?? null, low: r?.low ?? null, high: r?.high ?? null, n: r?.n ?? 0, typical: typ.get(day) ?? null };
  });
}

// Retention: listings not seen for 30 days are deleted one UTC day at a time. Their day rows normally exist already
// (written live); any missing one is filled from the raw rows first (never overwriting), and the delete runs only after
// every fill succeeded, so no price history is lost. Day ranges, not id lists, keep each query far below D1's
// 100-parameter limit. Runs once a day; a backlog drains a few days per run.
export async function archiveListings(env, now = Date.now(), keepDays = 30, maxDays = 5) {
  const cutoff = stamp(now - keepDays * DAY);
  let archived = 0;
  for (let round = 0; round < maxDays; round++) {
    const first = await env.DB.prepare("SELECT last_seen AS seen FROM listings WHERE last_seen < ? ORDER BY last_seen LIMIT 1").bind(cutoff).first();
    if (!first) break;
    const day = first.seen.slice(0, 10), from = `${day} 00:00:00`;
    const next = stamp(Date.parse(`${day}T00:00:00Z`) + DAY);
    const to = next < cutoff ? next : cutoff;
    const rows = await all(env, "SELECT item,price,sold,opts FROM listings WHERE last_seen >= ? AND last_seen < ?", [from, to]);
    const g = new Map();
    for (const r of rows) (g.get(r.item) || g.set(r.item, []).get(r.item)).push(r);
    const fills = [...g].map(([item, rs]) => dailyUpsert(env, dayRow(item, day, rs), false));
    for (let i = 0; i < fills.length; i += 100) await runAll(env, fills.slice(i, i + 100));
    const del = await env.DB.prepare("DELETE FROM listings WHERE last_seen >= ? AND last_seen < ?").bind(from, to).run();
    archived += del?.meta?.changes ?? rows.length;
  }
  // Collector run receipts only matter for today's budget and a short audit trail.
  await env.DB.prepare("DELETE FROM market_batch_runs WHERE received_at < datetime('now','-30 days')").run().catch(() => null);
  return archived;
}
