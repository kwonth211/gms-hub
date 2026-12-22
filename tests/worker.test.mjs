import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import worker from '../worker/src/index.js';
import { handleShopScan } from '../worker/src/shop-scan.js';

// Real SQLite executes the production SQL through a minimal D1 adapter.
function environment() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8'));
  // listing_history comes from migration 0002; its triggers are left out because every test write lands in the same second,
  // which the production scan interval never does. histories() copies listings in, as the migration's backfill does.
  sqlite.exec(fs.readFileSync(new URL('../worker/migrations/0002_listing_history.sql', import.meta.url), 'utf8').split('CREATE TRIGGER')[0]);
  // Megaphones carry parsed item/intent/price since migration 0009.
  sqlite.exec(fs.readFileSync(new URL('../worker/migrations/0009_megaphone_fields.sql', import.meta.url), 'utf8'));
  sqlite.exec(fs.readFileSync(new URL('../worker/migrations/0011_discord_alerts.sql', import.meta.url), 'utf8'));
  sqlite.exec(fs.readFileSync(new URL('../worker/migrations/0019_item_options.sql', import.meta.url), 'utf8'));
  const DB = { failUpdates: false, prepare(sql, args = []) {
    return { bind(...values) { return DB.prepare(sql, values); }, async first() { return sqlite.prepare(sql).get(...args) || null; },
      async all() { return { results: sqlite.prepare(sql).all(...args) }; }, async run() {
        if (DB.failUpdates && sql.startsWith('UPDATE listings')) throw new Error('unavailable');
        const r = sqlite.prepare(sql).run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
      } };
  }, async batch(statements) {
    sqlite.exec('BEGIN');
    try { const r = await Promise.all(statements.map((s) => s.run())); sqlite.exec('COMMIT'); return r; }
    catch (e) { sqlite.exec('ROLLBACK'); throw e; }
  } };
  return { DB, VOTE_SALT: 'local-test-only', sqlite };
}
const row = { item: 4000000, price: 100, qty: 1, sold: false, seller: 'Seller', channel: 20, room: 3 };
async function send(env, path, body, ip = 'test-a') {
  const req = new Request('https://test.invalid' + path, { method: 'POST', headers: { Origin: 'https://gms-hub.com', 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) });
  const r = await worker.fetch(req, env); return { status: r.status, data: await r.json() };
}
// The only upstream request is the public item index, replaced with a fixed local index.
globalThis.fetch = async () => Response.json([[4000000, '', 'Test item']]);

test('listing batches are all-or-nothing and reject truncation or invalid fields', async () => {
  const env = environment();
  assert.equal((await send(env, '/listings', { items: Array.from({ length: 101 }, () => row) })).status, 400);
  assert.equal((await send(env, '/listings', { items: [row, { ...row, channel: 0 }] })).status, 400);
  assert.equal((await send(env, '/listings', { items: [{ ...row, sold: 'false' }] })).status, 400);
  assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM listings').get().n, 0);
  assert.deepEqual((await send(env, '/listings', { items: [row] })).data, { stored: 1 });
  await send(env, '/listings', { items: [{ ...row, qty: 5, sold: true }] });
  const result = env.sqlite.prepare('SELECT qty, sold FROM listings').get();
  assert.equal(result.qty, 5); assert.equal(result.sold, 1);
  assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM listings').get().n, 1);
});

test('correction changes location, retries idempotently, and is limited to the original reporter', async () => {
  const env = environment();
  await send(env, '/listings', { items: [row] });
  const to = { ...row, price: 120, channel: 21, room: 4 };
  assert.equal((await send(env, '/listings/fix', { from: row, to }, 'someone-else')).status, 404);
  assert.deepEqual((await send(env, '/listings/fix', { from: row, to })).data, { fixed: 1 });
  assert.deepEqual((await send(env, '/listings/fix', { from: row, to })).data, { fixed: 1 });
  const result = env.sqlite.prepare('SELECT price, channel, room FROM listings').get();
  assert.equal(result.price, 120); assert.equal(result.channel, 21); assert.equal(result.room, 4);
  assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM listings').get().n, 1);
});

// 2026-11-30: a row that is someone else's is skipped and the rest of the upload is stored (the whole upload used to get a
// 409, which the page resent forever and which lost every other row of the shop).
test('a public upload cannot change another reporter or collector listing, even in a mixed batch', async () => {
  for (const owner of ['other-visitor', 'collector:shop', 'batch:market']) {
    const env = environment();
    await send(env, '/listings', { items: [row] });
    env.sqlite.prepare("UPDATE listings SET reporter = ?, last_seen = datetime('now', '-1 hour')").run(owner);
    const before = { ...env.sqlite.prepare('SELECT * FROM listings').get() };
    for (const change of [{ sold: true }, { qty: 9999 }]) {
      const r = await send(env, '/listings', { items: [{ ...row, seller: 'NewSeller' }, { ...row, ...change }] }, 'attacker');
      assert.equal(r.status, 200);
      assert.deepEqual(r.data, { stored: 2, skipped: 1 });
      assert.deepEqual({ ...env.sqlite.prepare('SELECT * FROM listings WHERE seller = ?').get(row.seller) }, before);
      assert.equal(env.sqlite.prepare("SELECT COUNT(*) AS n FROM listings WHERE seller = 'NewSeller'").get().n, 1);
      env.sqlite.exec("DELETE FROM listings WHERE seller = 'NewSeller'");
    }
    // Repeating identical public data is acknowledged without refreshing someone else's timestamp or ownership.
    const sequence = env.sqlite.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'listings'").get().seq;
    assert.deepEqual((await send(env, '/listings', { items: [row] }, 'attacker')).data, { stored: 1 });
    assert.deepEqual({ ...env.sqlite.prepare('SELECT * FROM listings').get() }, before);
    assert.equal(env.sqlite.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'listings'").get().seq, sequence);
  }
});

test('a collector insert racing with a public upload is not overwritten', async () => {
  const env = environment(), batch = env.DB.batch;
  env.DB.batch = async statements => {
    env.sqlite.prepare('INSERT INTO listings(item,price,qty,sold,seller,channel,room,reporter) VALUES(?,?,1,0,?,?,?,?)')
      .run(row.item, row.price, row.seller, row.channel, row.room, 'collector:shop');
    return batch(statements);
  };
  assert.equal((await send(env, '/listings', { items: [{ ...row, qty: 9999, sold: true }] }, 'attacker')).status, 200);
  assert.deepEqual({ ...env.sqlite.prepare('SELECT qty,sold,reporter FROM listings').get() }, { qty: 1, sold: 0, reporter: 'collector:shop' });
});

test('a collector refresh takes ownership so the original public reporter cannot alter or remove it', async () => {
  const env = environment();
  await send(env, '/listings', { items: [row] });
  env.sqlite.exec("UPDATE listings SET last_seen = datetime('now', '-1 hour')");
  const request = new Request('https://test.invalid/internal/shop-scan', { method: 'POST', headers: { Authorization: 'Bearer local-scan-test' },
    body: JSON.stringify({ channel: row.channel, room: row.room, seen: new Date(Date.now() - 1000).toISOString().slice(0, 19).replace('T', ' '), rows: [row] }) });
  assert.equal((await handleShopScan(request, { ...env, SHOP_SCAN_TOKEN: 'local-scan-test' }, async () => new Set([row.item]))).status, 200);
  assert.equal(env.sqlite.prepare('SELECT reporter FROM listings').get().reporter, 'collector:shop');
  assert.deepEqual((await send(env, '/listings', { items: [{ ...row, sold: true }] })).data, { stored: 1, skipped: 1 });
  assert.equal(env.sqlite.prepare('SELECT sold FROM listings').get().sold, 0);
  assert.equal((await send(env, '/listings/fix', { from: row, to: { ...row, qty: 2 } })).status, 404);
  assert.deepEqual((await send(env, '/listings/remove', { listing: row })).data, { removed: 0 });
});

test('a correction conflict or database failure never deletes the original listing', async () => {
  const env = environment();
  await send(env, '/listings', { items: [row, { ...row, price: 200 }] });
  assert.equal((await send(env, '/listings/fix', { from: row, to: { ...row, price: 200 } })).status, 409);
  env.DB.failUpdates = true;
  assert.equal((await send(env, '/listings/fix', { from: row, to: { ...row, price: 300 } })).status, 503);
  assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM listings').get().n, 2);
  assert.equal(env.sqlite.prepare('SELECT price FROM listings ORDER BY price').get().price, 100);
});

test('price summaries do not discard sold prices merely because asking prices are higher', async () => {
  const env = environment();
  for (const [price, kind] of [[10, 'sold'], [12, 'sold'], [14, 'sold'], [1000, 'selling'], [1100, 'selling'], [1200, 'selling']])
    env.sqlite.prepare("INSERT INTO prices (item, price, kind, reporter) VALUES (4000000, ?, ?, 'test')").run(price, kind);
  const r = await worker.fetch(new Request('https://test.invalid/prices?ids=4000000', { headers: { Origin: 'https://gms-hub.com' } }), env);
  const summary = (await r.json())['4000000'];
  assert.equal(summary.sold.median, 12); assert.equal(summary.selling.median, 1100);
  assert.equal(summary.basis, 'sold'); assert.equal(summary.median, 12);
});

test('rankings publish a median with an explicit sold/asking basis and matching history', async () => {
  const env = environment();
  await send(env, '/listings', { items: [row, { ...row, price: 10, sold: true }, { ...row, price: 14, sold: true }] });
  env.sqlite.exec('INSERT OR IGNORE INTO listing_history SELECT id,item,price,qty,sold,seller,channel,room,last_seen FROM listings');
  const res = await worker.fetch(new Request('https://test.invalid/market/top', { headers: { Origin: 'https://gms-hub.com' } }), env);
  const data = await res.json();
  assert.equal(data.items[0].median, 12);
  assert.equal(data.items[0].basis, 'sold');
  assert.equal(data.items[0].spark.at(-1), 12);
  assert.equal(data.stats.listings, 3);
});

test('item details disclose truncation and return the latest 400 observations deterministically', async () => {
  const env = environment();
  // First seen ten minutes ago: free visitors see a listing only five minutes after it first appears.
  const insert = env.sqlite.prepare("INSERT INTO listings (item, price, seller, channel, room, reporter, first_seen) VALUES (4000000, ?, 'Test', 1, 1, 'test', datetime('now', '-10 minutes'))");
  for (let i = 1; i <= 401; i++) insert.run(i);
  const get = async () => (await worker.fetch(new Request('https://test.invalid/market/item?id=4000000', { headers: { Origin: 'https://gms-hub.com' } }), env)).json();
  const data = await get();
  assert.equal(data.limit, 400);
  assert.equal(data.truncated, true);
  assert.equal(data.listings.length, 400);
  assert.equal(data.listings[0].price, 401);
  assert.equal(data.listings.at(-1).price, 2);
  assert.ok(Number.isFinite(Date.parse(data.asOf)));
  env.sqlite.prepare('DELETE FROM listings WHERE price = 401').run();
  assert.equal((await get()).truncated, false);
});

test('identical scanner frames within 15 minutes cause no writes; stock and sold changes still persist',async()=>{
 const e=environment();await send(e,'/listings',{items:[row]});
 const before=e.sqlite.prepare('SELECT total_changes() AS n').get().n;
 const sequence=e.sqlite.prepare("SELECT seq FROM sqlite_sequence WHERE name='listings'").get().seq;
 await send(e,'/listings',{items:[row]});await send(e,'/listings',{items:[row]});
 assert.equal(e.sqlite.prepare('SELECT total_changes() AS n').get().n,before);
 assert.equal(e.sqlite.prepare("SELECT seq FROM sqlite_sequence WHERE name='listings'").get().seq,sequence);
 await send(e,'/listings',{items:[{...row,qty:2,sold:true}]});
 assert.deepEqual({...e.sqlite.prepare('SELECT qty,sold FROM listings').get()},{qty:2,sold:1});
 e.sqlite.exec("UPDATE listings SET last_seen=datetime('now','-16 minutes')");
 await send(e,'/listings',{items:[{...row,qty:2,sold:true}]});
 assert.ok(Date.now()-Date.parse(e.sqlite.prepare('SELECT last_seen FROM listings').get().last_seen.replace(' ','T')+'Z')<5000);
});

test('one stray sale never outranks many asking prices in the headline', async () => {
  const env = environment();
  for (const [price, kind] of [[50, 'sold'], [200, 'selling'], [210, 'selling'], [220, 'selling'], [230, 'selling']])
    env.sqlite.prepare("INSERT INTO prices (item, price, kind, reporter) VALUES (4000000, ?, ?, 'test')").run(price, kind);
  const summary = (await (await worker.fetch(new Request('https://test.invalid/prices?ids=4000000', { headers: { Origin: 'https://gms-hub.com' } }), env)).json())['4000000'];
  assert.equal(summary.basis, 'selling'); assert.equal(summary.median, 215); assert.equal(summary.sold.n, 1);
});

test('the 7-day line counts a listing on every day between its first and last sighting', async () => {
  const env = environment();
  await send(env, '/listings', { items: [row] });
  // First seen two days ago, still listed now at the same price: on sale on all three days.
  env.sqlite.exec("UPDATE listings SET first_seen = datetime('now','-2 days','-1 hour')");
  await send(env, '/listings', { items: [{ ...row, seller: 'Other', price: 80 }] });
  // Ten minutes old, so the free history (five minutes late) shows it too.
  env.sqlite.exec("UPDATE listings SET first_seen = datetime('now','-10 minutes') WHERE seller = 'Other'");
  const data = await (await worker.fetch(new Request('https://test.invalid/market/top', { headers: { Origin: 'https://gms-hub.com' } }), env)).json();
  const spark = data.items[0].spark;
  assert.deepEqual(spark.slice(-3), [100, 100, 90]);
  // Hour by hour the first shop fills the whole day; the second only the last hour.
  const hours = data.items[0].hours;
  assert.equal(hours.length, 24);
  assert.equal(hours[0], 100);
  assert.equal(hours.at(-1), 90);
  const hist = await (await worker.fetch(new Request('https://test.invalid/market/history?id=4000000', { headers: { Origin: 'https://gms-hub.com' } }), env)).json();
  assert.equal(hist.rows.length, 4, 'three days of the first shop plus one of the second');
});

test('a shop seen again unchanged adds history at most every 6 hours; changes always record', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8'));
  for (const f of ['0002_listing_history.sql', '0004_trim_writes.sql']) db.exec(fs.readFileSync(new URL(`../worker/migrations/${f}`, import.meta.url), 'utf8'));
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM listing_history').get().n;
  db.exec("INSERT INTO listings (item,price,seller,channel,room,reporter,last_seen) VALUES (4000000,100,'Shop',1,1,'t','2026-11-11 00:00:00')");
  assert.equal(count(), 1);
  db.exec("UPDATE listings SET last_seen='2026-11-11 01:00:00'");
  db.exec("UPDATE listings SET last_seen='2026-11-11 05:59:00'");
  assert.equal(count(), 1, 'unchanged re-sightings within 6 hours add nothing');
  db.exec("UPDATE listings SET last_seen='2026-11-11 06:30:00'");
  assert.equal(count(), 2, 'a sighting more than 6 hours after the last kept one is kept');
  db.exec("UPDATE listings SET last_seen='2026-11-11 07:00:00', sold=1");
  assert.equal(count(), 3, 'a sale is always recorded');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='listings_seller_location'").get().n, 0);
});

test('after migration 0005 listing writes no longer copy into listing_history', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8'));
  for (const f of fs.readdirSync(new URL('../worker/migrations/', import.meta.url)).sort()) db.exec(fs.readFileSync(new URL(`../worker/migrations/${f}`, import.meta.url), 'utf8'));
  db.exec("INSERT INTO listings (item,price,seller,channel,room,reporter) VALUES (4000000,100,'Shop',1,1,'t')");
  db.exec("UPDATE listings SET sold=1");
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM listing_history').get().n, 0);
});

test('prices fall back to the reference price for items with no scans or reports', async () => {
  const env = environment();
  env.sqlite.exec("INSERT INTO item_summary (item, typical, day, week, sales, at) VALUES (4000000, 5000, 2, -3, 40, '2026-11-11 10:00:00'), (4000001, 7000, null, null, 3, '2026-11-11 10:00:00')");
  await send(env, '/listings', { items: [{ ...row, price: 6500 }] });
  const out = await (await worker.fetch(new Request('https://test.invalid/prices?ids=4000000,4000001', { headers: { Origin: 'https://gms-hub.com' } }), env)).json();
  assert.equal(out['4000001'].basis, 'typical'); assert.equal(out['4000001'].median, 7000); assert.equal(out['4000001'].n, 0);
  assert.equal(out['4000000'].basis, 'selling'); assert.equal(out['4000000'].median, 6500); assert.equal(out['4000000'].typical.price, 5000);
});

test('megaphones need the token, dedupe repeats within ten minutes and list newest first', async () => {
  const env = { ...environment(), MEGAPHONE_TOKEN: 'mega-test' };
  const post = (rows, token = 'mega-test') => worker.fetch(new Request('https://test.invalid/internal/megaphone', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }) }), env).then((r) => r.json().then((d) => ({ status: r.status, ...d })));
  const now = new Date().toISOString();
  const row = { seen: now, kind: 'super', color: 'Y', channel: 2, nick: 'Eugy', text: '[Shoes Speed Scroll: Intermediate] S > 132K NOW' };
  assert.equal((await post([row], 'nope')).status, 401);
  assert.equal((await post([row, { ...row, nick: 'suinosora', color: 'P', text: 'S > earring crit dmg 60% 380k ea' }])).accepted, 2);
  assert.equal((await post([row])).accepted, 0);
  assert.equal((await post([{ ...row, nick: 'bad nick!' }])).accepted, 0);
  const list = await (await worker.fetch(new Request('https://test.invalid/megaphones', { headers: { Origin: 'https://gms-hub.com' } }), env)).json();
  assert.equal(list.rows.length, 2); assert.equal(list.rows[0].nick, 'suinosora'); assert.equal(list.rows[1].color, 'Y');
});

test('megaphone tooltip options survive authenticated ingest and public reads without a schema change', async () => {
  const env = { ...environment(), MEGAPHONE_TOKEN: 'mega-test' };
  const opts = { stats: { PAD: 68 }, slots: 0, used: 7, ups: 2, attackSpeed: 'average', knockback: 20 };
  const rows = [{ seen: new Date().toISOString(), kind: 'item', color: 'Y', nick: 'Seller', channel: 11, text: '[Vaulter 2000] S> offer', opts }, { seen: new Date().toISOString(), kind: 'item', nick: 'ScrollSeller', text: '[Claw Attack Scroll: Intermediate] S> 400k', opts: { scroll: { chance: 60, stats: { PAD: 2 } } } }];
  const response = await worker.fetch(new Request('https://test.invalid/internal/megaphone', { method: 'POST', headers: { Authorization: 'Bearer mega-test' }, body: JSON.stringify({ rows }) }), env);
  assert.equal((await response.json()).accepted, 2);
  const list = await (await worker.fetch(new Request('https://test.invalid/megaphones', { headers: { Origin: 'https://gms-hub.com' } }), env)).json();
  assert.deepEqual(list.rows.find((r) => r.nick === 'Seller').opts, opts);
  assert.deepEqual(list.rows.find((r) => r.nick === 'ScrollSeller').opts, { scroll: { chance: 60, stats: { PAD: 2 } } });
});

test('price summaries are cached per item, so overlapping id lists only read the items not seen yet', async () => {
  const env = environment();
  for (const item of [4000000, 4000001]) for (const price of [100, 110, 120])
    env.sqlite.prepare("INSERT INTO prices (item, price, kind, reporter) VALUES (?, ?, 'selling', 'test')").run(item, price);
  const store = new Map();
  globalThis.caches = { default: {
    async match(req) { const v = store.get(new URL(req.url).href); return v ? new Response(v) : undefined; },
    async put(req, res) { store.set(new URL(req.url).href, await res.text()); },
  } };
  try {
    const listingReads = [];
    const prepare = env.DB.prepare.bind(env.DB);
    env.DB.prepare = (sql, args) => { if (args && sql.includes('FROM listings')) listingReads.push(JSON.parse(args[0])); return prepare(sql, args); };
    const get = async (ids) => (await worker.fetch(new Request('https://test.invalid/prices?ids=' + ids, { headers: { Origin: 'https://gms-hub.com' } }), env)).json();
    const a = await get('4000000');
    assert.equal(a['4000000'].median, 110);
    assert.equal(listingReads.length, 1);
    const b = await get('4000001,4000000,4999999');
    assert.equal(b['4000000'].median, 110);
    assert.equal(b['4000001'].median, 110);
    assert.equal(b['4999999'], undefined);
    // One day first for both new items, then 14 days only for the one with nothing today; 4000000 is never read again.
    assert.deepEqual(listingReads.slice(1), [[4000001, 4999999], [4999999]], 'only the uncached items were read');
    await get('4999999,4000001');
    assert.equal(listingReads.length, 3, 'items with nothing to show are cached too');
  } finally { delete globalThis.caches; }
});


test('live megaphone pushes preserve the same validated options as public reads', async () => {
  const pushes = [], pending = [];
  const env = { ...environment(), USAGE_BASELINE: '{}', MEGAPHONE_TOKEN: 'mega-test', PRESENCE: {
    idFromName: () => 'site', get: () => ({ fetch: async (_url, init) => { pushes.push(JSON.parse(init.body)); return new Response('ok'); } })
  } };
  const rows = [
    { nick: 'GearSeller', text: '[Work Gloves] S> offer', opts: { stats: { PAD: 11, CRD: 2 }, slots: 0, ups: 5 } },
    { nick: 'ScrollSeller', text: '[Claw Attack Scroll: Intermediate] S> 400k', opts: { scroll: { chance: 60, stats: { PAD: 2 } } } },
    { nick: 'ChatOnly', text: 'B> gloves' }
  ].map(r => ({ ...r, seen: new Date().toISOString(), kind: 'item', color: 'Y', channel: 11 }));
  const res = await worker.fetch(new Request('https://test.invalid/internal/megaphone', { method: 'POST', headers: { Authorization: 'Bearer mega-test' }, body: JSON.stringify({ rows }) }), env, { waitUntil: p => pending.push(p) });
  assert.equal(res.status, 200);
  await Promise.all(pending);
  const live = pushes.find(p => p.type === 'megaphones').rows;
  const saved = (await (await worker.fetch(new Request('https://test.invalid/megaphones', { headers: { Origin: 'https://gms-hub.com' } }), env)).json()).rows;
  for (const row of live) {
    assert.deepEqual(row.opts, rows.find(r => r.nick === row.nick).opts);
    assert.deepEqual(row.opts, saved.find(r => r.id === row.id).opts);
  }
  assert.equal(Object.hasOwn(live.find(r => r.nick === 'ChatOnly'), 'opts'), false);
});

test('late options enrich only the exact original megaphone and push its existing id', async () => {
  const pushes=[], pending=[];
  const env={...environment(),USAGE_BASELINE:'{}',MEGAPHONE_TOKEN:'mega-test',PRESENCE:{idFromName:()=> 'site',get:()=>({fetch:async(_url,init)=>{pushes.push(JSON.parse(init.body));return new Response('ok');}})}};
  const row={nick:'RetrySeller',text:'[Work Gloves] S> offer',seen:new Date().toISOString(),kind:'item',color:'Y',channel:11};
  const post=async r=>{const response=await worker.fetch(new Request('https://test.invalid/internal/megaphone',{method:'POST',headers:{Authorization:'Bearer mega-test'},body:JSON.stringify({rows:[r]})}),env,{waitUntil:p=>pending.push(p)});await Promise.all(pending);return response.json();};
  assert.equal((await post(row)).accepted,1);
  const id=pushes[0].rows[0].id,opts={stats:{PAD:11},slots:0,ups:5};
  assert.equal((await post({...row,channel:12,opts})).updated,undefined);
  assert.equal((await post({...row,seen:new Date(Date.parse(row.seen)+1000).toISOString(),opts})).updated,undefined);
  const result=await post({...row,opts});
  assert.equal(result.accepted,0);assert.equal(result.updated,1);
  assert.equal(pushes.at(-1).rows[0].id,id);assert.deepEqual(pushes.at(-1).rows[0].opts,opts);
  const count=pushes.length;
  assert.equal((await post({...row,opts:{stats:{PAD:99}}})).updated,undefined);
  assert.equal(pushes.length,count);
  assert.deepEqual(JSON.parse(env.sqlite.prepare('SELECT opts FROM megaphones WHERE id=?').get(id).opts),opts);
  assert.equal((await post({...row,opts:{stats:{PAD:11,CRT:2},slots:0,ups:5}})).updated,1);
  assert.deepEqual(pushes.at(-1).rows[0].opts,{...opts,stats:{PAD:11,CRT:2}});
  assert.equal((await post({...row,opts:{stats:{PAD:99,LUK:7}}})).updated,undefined);
  assert.deepEqual(JSON.parse(env.sqlite.prepare('SELECT opts FROM megaphones WHERE id=?').get(id).opts),{...opts,stats:{PAD:11,CRT:2}});
});

test('/prices reads one day first and gives the same summary as reading all 14 days', async () => {
  const env = environment();
  const { recentSummary } = await import('../worker/src/index.js');
  const { priceRows } = await import('../assets/price-basis.js');
  const ins = env.sqlite.prepare("INSERT INTO listings (item, price, sold, seller, channel, room, reporter, first_seen, last_seen, opts) VALUES (?, ?, ?, ?, 1, 1, 'collector:shop', datetime('now', ?), datetime('now', ?), ?)");
  let n = 0;
  const add = (item, price, sold, ago, opts = null) => ins.run(item, price, sold ? 1 : 0, 'S' + (++n), ago, ago, opts);
  // Ages stay 2 hours off whole days: a row exactly 3 days old left the 3-day window when the clock ticked mid-test.
  // busy: plenty today. quiet: only older rows. thin equip: today has 2 clean copies, older days more clean ones.
  for (let i = 0; i < 6; i++) add(4000000, 100 + i, i % 2, `-${i} hours`);
  for (let i = 0; i < 4; i++) add(4000000, 300, 0, `-${(5 + i) * 24 - 2} hours`);
  for (let i = 0; i < 4; i++) add(4000001, 50 + i, 0, `-${(2 + i) * 24 - 2} hours`);
  const clean = JSON.stringify({ used: 0, ups: 0, slots: 7 }), scrolled = JSON.stringify({ used: 2, ups: 2, slots: 5 });
  add(1302000, 1000, 0, '-1 hours', clean); add(1302000, 1100, 0, '-2 hours', clean);
  for (let i = 0; i < 4; i++) add(1302000, 9000, 0, `-${i + 1} hours`, scrolled);
  for (let i = 0; i < 3; i++) add(1302000, 1200 + i, 0, `-${(3 + i) * 24 - 2} hours`, clean);
  globalThis.fetch = async () => Response.json([[4000000, '', 'A'], [4000001, '', 'B'], [1302000, '', 'C']]);
  const ids = [4000000, 4000001, 1302000];
  const got = await (await worker.fetch(new Request('https://test.invalid/prices?ids=' + ids.join(','), { headers: { Origin: 'https://gms-hub.com' } }), env)).json();
  const all = env.sqlite.prepare("SELECT item, price, CASE WHEN sold THEN 'sold' ELSE 'selling' END AS kind, last_seen AS created_at, opts FROM listings WHERE last_seen >= datetime('now', '-14 days') ORDER BY last_seen DESC").all();
  for (const id of ids) {
    const want = recentSummary(priceRows(id, all.filter((r) => r.item === id)));
    const { typical, mega, ...mine } = got[id];
    assert.deepEqual(mine, JSON.parse(JSON.stringify(want)), 'item ' + id);
  }
  globalThis.fetch = async () => Response.json([[4000000, '', 'Test item']]);
});
