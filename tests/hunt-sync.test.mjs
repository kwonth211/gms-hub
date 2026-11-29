import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { createHuntOutbox } from '../assets/hunt-outbox.js';
import { contribution, fillRunConditions } from '../assets/hunt-contribution.js';
import { settleHunt } from '../assets/hunt-ledger.js';
import { addExpRun } from '../worker/src/exp-runs.js';
import { handleToolReport } from '../worker/src/traffic.js';

const base = () => ({ id: 123456789, at: 125256789, route: 'pig-beach', job: 'thief', level: 25, party: 1, durationMs: 1800000, gained: 40000 });
const reply = (status = 200) => ({ status, ok: status === 200, json: async () => ({ ok: status === 200 }) });
function harness(send) {
  let seq = 0, rows = [base()], online = true, enabled = true;
  const timers = new Map(), reports = [], requests = [];
  const payload = row => contribution(row, 'client-a123', 'ko');
  const outbox = createHuntOutbox({ find: id => rows.find(r => r.id === id), payload, persist: () => true,
    send: (body, signal) => { requests.push(JSON.parse(body)); return send(body, signal); },
    online: () => online, enabled: () => enabled, report: (...r) => reports.push(r),
    later: (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; }, cancel: id => timers.delete(id) });
  return { ...outbox, timers, reports, requests, payload, get row() { return rows[0]; }, set online(v) { online = v; }, set enabled(v) { enabled = v; },
    remove: () => { rows = []; }, tick(ms) { const next = [...timers].find(([,v]) => v.ms === ms); assert.ok(next, `timer ${ms} exists`); timers.delete(next[0]); return next[1].fn(); } };
}

test('503 retries without editing or reloading, succeeds once, and does not resend an unchanged run', async () => {
  let n = 0; const h = harness(async () => reply(++n === 1 ? 503 : 200));
  h.queue(h.row); await h.tick(1200);
  assert.equal(h.row.autoPending, true); assert.equal(h.reports[0][0], 'http_5xx');
  await h.tick(5000); assert.equal(h.row.autoPending, false); assert.ok(h.row.autoShared);
  assert.equal(h.reports[1][0], 'ok'); assert.equal(h.reports[1][1].how, 'retry-200');
  h.queue(h.row); await h.tick(1200); assert.equal(h.requests.length, 2); assert.equal(h.timers.size, 0);
});
test('a hung request times out, aborts and retries; offline waiting sends no requests', async () => {
  let signal; const h = harness((_, s) => { signal = s; return new Promise(() => {}); });
  h.online = false; h.queue(h.row); await h.tick(1200); assert.equal(h.requests.length, 0);
  h.online = true; const pending = h.tick(30000); await h.tick(15000); await pending;
  assert.equal(signal.aborted, true); assert.equal(h.reports[0][0], 'timeout'); assert.equal(h.row.autoPending, true);
  assert.ok([...h.timers.values()].some(t => t.ms === 5000));
});
test('edits during a request are serialized and only the new payload is acknowledged', async () => {
  let resolve; const h = harness(() => new Promise(r => { resolve = r; }));
  h.queue(h.row); const pending = h.tick(1200);
  h.row.gained = 50000; h.queue(h.row); assert.equal(h.requests.length, 1);
  resolve(reply()); await pending; assert.equal(h.row.autoShared, undefined); assert.equal(h.row.autoPending, true);
  const next = h.tick(1200); resolve(reply()); await next;
  assert.equal(h.requests[1].perHour, 100000); assert.equal(h.row.autoPending, false);
});
test('invalid requests stop retrying, daily limits wait an hour, and missing conditions wait for edits', async () => {
  for (const status of [400, 429]) {
    const h = harness(async () => reply(status)); h.queue(h.row); await h.tick(1200);
    assert.equal(h.row.autoPending, true);
    assert.deepEqual([...h.timers.values()].map(t => t.ms), status === 429 ? [3600000] : []);
  }
  const h = harness(async () => reply()); h.row.job = null; h.queue(h.row); await h.tick(1200);
  assert.equal(h.requests.length, 0); assert.equal(h.timers.size, 0);
  fillRunConditions(h.row, { job: 'thief', level: 30, party: 2 });
  assert.equal(h.row.level, 25); assert.equal(h.row.party, 1);
  h.queue(h.row); await h.tick(1200); assert.equal(h.row.autoPending, false);
});
test('demo mode and deleted rows cannot contribute; malformed success responses stay pending', async () => {
  const h = harness(async () => ({ ...reply(), json: async () => ({}) }));
  h.enabled = false; h.queue(h.row); assert.equal(h.timers.size, 0);
  h.enabled = true; h.queue(h.row); await h.tick(1200); assert.equal(h.reports[0][0], 'bad_response');
  h.remove(); await h.tick(5000); assert.equal(h.requests.length, 1);
});
test('choosing missing conditions repairs only the current ended run, preserving known history', () => {
  const source = fs.readFileSync(new URL('../assets/exp.js', import.meta.url), 'utf8');
  const code = source.slice(source.indexOf('function saveMe() {'), source.indexOf('const families2'));
  const current = { ...base(), job: null }, older = { ...base(), id: 1, job: null }, queued = [];
  const sandbox = { log: [current, older], session: { samples: [{ t: current.id }] }, stream: null, demoOn: false,
    me: () => ({ level: 30, job: 'thief', party: 2 }), localStorage: { setItem() {} }, ME_KEY: 'key', $: () => ({ value: '' }), auto: {},
    saveChar() {}, showMe() {}, huntLedger: { refresh() {} }, fillRunConditions, saveLog: () => true, queueContribution: r => queued.push(r), renderLog() {} };
  vm.runInNewContext(code + '\nsaveMe();', sandbox);
  assert.equal(current.job, 'thief'); assert.equal(current.level, 25); assert.equal(older.job, null); assert.equal(queued.length, 1);
  current.job = null; sandbox.stream = {}; vm.runInNewContext(code + '\nsaveMe();', sandbox); assert.equal(current.job, null);
});
test('clearing a historical settlement queues net=null, and storage failure never queues an edit', () => {
  const source = fs.readFileSync(new URL('../assets/hunt-ledger-ui.js', import.meta.url), 'utf8');
  const edit = source.slice(source.indexOf('  function changed() {'), source.indexOf("  $('form').addEventListener('input'"));
  const commit = source.slice(source.indexOf('  function commit() {'), source.indexOf("  addEventListener('pagehide'"));
  for (const storageOK of [true, false]) {
    let rows = [{ ...base(), settlement: { version: 1, sampleEnd: base().at, input: { start: '100', end: '200', noPotions: true } } }];
    const sent = [], sandbox = { selected: base().id, dirty: false, saveTimer: null, demo: () => false, running: () => false,
      read: () => ({ start: '', end: '200', noPotions: true }), rows: () => rows, target: () => rows[0],
      persistRows: next => { if (storageOK) rows = next; return storageOK; }, refresh() {}, redrawLog() {}, $: () => ({}), L: (_, e) => e,
      clearTimeout() {}, settleHunt, error: () => 'incomplete', onSaved: row => sent.push(contribution(row, 'client-a123', 'ko')) };
    vm.runInNewContext(edit + commit + '\nchanged();commit();', sandbox);
    assert.equal(sent.length, storageOK ? 1 : 0);
    if (storageOK) assert.equal(sent[0].netPerHour, null); else assert.ok(rows[0].settlement);
  }
});
function database() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of ['0013_exp_runs.sql', '0035_hunt_settlements.sql']) sqlite.exec(fs.readFileSync(new URL('../worker/migrations/' + file, import.meta.url), 'utf8'));
  const DB = { prepare(sql, args = []) { return { bind: (...a) => DB.prepare(sql, a), first: async () => sqlite.prepare(sql).get(...args),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }) }; },
    async batch(stmts) { sqlite.exec('BEGIN'); try { const result = []; for (const s of stmts) result.push(await s.run()); sqlite.exec('COMMIT'); return result; } catch (e) { sqlite.exec('ROLLBACK'); throw e; } } };
  return { DB, sqlite, VOTE_SALT: 'test-only' };
}
const request = (ip, body) => ({ json: async () => body, headers: { get: () => ip } });
const hash = s => createHash('sha256').update(s).digest('hex').slice(0, 32);
test('same browser on another IP updates one row; separate browsers stay separate, and clearing net persists', async () => {
  const env = database(), b = contribution(base(), 'client-a123', 'ko');
  await addExpRun(request('192.0.2.1', { ...b, netPerHour: 50000 }), env);
  await addExpRun(request('198.51.100.1', { ...b, netPerHour: null }), env);
  assert.equal(env.sqlite.prepare('SELECT count(*) n FROM exp_runs').get().n, 1);
  assert.equal(env.sqlite.prepare('SELECT net_per_hour FROM exp_runs').get().net_per_hour, null);
  await addExpRun(request('198.51.100.1', { ...b, client: 'client-b123' }), env);
  assert.equal(env.sqlite.prepare('SELECT count(DISTINCT voter) n FROM exp_runs').get().n, 2); env.sqlite.close();
});
test('legacy rows migrate on the original network without duplicates or resetting the daily cap', async () => {
  const env = database(), b = contribution(base(), 'client-a123', 'ko'), ip = '192.0.2.1';
  const legacy = hash(`${env.VOTE_SALT}:exp:${ip}:${b.client}`);
  for (let i = 0; i < 20; i++) await addExpRun(request(ip, { ...b, run: 'r00000' + i }), env);
  env.sqlite.prepare('UPDATE exp_runs SET voter = ?').run(legacy);
  // An upgraded browser on a new network has already written one matching run.
  await addExpRun(request('198.51.100.1', { ...b, run: 'r000000' }), env);
  assert.equal((await addExpRun(request(ip, { ...b, run: 'r000000', netPerHour: 123 }), env)).status, 200);
  assert.equal(env.sqlite.prepare('SELECT count(*) n FROM exp_runs').get().n, 20);
  assert.equal(env.sqlite.prepare('SELECT count(DISTINCT voter) n FROM exp_runs').get().n, 1);
  assert.equal((await addExpRun(request(ip, { ...b, run: 'r-new-one' }), env)).status, 429); env.sqlite.close();
});
test('transfer telemetry is separately indexed and does not store run IDs, clients, wallets or notes', async () => {
  const points = [], body = { tool: 'exp_sync', outcome: 'http_5xx', how: 'retry-503', client: 'secret-client', run: 'secret-run', start: 12345, spot: 'secret-note' };
  const result = await handleToolReport({ json: async () => body, headers: { get: () => '' } }, { TOOLS: { writeDataPoint: p => points.push(p) } });
  assert.equal(result.ok, true); assert.deepEqual(points[0].indexes, ['exp_sync']);
  assert.doesNotMatch(JSON.stringify(points), /secret|12345/);
});
test('dashboard keeps transfer failures out of reader health and labels attempt counts', () => {
  const source = fs.readFileSync(new URL('../assets/traffic-dash.js', import.meta.url), 'utf8');
  const code = source.slice(source.indexOf('// Runs of the screen-reading'), source.indexOf('// The last 7 days against'));
  const sandbox = { esc: s => String(s), nf: n => String(n), foldTable: (_, rows) => rows.join('') };
  const tools = { days: [{tool:'exp',outcome:'ok',day:'2026-11-29',n:1,lv:1},{tool:'exp_sync',outcome:'http_5xx',day:'2026-11-29',n:2}], why:[{tool:'exp_sync',outcome:'http_5xx',n:2,how:'retry-503',last:1}] };
  vm.runInNewContext(code + '\nthis.reader = toolPanel; this.sync = huntSyncPanel;', sandbox);
  assert.doesNotMatch(sandbox.reader({ tools }), /exp_sync|http_5xx/);
  assert.match(sandbox.sync({ tools }), /실패 2/); assert.match(sandbox.sync({ tools }), /재시도도 횟수/);
});
