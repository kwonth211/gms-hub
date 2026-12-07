import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../worker/src/index.js";
import {
  marketCatalog,
  browseListings,
  marketHistory,
  browseReports,
} from "../worker/src/market-browser.js";
import { makeMarketIndex, catalogRows } from "../assets/market-catalog.js";
import { analyzeMarket } from "../assets/market-analytics.js";
const DAY = 86400000,
  stamp = (n) => new Date(n).toISOString().slice(0, 19).replace("T", " ");
function env() {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of [
    "schema.sql",
    "migrations/0001_market_batch.sql",
    "migrations/0002_listing_history.sql",
    "migrations/0004_trim_writes.sql",
    "migrations/0005_stop_history_copies.sql",
    "migrations/0019_item_options.sql",
    "migrations/0021_listing_gone.sql",
  ])
    sqlite.exec(
      fs.readFileSync(new URL("../worker/" + file, import.meta.url), "utf8"),
    );
  const DB = {
    prepare(sql, args = []) {
      return {
        bind(...a) {
          return DB.prepare(sql, a);
        },
        async first() {
          return sqlite.prepare(sql).get(...args) || null;
        },
        async all() {
          return { results: sqlite.prepare(sql).all(...args) };
        },
        async run() {
          return {
            meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) },
          };
        },
      };
    },
  };
  return { DB, sqlite };
}
function add(
  e,
  {
    item = 2040801,
    price = 100,
    qty = 1,
    sold = 0,
    seller = "Seller",
    channel = 1,
    room = 1,
    age = 1000,
  } = {},
) {
  return Number(
    e.sqlite
      .prepare(
        "INSERT INTO listings(item,price,qty,sold,seller,channel,room,reporter,last_seen) VALUES (?,?,?,?,?,?,?,'test',?)",
      )
      .run(
        item,
        price,
        qty,
        sold,
        seller,
        channel,
        room,
        stamp(Date.now() - age),
      ).lastInsertRowid,
  );
}
const p = (o) => new URLSearchParams(o);
test('option history, daily prices, summary and listings use the same observed options', async () => {
  const e=env(), item=1050010, opts={stats:{LUK:18},slots:0,ups:8};
  for (const [price, observed] of [[100,opts],[300,opts],[2,{...opts,stats:{LUK:1}}],[5,{...opts,slots:1}],[7,null]]) {
    const id=add(e,{item,price,seller:'Seller'+price});
    e.sqlite.prepare('UPDATE listings SET opts=? WHERE id=?').run(observed?JSON.stringify(observed):null,id);
  }
  const q={opts:JSON.stringify(opts)};
  const h=await marketHistory(e,p({id:item,...q}));
  const list=await browseListings(e,p({item,...q}));
  assert.equal(h.filtered,true);
  assert.deepEqual(h.profile.map(x=>x.price),[100,300]);
  assert.deepEqual(list.rows.map(x=>x.price).sort((a,b)=>a-b),[100,300]);
  assert.equal(h.summary.median,200); assert.equal(h.summary.low,100); assert.equal(h.summary.open,2);
  assert.ok(h.rows.every(r=>r.price===100||r.price===300));
  assert.equal(h.daily.at(-1).median,200); assert.equal(h.daily.at(-1).n,2);
  const missing=await marketHistory(e,p({id:item,opts:JSON.stringify({stats:{LUK:99}})}));
  assert.deepEqual(missing.rows,[]);assert.deepEqual(missing.profile,[]);assert.deepEqual(missing.daily,[]);
  assert.equal(missing.summary.median,null);assert.equal(missing.summary.open,0);
  const single=await marketHistory(e,p({id:item,stat:'LUK',val:18}));
  assert.deepEqual(single.profile.map(r=>r.price),[5,100,300]);
  for(const bad of ['{}','{','{"stats":{"LUK":"18"}}']) await assert.rejects(marketHistory(e,p({id:item,opts:bad})),/bad opts/);
  await assert.rejects(marketHistory(e,p({id:item,stat:'unknown',val:18})),/bad stat/);
});
test("catalog includes every recorded item and reports, while shop counters count actual recent listings only", async () => {
  const e = env();
  for (let i = 0; i < 125; i++)
    add(e, { item: 2040000 + i, seller: "Seller" + i });
  add(e, { item: 2070002, age: 2 * DAY });
  add(e, { item: 2070003, age: 31 * DAY });
  add(e, { item: 2070004, age: -DAY });
  e.sqlite.exec(
    "INSERT INTO prices(item,price,kind,reporter) VALUES(4000000,500,'buying','private-hash')",
  );
  const c = await marketCatalog(e);
  assert.equal(c.items.length, 127);
  assert.equal(c.stats.open, 125);
  assert.equal(c.stats.shops, 125);
  assert.equal(c.stats.records, 126);
  assert.equal(c.items.find((r) => r.item === 4000000).reports, 1);
  assert.ok(!JSON.stringify(c).includes("private-hash"));
});
test("pagination reaches all listings beyond the old 60/400 caps; extremes remain visible and sorting is global", async () => {
  const e = env();
  for (let i = 0; i < 421; i++) add(e, { price: 100 + i, seller: "S" + i });
  add(e, { price: 1, seller: "Cheapest", age: 6 * 3600000 });
  add(e, { price: 1e9, seller: "Expensive" });
  let ids = [];
  for (let page = 1; page <= 9; page++) {
    const r = await browseListings(e, p({ page, limit: 50, sort: "price" }));
    assert.equal(r.total, 423);
    ids.push(...r.rows.map((r) => r.id));
    if (page === 1) assert.equal(r.rows[0].seller, "Cheapest");
    if (page === 9) assert.equal(r.rows.at(-1).seller, "Expensive");
  }
  assert.equal(new Set(ids).size, 423);
});
test("seller, location, status and price-band time filters apply before pagination", async () => {
  const e = env();
  add(e);
  add(e, { seller: "Seller2", channel: 2 });
  add(e, { price: 110, room: 2 });
  add(e, { price: 120, age: 2 * DAY });
  add(e, { price: 130, sold: 1 });
  add(e, { price: 140, age: 2 * 3600000 });
  assert.equal(
    (
      await browseListings(
        e,
        p({ seller: "Seller", exact: 1, channel: 1, room: 1, state: "open" }),
      )
    ).total,
    2,
  );
  assert.equal((await browseListings(e, p({ state: "all" }))).total, 6);
  assert.equal((await browseListings(e, p({ state: "stale" }))).total, 1);
  assert.equal((await browseListings(e, p({ state: "sold" }))).total, 1);
  assert.equal(
    (
      await browseListings(
        e,
        p({
          state: "open",
          min: 100,
          max: 150,
          since: new Date(Date.now() - 3600000).toISOString(),
        }),
      )
    ).total,
    3,
  );
  assert.equal(
    (
      await browseListings(
        e,
        p({
          ids: Array.from({ length: 200 }, (_, i) => 2040801 + i).join(","),
        }),
      )
    ).total,
    4,
  );
  for (const q of [
    { seller: "' OR 1=1--" },
    { page: 0 },
    { channel: 41 },
    { sort: "price;DELETE" },
    { since: "no" },
  ])
    await assert.rejects(() => browseListings(e, p(q)), /bad /);
});
test("a listing seen again the same day is one point, corrections show the corrected key, depth counts one listing", async () => {
  const e = env(),
    id = add(e, { age: 3600000 }),
    after = stamp(Date.now() - 1000);
  e.sqlite.prepare("UPDATE listings SET last_seen=? WHERE id=?").run(after, id);
  e.sqlite.prepare("UPDATE listings SET last_seen=? WHERE id=?").run(after, id);
  let h = await marketHistory(e, p({ id: 2040801 }));
  assert.equal(h.rows.length, 1);
  assert.equal(h.rows[0].seen, after);
  assert.equal(h.profile.length, 1);
  const normalize = (rs) =>
    rs.map((r) => ({ ...r, t: Date.parse(r.seen.replace(" ", "T") + "Z") }));
  const a = analyzeMarket(normalize(h.rows), {
    profileRows: normalize(h.profile),
  });
  assert.equal(a.profile.total, 1);
  e.sqlite.exec("UPDATE listings SET room=4");
  h = await marketHistory(e, p({ id: 2040801 }));
  assert.equal(h.rows.length, 1);
  assert.equal(h.rows[0].room, 4);
  assert.equal(
    e.sqlite.prepare("SELECT COUNT(*) n FROM listing_history").get().n,
    0,
    "no copies are written any more",
  );
});
test("anonymous price reports expose no identity and never masquerade as shops", async () => {
  const e = env();
  e.sqlite.exec(
    "INSERT INTO prices(item,price,kind,reporter) VALUES(2040801,50,'sold','secret-hash'),(2040801,60,'buying','secret-hash')",
  );
  const r = await browseReports(e, p({ kind: "sold" }));
  assert.equal(r.total, 1);
  assert.equal(r.rows[0].kind, "sold");
  assert.ok(!JSON.stringify(r).includes("secret-hash"));
  assert.equal((await browseListings(e, p({}))).total, 0);
});
test("catalog searching, categories, favorites and price sort retain all known matching items", () => {
  const items = makeMarketIndex(
    [
      [
        2040801,
        "장갑 공격력 주문서",
        "Gloves Attack Scroll: Intermediate",
        "Use",
      ],
      [2070002, "목비 표창", "Mokbi Throwing Stars", "Use"],
      [1372000, "페어리 완드", "Fairy Wand", "Equip"],
      [5051001, "", "SP Reset Scroll", "Cash"],
    ],
    "ko",
  );
  const summaries = items.map((it, i) => ({
    item: it.id,
    open: i,
    records: 1,
    median: i ? 100 * i : null,
    low: i ? 90 * i : null,
  }));
  assert.equal(catalogRows(items, summaries).length, 4);
  assert.equal(catalogRows(items, [], { favorites: new Set([2070002]) })[0].open, 0);
  assert.equal(catalogRows(items, summaries, { query: "장공" })[0].id, 2040801);
  assert.equal(
    catalogRows(items, summaries, { category: "stars" })[0].id,
    2070002,
  );
  assert.equal(
    catalogRows(items, summaries, { favorites: new Set([5051001]) })[0].id,
    5051001,
  );
  assert.equal(
    catalogRows(items, summaries, { sort: "price" }).at(-1).id,
    2040801,
  );
});
const SITE = { headers: { Origin: "https://gms-hub.com" } };
test("public routes return validation errors and page metadata instead of silently falling back to newest rows", async () => {
  const e = env();
  add(e);
  for (const path of [
    "/market/catalog",
    "/market/listings",
    "/market/reports",
    "/market/history?id=2040801",
  ])
    assert.equal(
      (await worker.fetch(new Request("https://test" + path, SITE), e)).status,
      200,
    );
  // The listing feed answers pages on the site only: no Origin, a copied Referer or another site's Origin is refused.
  for (const headers of [{}, { Referer: "https://gms-hub.com/" }, { Origin: "https://example.com" }, { Origin: "https://gms-hub.com", "Sec-Fetch-Site": "same-origin" }])
    assert.equal(
      (await worker.fetch(new Request("https://test/market/listings", { headers }), e)).status,
      403,
    );
  // Every other public read is watched (owner, 2026-11-25): a call that does not come from a page of the site is
  // answered and counted as 'watch' for the dashboard; with API_GATE "on" it is refused. Pages of the site, verified
  // crawlers, the site build's key and the in-game shop collector's /prices lookups are neither counted nor refused.
  const seen = [], watch = { ...e, BLOCKS: { writeDataPoint: (p) => seen.push(`${p.blobs[0]} ${p.blobs[1]}`) } }, gate = { ...watch, API_GATE: "on" };
  const paths = ["/market/catalog", "/market/history?id=2040801", "/prices?ids=2040801", "/market/item?id=2040801", "/listings/recent"];
  // The megaphone feed is refused like the listing feed, even while the rest is only watched; its summary is not.
  for (const headers of [{}, { "Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "cors" }, { Origin: "https://example.com" }])
    assert.equal((await worker.fetch(new Request("https://test/megaphones?after=5", { headers }), watch)).status, 403);
  assert.equal((await worker.fetch(new Request("https://test/megaphones?after=5", SITE), watch)).status, 200);
  seen.length = 0;
  for (const path of paths)
    for (const headers of [{}, { Referer: "https://gms-hub.com/" }, { Origin: "https://example.com" }, { "X-Gms-Key": "wrong" }]) {
      assert.notEqual((await worker.fetch(new Request("https://test" + path, { headers }), watch)).status, 403, path);
      assert.equal((await worker.fetch(new Request("https://test" + path, { headers }), gate)).status, 403, path);
    }
  assert.equal(seen.filter((x) => x.startsWith("watch ")).length, paths.length * 4);
  assert.equal(seen.filter((x) => x.startsWith("outside ")).length, paths.length * 4);
  assert.ok(seen.includes("watch /market/catalog"));
  seen.length = 0;
  const crawler = new Request("https://test/market/catalog");
  Object.defineProperty(crawler, "cf", { value: { verifiedBotCategory: "Search Engine Crawler" } });
  for (const req of [new Request("https://test/market/catalog", SITE), new Request("https://test/market/catalog", { headers: { "X-Gms-Key": "build-key" } }), crawler])
    assert.equal((await worker.fetch(req, { ...gate, READ_KEY: "build-key" })).status, 200);
  // The in-game shop collector reads with the token it uploads with; a wrong or empty key opens nothing.
  const scan = { ...gate, SHOP_SCAN_TOKEN: "scan-token" };
  for (const path of ["/prices?ids=2040801", "/megaphones?after=5", "/market/catalog"])
    assert.equal((await worker.fetch(new Request("https://test" + path, { headers: { "X-Gms-Key": "scan-token" } }), scan)).status, 200, path);
  const before = seen.length;
  assert.equal((await worker.fetch(new Request("https://test/market/catalog", { headers: { "X-Gms-Key": "undefined" } }), gate)).status, 403);
  seen.length = before;
  // A verified crawler is answered and counted as 'bot', so the owner's list shows everyone who called.
  assert.deepEqual(seen, ["bot /market/catalog"]);
  // A scanner trying paths we do not have gets the same 404 as before and is counted apart from calls that got data.
  seen.length = 0;
  for (const path of ["/user/reg.php", "/conf.js"]) assert.equal((await worker.fetch(new Request("https://test" + path), watch)).status, 404, path);
  assert.deepEqual(seen, ["nopath /user/reg.php", "nopath /conf.js"]);
  seen.length = 0;
  // A name opens nothing: anyone can type it.
  for (const path of ["/market/catalog", "/prices?ids=2040801"]) assert.equal((await worker.fetch(new Request("https://test" + path, { headers: { "User-Agent": "shop-collector" } }), gate)).status, 403, path);
  // Links opened directly and paths with their own credential are not behind the rule.
  assert.notEqual((await worker.fetch(new Request("https://test/internal/shop-scan", { method: "POST", body: "{}" }), e)).status, 403);
  assert.equal(
    (
      await worker.fetch(
        new Request("https://test/market/listings?channel=500", SITE),
        e,
      )
    ).status,
    400,
  );
  assert.equal(
    (await worker.fetch(new Request("https://test/market/history?id=no", SITE), e))
      .status,
    400,
  );
});

test("the NPC filter keeps items an NPC shop buys for at least 90% of the market price, best deal first", () => {
  const items = makeMarketIndex([[4000001, "부적", "Charm", "Etc", "", 0], [4000002, "석판", "Slate", "Etc", "", 0], [4000003, "원석", "Ore", "Etc", "", 0], [4000004, "뿔", "Horn", "Etc", "", 0]], "ko");
  const summaries = [
    { item: 4000001, open: 3, median: 20, low: 18 },
    { item: 4000002, open: 0, median: null, typical: 100 },
    { item: 4000003, open: 9, median: 1000, low: 900 },
    { item: 4000004, open: 1, median: 50, low: 50 },
  ];
  const sell = { 4000001: 24, 4000002: 92, 4000003: 10 };
  const rows = catalogRows(items, summaries, { category: "npc", npcSell: (id) => sell[id] || 0 });
  assert.deepEqual(rows.map((r) => r.id), [4000001, 4000002]);
  assert.equal(catalogRows(items, summaries, { category: "npc" }).length, 0, "no NPC prices, nothing claimed");
  assert.equal(catalogRows(items, summaries).length, 4, "other views unchanged");
});

test('"팔렸어요" reports show on a listing until a later sighting replaces them', async () => {
  const e = env();
  const id = add(e, { age: 30 * 60000 });
  e.sqlite.prepare('UPDATE listings SET gone_n = 2, gone_at = ? WHERE id = ?').run(stamp(Date.now() - 60000), id);
  let row = (await browseListings(e, p({ item: 2040801 }))).rows.find((r) => r.id === id);
  assert.equal(row.goneN, 2);
  e.sqlite.prepare('UPDATE listings SET last_seen = ? WHERE id = ?').run(stamp(Date.now() - 1000), id);
  row = (await browseListings(e, p({ item: 2040801 }))).rows.find((r) => r.id === id);
  assert.equal(row.goneN, undefined);
});

test('observed equipment values filter matching listings and totals before pagination; missing values do not equal zero', async () => {
  const e = env(), item = 1050006;
  const wanted = { stats: { INT: 21, PDD: 57 }, slots: 0, ups: 6 };
  let seller = 0;
  const insert = (opts, extra = {}) => {
    const id = add(e, { item, seller: `OptionSeller${++seller}`, ...extra });
    e.sqlite.prepare('UPDATE listings SET opts=? WHERE id=?').run(opts ? JSON.stringify(opts) : null, id);
    return id;
  };
  const first = insert(wanted, { price: 100 });
  const second = insert({ ...wanted, stats: { ...wanted.stats, MMP: 20 } }, { price: 200 });
  insert({ ...wanted, stats: { INT: 20, PDD: 57 } });
  insert({ ...wanted, stats: { INT: 21, PDD: 58 } });
  insert({ ...wanted, slots: 1 });
  insert({ stats: wanted.stats, ups: 6 });
  insert({ ...wanted, ups: 5 });
  insert(null);
  insert(wanted, { item: 1050007 });
  for (const [page, id] of [[1, first], [2, second]]) {
    const r = await browseListings(e, p({ item, opts: JSON.stringify(wanted), limit: 1, page, sort: 'price' }));
    assert.equal(r.total, 2);
    assert.equal(r.pages, 2);
    assert.deepEqual(r.rows.map((r) => r.id), [id]);
  }
  assert.equal((await browseListings(e, p({ item, opts: '{"stats":{"INT":22}}' }))).total, 0);
  for (const query of [{ item, opts: '{' }, { item, opts: '{}' }, { item, opts: '{"stats":{"FAKE":1}}' }, { opts: JSON.stringify(wanted) }, { item: 0, opts: JSON.stringify(wanted) }]) {
    await assert.rejects(() => browseListings(e, p(query)), /bad/);
  }
});

test('large listing totals stop counting early and keep pages beyond the count limit reachable', async () => {
  const e = env();
  e.sqlite.exec(`WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<10025)
    INSERT INTO listings(item,price,sold,seller,channel,room,reporter,last_seen)
    SELECT 2040801,x,0,'Seller',1,1,'test',datetime('now') FROM n`);
  const queries = [], prepare = e.DB.prepare;
  e.DB.prepare = (sql, args = []) => { queries.push(sql); return prepare(sql, args); };
  const first = await browseListings(e, p({ state: 'all', limit: 50 }));
  assert.equal(first.total, 10000);
  assert.equal(first.totalExact, false);
  assert.equal(first.hasMore, true);
  assert.ok(queries.some(sql => /COUNT\(\*\).*FROM \(SELECT 1 FROM listings.*LIMIT 10001\)/.test(sql)), 'the count subquery is bounded');
  const next = await browseListings(e, p({ state: 'all', page: 200, limit: 50 }));
  assert.equal(next.hasMore, true);
  assert.ok(next.pages > 200);
  const last = await browseListings(e, p({ state: 'all', page: 201, limit: 50 }));
  assert.equal(last.rows.length, 25);
  assert.equal(last.total, 10025);
  assert.equal(last.totalExact, true);
  assert.equal(last.hasMore, false);
});

test('unfiltered count cache does not leak into item-list or location filters', async () => {
  const e = env();
  add(e, { seller: 'One', item: 2040801, channel: 1, room: 1 });
  add(e, { seller: 'Two', item: 2040802, channel: 2, room: 2 });
  add(e, { seller: 'Three', item: 2040802, channel: 2, room: 2 });
  assert.equal((await browseListings(e, p({ state: 'all' }))).total, 3);
  for (const [q, expected] of [[{ ids: '2040801' }, 1], [{ channel: 1 }, 1], [{ room: 1 }, 1], [{ ids: '2040802' }, 2], [{ channel: 2 }, 2], [{ room: 2 }, 2]]) {
    const r = await browseListings(e, p({ state: 'all', ...q, limit: 1 }));
    assert.equal(r.total, expected);
    assert.equal(r.pages, expected);
    assert.equal(r.hasMore, expected > 1);
  }
});
test('free visitors see a listing five minutes after it is first seen; delay 0 shows it at once', async () => {
  const e = env();
  const old = add(e, { price: 100, seller: 'Old' }), fresh = add(e, { price: 50, seller: 'Fresh' });
  e.sqlite.prepare("UPDATE listings SET reporter='collector:shop'").run();
  e.sqlite.prepare('UPDATE listings SET first_seen=? WHERE id=?').run(stamp(Date.now() - 6 * 60000), old);
  e.sqlite.prepare('UPDATE listings SET first_seen=? WHERE id=?').run(stamp(Date.now() - 60000), fresh);
  const free = await browseListings(e, p({}), 5 * 60000), plus = await browseListings(e, p({}), 0);
  assert.deepEqual(free.rows.map((r) => r.seller), ['Old']);
  assert.equal(free.delayMin, 5);
  assert.deepEqual(plus.rows.map((r) => r.seller).sort(), ['Fresh', 'Old']);
  assert.equal(plus.delayMin, 0);
});
test('a listing first seen long ago and seen again just now shows that sighting five minutes late to free visitors', async () => {
  const e = env();
  const id = add(e, { price: 100, seller: 'Again', age: 30000 });
  e.sqlite.prepare("UPDATE listings SET reporter='collector:shop', first_seen=? WHERE id=?").run(stamp(Date.now() - 13 * 3600000), id);
  const free = await browseListings(e, p({}), 5 * 60000), plus = await browseListings(e, p({}), 0);
  const age = (s) => Date.now() - Date.parse(s.replace(' ', 'T') + 'Z');
  assert.equal(free.rows.length, 1);
  assert.ok(age(free.rows[0].seen) >= 5 * 60000 - 2000, 'free sees the sighting no later than five minutes ago');
  assert.ok(age(plus.rows[0].seen) < 60000, 'Plus sees the real sighting');
});
test("only the owner's collectors are late: a player's fresh scan shows at once to free visitors", async () => {
  const e = env();
  const player = add(e, { price: 100, seller: 'Player' }), shop = add(e, { price: 90, seller: 'Collector' });
  e.sqlite.prepare("UPDATE listings SET reporter='collector:shop', first_seen=? WHERE id=?").run(stamp(Date.now() - 60000), shop);
  e.sqlite.prepare("UPDATE listings SET reporter='abc123', first_seen=? WHERE id=?").run(stamp(Date.now() - 60000), player);
  const free = await browseListings(e, p({}), 5 * 60000);
  assert.deepEqual(free.rows.map((r) => r.seller), ['Player']);
  assert.equal(free.rows[0].reporter, undefined, 'reporter never leaves the worker');
});
