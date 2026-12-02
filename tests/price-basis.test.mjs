import test from 'node:test';
import assert from 'node:assert/strict';
import { priceRows, scrollState, inPriceBasis, failedOnly } from '../assets/price-basis.js';
import { summarizeItem, dayRow, simpleOptionWhere } from '../worker/src/market-browser.js';
import { groupKey, optionGroups } from '../assets/trade-math.js';

const EAR = 1032007, now = '2026-12-02 00:00:00', before = '2026-12-01 00:00:00';
const clean = (price, mdd = 27) => ({ item: EAR, price, sold: 0, seen: now, seller: `s${price}`, channel: 1, room: 1, opts: JSON.stringify({ stats: { MDD: mdd }, slots: 5, used: 0, ups: 0 }) });
const plus5 = (price) => ({ item: EAR, price, sold: 0, seen: now, seller: `p${price}`, channel: 1, room: 1, opts: JSON.stringify({ stats: { MDD: 27, LUK: 10 }, slots: 0, used: 5, ups: 5 }) });
const failed = (price) => ({ item: EAR, price, sold: 0, seen: now, seller: `f${price}`, channel: 1, room: 1, opts: { stats: { MDD: 27 }, slots: 0, used: 5, ups: 0 } });
const unread = (price) => ({ item: EAR, price, sold: 0, seen: now, seller: `u${price}`, channel: 1, room: 1, opts: null });

test('scroll state reads clean, scrolled and unknown pieces', () => {
  assert.equal(scrollState({ used: 0 }), 'clean');
  assert.equal(scrollState({ clean: true }), 'clean');
  assert.equal(scrollState({ ups: 2, used: 3 }), 'scrolled');
  assert.equal(scrollState({ ups: 0, used: 2 }), 'scrolled');
  assert.equal(scrollState(null), 'unknown');
  assert.equal(scrollState('{"stats":{"PAD":5}}'), 'unknown');
  assert.equal(scrollState('not json'), 'unknown');
});

test('equipment is priced from clean copies; +5 and failed pieces never move it', () => {
  const rows = [clean(8000), clean(9000), clean(10000), plus5(2500000), plus5(3950000), failed(3000), unread(500000)];
  const s = summarizeItem(EAR, rows, before);
  assert.equal(s.open, 7, 'counts keep every listing');
  assert.equal(s.median, 9000);
  assert.equal(s.low, 8000);
  const d = dayRow(EAR, '2026-12-02', rows);
  assert.equal(d.n, 7);
  assert.equal(d.high, 10000);
  assert.equal(d.median, 9000);
});

test('thin equipment falls back to unread listings but never to scrolled ones', () => {
  const rows = [clean(9000), unread(11000), plus5(2500000), failed(3000)];
  assert.deepEqual(priceRows(EAR, rows).map((r) => r.price), [9000, 11000]);
  assert.deepEqual(priceRows(EAR, [plus5(1)]), []);
});

test('non-equipment and option-filtered views keep every row', () => {
  const scroll = { item: 2040801, price: 5, opts: null };
  assert.equal(priceRows(2040801, [scroll]).length, 1);
  const rows = [plus5(2500000), plus5(3950000)];
  assert.equal(summarizeItem(EAR, rows, before, false).median, 3225000);
  assert.equal(summarizeItem(EAR, rows, before).median, null);
});

test('only clean gear is rated against the item price; failed-only gear never fires an alert', () => {
  assert.equal(inPriceBasis(EAR, { used: 0 }), true);
  assert.equal(inPriceBasis(EAR, { used: 1, ups: 1 }), false);
  assert.equal(inPriceBasis(EAR, null), false);
  assert.equal(inPriceBasis(2000000, null), true);
  assert.equal(failedOnly(EAR, { used: 2, ups: 0 }), true);
  assert.equal(failedOnly(EAR, { used: 2, ups: 1 }), false);
  assert.equal(failedOnly(2040801, { used: 2 }), false);
});

test('simple option search: scroll state and stat minimums', () => {
  const w = simpleOptionWhere(new URLSearchParams('scroll=clean&gte=LUK:5&gte=MDD:27'));
  assert.equal(w.out.length, 3);
  assert.deepEqual(w.args, [5, 27]);
  assert.deepEqual(simpleOptionWhere(new URLSearchParams('scroll=3')).args, [3]);
  assert.deepEqual(simpleOptionWhere(new URLSearchParams('')).out, []);
  for (const bad of ['scroll=0', 'scroll=21', 'scroll=x', 'gte=FOO:1', 'gte=LUK', "gte=LUK:1'", 'gte=A:1&gte=B:1&gte=C:1&gte=D:1'])
    assert.throws(() => simpleOptionWhere(new URLSearchParams(bad)), bad);
});

test('sell groups split clean pieces by roll and keep failed pieces apart', () => {
  assert.equal(groupKey({ slots: 5, used: 0, ups: 0, stats: { MDD: 27 } }, '', true), 'c:5:MDD27');
  assert.equal(groupKey({ slots: 5, used: 0, ups: 0, stats: { MDD: 27 } }), 'c:5');
  assert.equal(groupKey({ slots: 3, used: 2, ups: 0, stats: { MDD: 27 } }), 'f:3');
  const g = optionGroups([{ opts: { slots: 5, used: 0, stats: { PAD: 53 } } }, { opts: { slots: 5, used: 0, stats: { PAD: 55 } } }, { opts: { slots: 3, used: 2, stats: { PAD: 53 } } }], '', true);
  assert.deepEqual(g.map((x) => x.key).sort(), ['c:5:PAD53', 'c:5:PAD55', 'f:3']);
  assert.equal(g.find((x) => x.key === 'f:3').failed, true);
});
