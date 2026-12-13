import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as reader from '../assets/shop-reader.js';
import * as state from '../assets/scan-state.js';
import * as place from '../assets/place.js';

// No browser permissions or live writes: exercise the actual scanner session with a tiny DOM and a fake transport.
class Element {
  value = ''; textContent = ''; innerHTML = ''; hidden = false; disabled = false; dataset = {}; listeners = {}; children = [];
  constructor() {
    const classes = new Set();
    this.classList = { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c), toggle: (c, on) => on ? classes.add(c) : classes.delete(c) };
  }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  querySelector(sel) { this.found ||= new Map(); if (!this.found.has(sel)) this.found.set(sel, new Element()); return this.found.get(sel); }
  querySelectorAll() { return []; }
  appendChild(e) { this.children.push(e); }
  prepend(e) { if (!this.children.includes(e)) this.children.unshift(e); }
  remove() {}
  setAttribute() {}
}
const flush = () => new Promise((r) => setImmediate(r));
async function session() {
  const els = new Map();
  const get = (id) => { if (!els.has(id)) els.set(id, new Element()); return els.get(id); };
  get('i18n').textContent = JSON.stringify({ lang: 'en', api: '/api', itemsUrl: '/items', glyphsUrl: '/glyphs', summary: '{items}', stopped: '{n}', uploadOk: '{n}', uploadNeed: 'pending', uploadFail: 'failed', roomOk: '{room}', channelOk: '{ch}', shopOk: '{n}', shopPartial: '{n}', diffHigh: '+{p}', diffLow: '-{p}', diffEven: '=', marketTip: 'm', noMarket: '-', bundle: '{n} {total}', each: 'ea', stockLeft: '{n} left' });
  const requests = [];
  const control = { accept: true, failFix: false, skipped: 0 };
  const sandbox = { ...place, ...reader, ...state, Intl, console, setInterval: () => 0, clearInterval() {}, queueMicrotask, Uint8Array, Date,
    location: { hostname: 'test.invalid' }, window: { devicePixelRatio: 1 }, navigator: { mediaDevices: { getDisplayMedia() {} } }, track() {}, toolReport() {}, saleAlert() { return { offer() {} }; },
    document: { getElementById: get, createElement: () => new Element(), body: new Element() },
    fetch: async (url, options) => {
      if (url === '/items') return { ok: true, json: async () => [[4000000, '', 'Test item']] };
      if (url === '/glyphs') return { ok: true, json: async () => ({ glyphs: {}, map: {} }) };
      if (url === '/assets/item-tips.json') return { ok: true, json: async () => ({ items: { 4000000: [0, 0, 0, 0, 0, 0, 0, 0, 0, 10], 4000001: [0, 0, 0, 0, 0, 0, 0, 0, 0, 4] } }) };
      if (url.startsWith('/api/prices')) return { ok: true, json: async () => ({ 4000000: { median: 90 } }) };
      const body = JSON.parse(options.body); requests.push({ url, body });
      return { ok: url.endsWith('/fix') ? !control.failFix : control.accept,
        json: async () => url.endsWith('/fix') ? { fixed: control.failFix ? 0 : 1 } : { stored: control.accept ? body.items.length : 0, skipped: control.skipped } };
    }
  };
  const code = fs.readFileSync(new URL('../assets/scan.js', import.meta.url), 'utf8').replace(/^import .*;\n/gm, '');
  vm.runInNewContext(code + '\nthis.api = { show, applyEdit, upload, listings, sent, stop, setLocation: (ch, fm) => { channel = ch; room = fm; } };', sandbox);
  await flush();
  sandbox.api.setLocation(20, 3);
  return { ...sandbox.api, requests, control, get };
}
const listing = (change = {}) => ({ item: { id: 4000000, en: 'Test item' }, name: 'Test item', price: 100, qty: 1, sold: false, owner: 'Seller', channel: 20, room: 3, sure: true, alternatives: null, ...change });

test('a stationary shop is sent only after two reads and stopping does not promote a single read', async () => {
  const s = await session();
  s.show([listing()]); await flush(); assert.equal(s.requests.length, 0);
  s.stop(); await flush(); assert.equal(s.requests.length, 0);
  s.setLocation(20, 3);
  s.show([listing()]); await flush(); assert.equal(s.requests.length, 1);
  assert.equal(s.sent.size, 1);
  s.show([listing()]); await flush(); assert.equal(s.requests.length, 1);
});

test('failed uploads stay pending and retry acknowledges only persisted rows', async () => {
  const s = await session(); s.control.accept = false;
  s.show([listing()]); s.show([listing()]); await flush();
  assert.equal(s.sent.size, 0);
  assert.equal(s.get('scan-retry-upload').hidden, false);
  s.control.accept = true;
  s.get('scan-retry-upload').listeners.click(); await flush();
  assert.equal(s.sent.size, 1);
});

test('failed edits retry as corrections and rescanning cannot resurrect the mistaken original', async () => {
  const s = await session(); s.show([listing()]); s.show([listing()]); await flush();
  const e = [...s.listings.values()][0];
  s.control.failFix = true;
  s.applyEdit(e.r, e.tr, { price: 120 }); await flush();
  assert.ok(e.r.pendingCorrection);
  s.show([listing()]); await flush();
  assert.equal(s.listings.size, 1);
  s.control.failFix = false;
  s.get('scan-retry-upload').listeners.click(); await flush();
  assert.equal(e.r.pendingCorrection, undefined);
  assert.equal(s.requests.filter((r) => r.url === '/api/listings').length, 1);
  assert.equal(s.requests.filter((r) => r.url.endsWith('/fix')).length, 2);
});

test('manual location changes never relabel previously captured listings', async () => {
  const s = await session(); s.show([listing({ room: null })]);
  s.get('scan-channel').value = '21'; s.get('scan-room').value = '4';
  s.get('scan-room').listeners.change();
  assert.equal([...s.listings.values()][0].r.room, null);
  s.show([listing({ channel: 21, room: 4 })]);
  assert.equal(s.listings.size, 2);
});

test('a shop read before its channel was known uploads once the channel is recognised', async () => {
  const s = await session();
  s.setLocation(0, 9);
  s.show([listing({ owner: 'hookstk', room: 9 })]); s.show([listing({ owner: 'hookstk', room: 9 })]); await flush();
  assert.equal(s.requests.filter((r) => r.url === '/api/listings').length, 0);
  s.setLocation(3, 9);
  s.show([listing({ owner: 'hookstk', room: 9 })]); s.show([listing({ owner: 'hookstk', room: 9 })]); await flush();
  const up = s.requests.filter((r) => r.url === '/api/listings');
  assert.equal(up.length, 1);
  assert.deepEqual((typeof up[0].body === "string" ? JSON.parse(up[0].body) : up[0].body).items.map((i) => [i.channel, i.room]), [[3, 9]]);
});

test('a refused correction does not hold back the other rows of the shop', async () => {
  const s = await session();
  s.show([listing(), listing({ item: { id: 4000001, en: 'Other' }, name: 'Other', price: 50 })]);
  s.show([listing(), listing({ item: { id: 4000001, en: 'Other' }, name: 'Other', price: 50 })]); await flush();
  const before = s.requests.filter((r) => r.url === '/api/listings').length;
  const e = [...s.listings.values()].find((x) => x.r.price === 100);
  s.control.failFix = true;
  s.applyEdit(e.r, e.tr, { price: 120 });
  s.show([listing({ item: { id: 4000002, en: 'New' }, name: 'New', price: 70 })]);
  s.show([listing({ item: { id: 4000002, en: 'New' }, name: 'New', price: 70 })]); await flush();
  s.get('scan-retry-upload').listeners.click(); await flush(); // the next retry, as the 2-second backoff would
  const after = s.requests.filter((r) => r.url === '/api/listings');
  assert.ok(after.length > before, 'the new row still uploads');
  const last = after.at(-1).body; const items = (typeof last === 'string' ? JSON.parse(last) : last).items;
  assert.ok(items.some((i) => i.item === 4000002));
  assert.ok(!items.some((i) => i.price === 120), 'the corrected row waits for its correction');
});


test('a received batch with an existing conflicting row does not retry the whole shop', async () => {
  const s = await session(); s.control.skipped = 1;
  const rows = [listing(), listing({ item: { id: 4000001, en: 'Other' }, name: 'Other', price: 50 })];
  s.show(rows); s.show(rows); await flush();
  assert.equal(s.sent.size, 2);
  assert.equal(s.requests.filter(r => r.url === '/api/listings').length, 1);
  await s.upload();
  assert.equal(s.requests.filter(r => r.url === '/api/listings').length, 1);
});

test('the sales sheet counts the pieces left on each icon, takes the 3% fee off and prices the same goods at an NPC', async () => {
  const s = await session();
  s.get('scan-fee').value = '3';
  const rows = [listing({ stock: 12 }), listing({ item: { id: 4000001, en: 'Other' }, name: 'Other', price: 50, sold: true }), listing({ item: { id: 4000002, en: 'Third' }, name: 'Third', price: 7 })];
  s.show(rows); s.show(rows); await flush(); await flush(); await flush();
  const html = s.get('scan-totals').querySelector('tbody').innerHTML;
  const cells = [...html.matchAll(/<td class="num">(?:<strong>)?([^<]*)/g)].map((m) => m[1]);
  // 3 lines, 14 pieces (12 read off the icon, the sold line and the unread line count one each); 100 x 12 + 50 + 7 = 1,257;
  // 50 already sold; 3% fee 37.71 -> 38; net 1,219; NPC 10 x 12 + 4 = 124; market 90 x 12 = 1,080 (two items unpriced, *).
  assert.deepEqual(cells, ['3', '14', '1,257', '50', '−38', '1,219', '—', '—', '124', '1,080']);
  assert.match(html, /14<small title="[^"]*">\?<\/small>/, 'the unread line is flagged');
  assert.match(html, /1,080<small>\*<\/small>/);
  assert.equal(s.get('scan-totals').hidden, false);
});

test('two stacks of the same goods at the same price on one screen count both stacks in the sales sheet', async () => {
  const s = await session();
  const rows = [listing({ stock: 100, price: 99 }), listing({ stock: 100, price: 99 })];
  s.show(rows.map((r) => ({ ...r }))); s.show(rows.map((r) => ({ ...r }))); await flush(); await flush();
  assert.equal(s.listings.size, 1);
  const html = s.get('scan-totals').querySelector('tbody').innerHTML;
  const cells = [...html.matchAll(/<td class="num">(?:<strong>)?([^<]*)/g)].map((m) => m[1]);
  assert.deepEqual(cells.slice(0, 3), ['1', '200', '19,800']);
});

test('the sales sheet shows the mesos in your shop window and what you hold once the rest sells', async () => {
  const s = await session();
  s.get('scan-fee').value = '3';
  const rows = () => [listing({ stock: 10, meso: 5000 }), listing({ item: { id: 4000001, en: 'Other' }, name: 'Other', price: 50, sold: true, meso: 5000 })];
  s.show(rows()); s.show(rows()); await flush(); await flush();
  const html = s.get('scan-totals').querySelector('tbody').innerHTML;
  const cells = [...html.matchAll(/<td class="num">(?:<strong>)?([^<]*)/g)].map((m) => m[1]);
  // 1,050 gross, 50 already sold (already in the 5,000); the unsold 1,000 less 3% adds 970.
  assert.deepEqual(cells.slice(0, 8), ['2', '11', '1,050', '50', '−32', '1,019', '5,000', '5,970']);
  const row = [...s.listings.values()].find((e) => e.r.stock === 10).tr.innerHTML;
  assert.match(row, /<td class="num qty">10<\/td>/, 'the pieces left have their own column');
});
