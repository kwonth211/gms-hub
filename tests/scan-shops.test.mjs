import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { noteScanShops, scanShops, refreshFaces, pruneScanShops, cleanTitle } from '../worker/src/scan-shops.js';

// /trade/'s list of shops people scanned (owner 2026-11-26): scan_shops remembers the shops in each Shop Scan upload,
// and the list shows each with what it still sells, read from listings.
function environment() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of ['schema.sql', 'migrations/0001_market_batch.sql', 'migrations/0002_listing_history.sql', 'migrations/0019_item_options.sql', 'migrations/0033_scan_shops.sql', 'migrations/0034_scan_shop_title.sql'])
    sqlite.exec(fs.readFileSync(new URL('../worker/' + file, import.meta.url), 'utf8'));
  const DB = { prepare(sql, args = []) { return { bind(...a) { return DB.prepare(sql, a); }, async first() { return sqlite.prepare(sql).get(...args) || null; }, async all() { return { results: sqlite.prepare(sql).all(...args) }; }, async run() { const r = sqlite.prepare(sql).run(...args); return { meta: { changes: r.changes } }; } }; },
    async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; } };
  return { DB, sqlite };
}
const add = (e, seller, item, price, { qty = 1, sold = 0, ch = 3, room = 7, ago = 10, reporter = 'v1', opts = null } = {}) =>
  e.sqlite.prepare(`INSERT INTO listings (item, price, qty, sold, seller, channel, room, reporter, first_seen, last_seen, opts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?), datetime('now', ?), ?)`)
    .run(item, price, qty, sold, seller, ch, room, reporter, `-${ago} minutes`, `-${ago} minutes`, opts);

test('an upload notes each shop once; the list shows scanned shops with their items, open first and dearest first', async () => {
  const e = environment();
  add(e, 'Hookstk', 2040801, 1600000);
  add(e, 'Hookstk', 4010000, 60, { qty: 100 });
  add(e, 'Hookstk', 1082000, 2000000, { sold: 1, opts: '{"stats":{"PAD":4},"slots":1}' });
  add(e, 'OtherShop', 2040801, 1500000, { reporter: 'collector:shop' }); // never scanned by a visitor: not listed
  await noteScanShops(e, [{ seller: 'Hookstk', channel: 3, room: 7 }, { seller: 'Hookstk', channel: 3, room: 7 }]);
  assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM scan_shops').get().n, 1);
  const { shops } = await scanShops(e);
  assert.equal(shops.length, 1);
  assert.deepEqual([shops[0].seller, shops[0].ch, shops[0].room], ['Hookstk', 3, 7]);
  assert.deepEqual(shops[0].items.map((i) => [i[0], i[3]]), [[2040801, 0], [4010000, 0], [1082000, 1]]);
  assert.deepEqual(shops[0].items[2][4], { stats: { PAD: 4 }, slots: 1 });
  assert.equal(shops[0].face, null);
});

// Owner 2026-11-29: a recognised shop is listed even when everything read lately is sold.
test('a shop scanned more than a day ago is not listed, a sold-out one is; old rows are pruned after a week', async () => {
  const e = environment();
  add(e, 'Early', 2040801, 1600000);
  add(e, 'AllSold', 2040801, 1600000, { sold: 1 });
  await noteScanShops(e, [{ seller: 'Early', channel: 3, room: 7 }, { seller: 'AllSold', channel: 3, room: 7 }]);
  e.sqlite.exec("UPDATE scan_shops SET at = datetime('now', '-25 hours') WHERE seller = 'Early'");
  assert.deepEqual((await scanShops(e)).shops.map((s) => [s.seller, s.items.every((i) => i[3])]), [['AllSold', true]]);
  e.sqlite.exec("UPDATE scan_shops SET at = datetime('now', '-8 days') WHERE seller = 'Early'");
  await pruneScanShops(e);
  assert.deepEqual(e.sqlite.prepare('SELECT seller FROM scan_shops').all().map((r) => r.seller), ['AllSold']);
});

test('owner pictures come from the ranking a few at a time; a missing character is remembered, not asked again', async () => {
  const e = environment();
  add(e, 'Hookstk', 2040801, 1600000);
  add(e, 'NoRank', 2040801, 1600000, { room: 8 });
  await noteScanShops(e, [{ seller: 'Hookstk', channel: 3, room: 7 }, { seller: 'NoRank', channel: 3, room: 8 }]);
  const asked = [];
  const lookup = async (name) => { asked.push(name); return name === 'Hookstk' ? { status: 200, body: { data: { name: 'Hookstk', level: 61, job: 'Hermit', photo: 'https://classicrank.com/p/1.png' } } } : { status: 404, body: {} }; };
  assert.deepEqual(await refreshFaces(e, lookup), { asked: 2, found: 1 });
  assert.deepEqual(await refreshFaces(e, lookup), { asked: 0, found: 0 });
  assert.equal(asked.length, 2);
  const { shops } = await scanShops(e);
  assert.deepEqual(shops.find((s) => s.seller === 'Hookstk').face, { photo: 'https://classicrank.com/p/1.png', level: 61, job: 'Hermit' });
  assert.equal(shops.find((s) => s.seller === 'NoRank').face, null);
  // A failed lookup (ranking down) is tried again next run.
  e.sqlite.exec('DELETE FROM seller_faces');
  assert.deepEqual(await refreshFaces(e, async () => ({ status: 503 })), { asked: 2, found: 0 });
  assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM seller_faces').get().n, 0);
});

test('a shop shows only what it held at its latest scan, not items from an earlier scan of the same shop', async () => {
  const e = environment();
  // Earlier today the owner sold a scroll and a candy here; now the shop holds one blue potion.
  add(e, 'Hookstk', 2040801, 32222, { ago: 300 });
  add(e, 'Hookstk', 2022179, 299, { ago: 300 });
  add(e, 'Hookstk', 2000003, 220, { ago: 2 });
  // Items sent together at the latest scan, a few minutes apart, all stay.
  add(e, 'Juky', 1302004, 40000, { ch: 28, room: 8, ago: 20 });
  add(e, 'Juky', 4031000, 7500, { ch: 28, room: 8, ago: 2 });
  await noteScanShops(e, [{ seller: 'Hookstk', channel: 3, room: 7 }, { seller: 'Juky', channel: 28, room: 8 }]);
  const { shops } = await scanShops(e);
  const by = Object.fromEntries(shops.map((s) => [s.seller, s.items.map((i) => i[0])]));
  assert.deepEqual(by.Hookstk, [2000003]);
  assert.deepEqual(by.Juky.sort(), [1302004, 4031000]);
  assert.equal(shops.find((s) => s.seller === 'Hookstk').items[0].length, 5);
});

test('a shop keeps the title read by Shop Scan; links and real-money words never go on the page', async () => {
  const e = environment();
  add(e, 'Hookstk', 2000003, 220, { ago: 2 });
  await noteScanShops(e, [{ seller: 'Hookstk', channel: 3, room: 7, title: '  222 ' }]);
  await noteScanShops(e, [{ seller: 'Hookstk', channel: 3, room: 7 }]); // a later upload before the title is read again
  const { shops } = await scanShops(e);
  assert.equal(shops[0].title, '222');
  assert.equal(cleanTitle('EQ/ETC ORE chip chip'), 'EQ/ETC ORE chip chip');
  assert.equal(cleanTitle('selling mesos paypal'), null);
  assert.equal(cleanTitle('visit www.cheap.com'), null);
  assert.equal(cleanTitle('$5 for 10m'), null);
  assert.equal(cleanTitle('   '), null);
  assert.equal(cleanTitle('x'.repeat(60)).length, 40);
});

test('a seller scanned at a new channel or room is listed there only; the older place is closed', async () => {
  const e = environment();
  add(e, 'Hookstk', 2000003, 219, { ch: 15, room: 7, ago: 20 });
  add(e, 'Hookstk', 4010004, 500, { ch: 15, room: 10, ago: 1 });
  e.sqlite.prepare("INSERT INTO scan_shops (seller, channel, room, at) VALUES ('Hookstk', 15, 7, datetime('now', '-20 minutes')), ('Hookstk', 15, 10, datetime('now', '-1 minutes'))").run();
  const { shops } = await scanShops(e);
  assert.deepEqual(shops.map((s) => [s.seller, s.room]), [['Hookstk', 10]]);
});

test('a new seller in an upload gets a picture right away; one already looked up is not asked again', async () => {
  const e = environment();
  e.sqlite.prepare("INSERT INTO seller_faces (key, nick, photo, level, job, checked_at) VALUES ('known1', 'Known1', 'p.png', 30, 'Thief', datetime('now'))").run();
  const asked = [];
  const lookup = async (n) => { asked.push(n); return { status: 200, body: { data: { name: n, photo: `https://x/${n}.png`, level: 10, job: 'Mage' } } }; };
  const r = await refreshFaces(e, lookup, 2, ['Known1', 'NewSeller1', 'NewSeller2', 'NewSeller3']);
  assert.deepEqual(asked, ['NewSeller1', 'NewSeller2']);
  assert.equal(r.found, 2);
  assert.equal(e.sqlite.prepare("SELECT photo FROM seller_faces WHERE key='newseller1'").get().photo, 'https://x/NewSeller1.png');
});

import { recentShop, visibleShop, searchShops } from '../assets/shop-directory.js';

test('a seven-day booth is not a live listing or a fresh Discord post', async () => {
  const env = environment();
  for (const [seller,hours] of [['Fresh',3],['Older',25],['Week',167],['Gone',169]]) {
    add(env, seller, 1082002, 4000000, {ago:hours*60});
    env.sqlite.prepare("INSERT INTO scan_shops (seller, channel, room, at) VALUES (?,3,7,datetime('now',?))").run(seller,`-${hours} hours`);
  }
  const booths = async days => (await scanShops(env, days)).shops.map(s => s.seller);
  assert.deepEqual(await booths(), ['Fresh']);
  assert.deepEqual(await booths(30), ['Fresh']);
  assert.deepEqual(await booths(7), ['Fresh','Older','Week']);
  await noteScanShops(env, [{seller:'Older',channel:6,room:8}]);
  // No resurrected booth at the old location while the new location lacks inventory.
  assert.deepEqual(await booths(7), ['Fresh','Week']);
  add(env, 'Older', 1082003, 101, {ch:6, room:8, ago:1});
  add(env, 'Older', 1082004, 102, {ch:6, room:8, ago:2000});
  const [newest] = (await scanShops(env,7)).shops;
  assert.deepEqual([newest.seller,newest.ch,newest.room],['Older',6,8]);
  assert.deepEqual(newest.items.map(i => i[0]), [1082003]);
});

test('moving stalls do not exhaust the weekly limit before sellers are deduplicated', async () => {
  const e=environment();
  const post=e.sqlite.prepare("INSERT INTO scan_shops (seller, channel, room, at) VALUES (?,?,?,datetime('now',?))");
  for(let i=1;i<=80;i++) {
    const seller='Shop'+i;
    for(let room=1;room<=4;room++) post.run(seller,3,room,`-${5-room} minutes`);
    add(e,seller,1082002,500,{room:4,ago:1});
  }
  const {shops}=await scanShops(e,7);
  assert.equal(shops.length,80);
  assert(shops.every(s=>s.room===4));
});

test('directory honors exact cutoffs, bilingual item search, seller, sign and unsold inventory', () => {
  const now=Date.UTC(2026,11,21,12);
  const make=hours=>({seller:'Shop'+hours,at:new Date(now-hours*36e5).toISOString().slice(0,19).replace('T',' '),ch:3,room:8,title:'Cheap Gear',items:[[1,11,1,0],[2,50,1,1]]});
  const list=[make(23),make(24),make(167),make(168)];
  const labels=new Map([[1,'노가다 목장갑|Work Gloves'],[2,'뇌전 수리검|Steely Throwing Knives']]);
  const find=(q,recent=false)=>searchShops(list,q,recent,labels,now).map(s=>s.seller);
  assert(!recentShop(make(24),now));
  assert(!recentShop({...make(1),seen:make(30).at},now));
  assert(!visibleShop(make(168),now));
  assert(!visibleShop({...make(23),at:'invalid'},now));
  assert.deepEqual(find('목장갑'),['Shop23','Shop24','Shop167']);
  assert.deepEqual(find('Gloves WORK',true),['Shop23','Shop24']); // three days by default
  assert.deepEqual(searchShops([make(71),make(72)],'',true,labels,now).map(s=>s.seller),['Shop71']);
  assert.deepEqual(find('cheap Shop24'),['Shop24']);
  assert.deepEqual(find('ch3 fm8 Shop167'),['Shop167']);
  assert.deepEqual(find('뇌전'),[]);
});

// Owner 2026-12-24: every scanned shop stays in the lists for seven days; a shorter window is only an optional filter.
test('the shop lists start with all seven days', async () => {
  const { searchShops } = await import('../assets/shop-directory.js');
  const now = Date.parse('2026-12-24T00:00:00Z');
  const shop = (seller, days) => ({ seller, title: '', ch: 1, room: 1, at: new Date(now - days * 86400000).toISOString().slice(0, 19).replace('T', ' '), items: [[2000003, 220, 1, 0]] });
  const shops = [shop('two', 2), shop('six', 6), shop('eight', 8)];
  assert.deepEqual(searchShops(shops, '', false, new Map(), now).map((s) => s.seller), ['two', 'six']);
  assert.deepEqual(searchShops(shops, '', true, new Map(), now).map((s) => s.seller), ['two']);
  const src = fs.readFileSync(new URL('../assets/market-shops.js', import.meta.url), 'utf8');
  assert.match(src, /query = '', recent = false;/);
  assert.doesNotMatch(src, /recent = nearCount/);
});

// Owner 2026-12-26: the booths looked unsorted because the order used the scan time and the label the listing time.
test('booths print the same time they are ordered by', () => {
  for (const f of ['market-shops.js', 'trade-board.js']) {
    const src = fs.readFileSync(new URL('../assets/' + f, import.meta.url), 'utf8');
    assert.match(src, /ago\(s\.at\)/);
    assert.doesNotMatch(src, /checkedAt|ago\(s\.seen\)/);
  }
});
