// A paying member's whole path through the real worker: membership status, undelayed listings (never shared-cached),
// the deal dashboard and an instant shop alert; a free account on the same data stays five minutes behind.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/src/index.js';
import { signSession } from '../worker/src/account.js';
import { notifyListings } from '../worker/src/discord-alerts.js';
const W = (f) => fs.readFileSync(new URL('../worker/' + f, import.meta.url), 'utf8');
function environment() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(W('schema.sql'));
  sqlite.exec(W('migrations/0002_listing_history.sql').split('CREATE TRIGGER')[0]);
  for (const f of ['0011_discord_alerts.sql', '0016_discord_price_alerts.sql', '0019_item_options.sql', '0021_listing_gone.sql', '0025_accounts.sql', '0036_plus_billing.sql', '0037_direct_payments.sql', '0038_plus_metrics.sql']) sqlite.exec(W('migrations/' + f));
  const DB = { prepare(sql, args = []) { return { bind: (...v) => DB.prepare(sql, v), first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }), run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }) }; },
    async batch(s) { return Promise.all(s.map((x) => x.run())); } };
  return { sqlite, DB, VOTE_SALT: 'local-test-only', DISCORD_CLIENT_SECRET: 'local-plus-path-only', DISCORD_BOT_TOKEN: 'local-only' };
}
const member = '111111111111111111', free = '222222222222222222';
test('a paid PayPal member gets Plus at once; a free account on the same data stays five minutes behind', async () => {
  const e = environment(), now = Date.now(), at = (ms) => new Date(now - ms).toISOString().slice(0, 19).replace('T', ' ');
  e.sqlite.prepare(`INSERT INTO plus_orders(id,user_id,method,amount,currency,status,created,expires,period_start,period_end,consent,test) VALUES('o1',?,'paypal',2,'USD','paid',?,?,?,?,'month-pass-v1',0)`)
    .run(member, now, now + 3600000, now - 1000, now + 30 * 86400000);
  const add = e.sqlite.prepare("INSERT INTO listings(item,price,qty,sold,seller,channel,room,reporter,first_seen,last_seen) VALUES(?,?,1,0,?,?,?,'collector:shop',?,?)");
  add.run(4000000, 100, 'Fresh', 8, 2, at(60000), at(60000));          // collector found it a minute ago
  add.run(4000000, 300, 'Known', 8, 1, at(13 * 3600000), at(90000));  // known for 13 h, seen again 1.5 min ago
  const tok = { member: await signSession(e.DISCORD_CLIENT_SECRET, { id: member }), free: await signSession(e.DISCORD_CLIENT_SECRET, { id: free }) };
  const get = (path, who) => worker.fetch(new Request('https://test.invalid' + path, { headers: { Origin: 'https://gms-hub.com', ...(who ? { Authorization: 'Bearer ' + tok[who] } : {}) } }), e);
  const status = await (await get('/billing/status', 'member')).json();
  assert.equal(status.access.active, true, 'billing status says Plus');
  const plusRes = await get('/market/listings?state=open&sort=recent&limit=10', 'member'), plus = await plusRes.json();
  assert.equal(plus.delayMin, 0);
  assert.deepEqual(plus.rows.map((r) => r.seller).sort(), ['Fresh', 'Known']);
  assert.equal(plusRes.headers.get('Cache-Control'), 'private, no-store', 'never stored in a shared cache');
  for (const who of ['free', null]) {
    const d = await (await get('/market/listings?state=open&sort=recent&limit=10', who)).json();
    assert.equal(d.delayMin, 5);
    assert.deepEqual(d.rows.map((r) => r.seller), ['Known'], `${who || 'anonymous'} does not see the new find`);
  }
  const dash = await (await get('/plus/dashboard', 'member')).json();
  assert.equal(dash.access.active, true); assert.ok(Array.isArray(dash.deals), 'member gets real deals');
  const locked = await (await get('/plus/dashboard', 'free')).json();
  assert.equal(locked.locked, true); assert.equal(locked.deals, undefined);
  // Shop alert: the member's DM goes at once, the free account's waits in the queue.
  for (const u of [member, free]) e.sqlite.prepare("INSERT INTO discord_alerts(user_id,item,intent,locale,dm_channel,price) VALUES(?,4000000,'sell','ko','dm-'||?,500)").run(u, u);
  const sent = [], queued = [], old = globalThis.fetch;
  globalThis.fetch = async (u, init) => { sent.push(String(u)); return Response.json({ id: 'm' }); };
  e.ALERT_DELAY = { idFromName: (n) => n, get: () => ({ fetch: async (_u, init) => { queued.push(JSON.parse(init.body)); return new Response('queued'); } }) };
  try { assert.equal(await notifyListings(e, [{ item: 4000000, price: 100, seller: 'Fresh', channel: 8, room: 2 }], () => 'Item'), 1); }
  finally { globalThis.fetch = old; }
  assert.ok(sent.some((u) => u.includes('/channels/dm-' + member + '/messages')), 'member DM sent now');
  assert.ok(!sent.some((u) => u.includes('dm-' + free)), 'free DM not sent now');
  assert.equal(queued.length, 1);
});
