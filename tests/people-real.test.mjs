// Real-person count, bounce and pages per session (assets/analytics.js 'a'/'g' notes → worker handleHit → landingReport).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { handleHit, landingReport } from '../worker/src/traffic.js';

const code = fs.readFileSync(new URL('../assets/analytics.js', import.meta.url), 'utf8');

// One browser: storage survives page loads; each load runs the script again with its own listeners.
function browser() {
  const store = new Map(), sent = [];
  let clock = Date.UTC(2026, 11, 8, 3, 0, 0);
  const load = (path, { referrer = '', nav = 'navigate', ua = 'Mozilla/5.0 Chrome/131' } = {}) => {
    const listeners = {};
    const window = {};
    const ctx = {
      window, URL, crypto: { randomUUID: () => `id-${Math.random().toString(36).slice(2, 12)}` },
      Date: class extends Date { constructor(...a) { super(...(a.length ? a : [clock])); } static now() { return clock; } },
      navigator: { userAgent: ua, webdriver: false, sendBeacon: (url, body) => { sent.push(JSON.parse(body)); return true; } },
      localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
      location: { hostname: 'gms-hub.com', pathname: path, search: '' },
      performance: { getEntriesByType: () => [{ type: nav }] },
      document: { body: { dataset: { priceApi: 'https://api.test' } }, documentElement: { lang: 'ko' }, referrer, visibilityState: 'visible', addEventListener: () => {} },
      addEventListener: (ev, fn) => { (listeners[ev] ||= []).push(fn); },
      fetch: () => Promise.resolve()
    };
    vm.runInNewContext(code, ctx);
    return { fire: (ev, isTrusted = true) => (listeners[ev] || []).forEach((fn) => fn({ isTrusted })) };
  };
  return { load, sent, store, tick: (ms) => { clock += ms; } };
}

test('a page opened and left alone sends only the old notes, never a real person', () => {
  const b = browser();
  const p = b.load('/ko/tools/market/', { referrer: 'https://www.google.com/' });
  p.fire('pointermove', false); // a script-made event does not count
  assert.deepEqual(b.sent.map((x) => x.k), [['s', 'u']]);
  assert.equal(b.sent[0].r, 'www.google.com');
  assert.ok(b.sent[0].s, 'the session note carries its session id');
});

test('real input sends one "a" per session with the landing page and source; a reload of the same page alone does not', () => {
  const b = browser();
  b.load('/ko/tools/market/', { referrer: 'https://search.naver.com/' });
  b.tick(5000);
  const again = b.load('/ko/tools/market/', { nav: 'reload' });
  assert.equal(b.sent.length, 1, 'reloading one page is not a real person');
  again.fire('pointermove'); again.fire('wheel'); again.fire('keydown');
  const a = b.sent.filter((x) => x.k.includes('a'));
  assert.equal(a.length, 1);
  assert.equal(a[0].sp, '/ko/tools/market/');
  assert.equal(a[0].sr, 'search.naver.com');
  assert.equal(a[0].v, 2);
  assert.equal(a[0].nr, 1, 'id made today');
  b.tick(5000);
  b.load('/ko/items/');
  const g = b.sent.at(-1);
  assert.deepEqual(g.k, ['g']);
  assert.equal(g.v, 3);
  assert.equal(g.sp, '/ko/tools/market/');
});

test('a second page at another address counts as a real person without input', () => {
  const b = browser();
  b.load('/ko/');
  b.tick(3000);
  b.load('/ko/tools/market/', { referrer: 'https://gms-hub.com/ko/' });
  const last = b.sent.at(-1);
  assert.deepEqual(last.k, ['a']);
  assert.equal(last.v, 2);
  assert.equal(last.sp, '/ko/');
  assert.equal(last.sr, '');
});

test('a storage-wiping reload is still reported as a wipe, not counted', () => {
  const b = browser();
  b.load('/ko/tools/market/', { nav: 'reload' });
  assert.deepEqual(b.sent.map((x) => x.k), [['x']]);
});

test('after one wipe report, a person whose storage works is counted on the next page, not reported again', () => {
  const b = browser();
  b.load('/ko/tools/market/', { nav: 'reload' });
  b.load('/ko/items/', { referrer: 'https://gms-hub.com/ko/tools/market/' });
  assert.equal(b.sent.filter((x) => x.k.includes('x')).length, 1);
  assert.ok(b.sent.at(-1).k.includes('u'));
});

test('handleHit writes a/g rows with landing, source, session id and pages; old kinds keep their blobs', async () => {
  const points = [];
  const env = { VISITS: { writeDataPoint: (p) => points.push(p) } };
  const req = (body) => new Request('https://api.test/hit', { method: 'POST', body: JSON.stringify(body), headers: { 'User-Agent': 'Mozilla/5.0 (iPhone) Mobile' } });
  await handleHit(req({ k: ['s', 'u'], c: 'abcdefgh-1', n: 1, p: '/ko/', l: 'ko', r: 'search.naver.com', s: 'sess-1', sp: '/ko/', sr: 'search.naver.com', v: 1, nr: 1 }), env);
  await handleHit(req({ k: ['a'], c: 'abcdefgh-1', l: 'ko', nr: 1, s: 'sess-1', sp: '/ko/', sr: 'search.naver.com', v: 2 }), env);
  await handleHit(req({ k: ['g'], c: 'abcdefgh-1', l: 'ko', s: 'sess-1', sp: '/ko/', sr: '', v: 999 }), env);
  await handleHit(req({ k: ['a'], c: 'abcdefgh-1', l: 'ko', sp: '/ko/' }), env); // no session id: dropped
  assert.equal(points.length, 4);
  assert.deepEqual(points[0].blobs.slice(0, 8), ['s', 'abcdefgh-1', '??', 'mobile', '/ko/', 'ko', 'search.naver.com', '1']);
  assert.equal(points[0].blobs[8], 'sess-1');
  assert.deepEqual(points[1].blobs.slice(0, 8), ['u', 'abcdefgh-1', '??', 'mobile', '/ko/', 'ko', '', '1']);
  assert.deepEqual(points[2].blobs, ['a', 'abcdefgh-1', '??', 'mobile', '/ko/', 'ko', 'search.naver.com', '1', 'sess-1']);
  assert.deepEqual(points[2].doubles, [2]);
  assert.equal(points[3].blobs[0], 'g');
  assert.deepEqual(points[3].doubles, [50]);
});

test('landingReport: bounce and pages per session by landing page and source', () => {
  const r = landingReport([
    { sid: 'a', land: '/ko/tools/market/', ref: '', pages: 1 },
    { sid: 'b', land: '/en/tools/market/', ref: 'search.naver.com', pages: 3 },
    { sid: 'b', land: '/en/tools/market/', ref: 'search.naver.com', pages: 2 },
    { sid: 'c', land: '/ko/', ref: '', pages: 2 }
  ], [{ land: '/ko/tools/market/', n: 900 }, { land: '/ko/', n: 30 }]);
  assert.deepEqual(r.total, { sessions: 3, bounces: 1, pages: 6, all: 930 });
  const market = r.pages.find((x) => x.page === '/tools/market/');
  assert.equal(market.sessions, 2); assert.equal(market.bounces, 1); assert.equal(market.pages, 4); assert.equal(market.all, 900);
  assert.equal(r.sources.find((x) => x.source === 'Naver search').sessions, 1);
});
