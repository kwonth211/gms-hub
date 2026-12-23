import test from 'node:test';
import assert from 'node:assert/strict';
import { typeGroups, pickedFirst, PER_TYPE } from '../assets/market-book.js';

const items = new Map([[1472014, { cat: 'Equip', sub: 'Claw' }], [1472015, { cat: 'Equip', sub: 'Claw' }], [1452006, { cat: 'Equip', sub: 'Bow' }], [1082000, { cat: 'Equip', sub: 'Glove' }], [2040804, { cat: 'Use', sub: 'Gloves' }]]);

test('items are ranked inside their own type, busiest type first', () => {
  const g = typeGroups([{ item: 1452006, records: 50 }, { item: 1472014, records: 10 }, { item: 1472015, records: 45 }, { item: 1082000, records: 9 }, { item: 2040804 }, { item: 999 }], items, false);
  assert.deepEqual(g.map((x) => x.key), ['weapon', 'equip', 'scroll']);
  assert.deepEqual(g[0].list.map((x) => [x.rank, x.row.item]), [[1, 1472015], [2, 1472014], [1, 1452006]]);
});
test('a type holds at most PER_TYPE items', () => {
  const many = new Map(Array.from({ length: 50 }, (_, i) => [1472000 + i, { cat: 'Equip', sub: 'Claw' }]));
  assert.equal(typeGroups([...many.keys()].map((item) => ({ item, records: item })), many, true)[0].list.length, PER_TYPE);
});
test('the picked category opens first; "all" and unknown keep the order', () => {
  const s = [{ name: 'top' }, { key: 'weapon' }, { key: 'scroll' }];
  assert.equal(pickedFirst(s, 'scroll')[0].key, 'scroll');
  assert.equal(pickedFirst(s, 'scroll').length, 3);
  assert.equal(pickedFirst(s, 'all'), s);
});
test('looks-only cash weapons come after real ones', () => {
  const m = new Map([[1702000, { cat: 'Equip', sub: 'Cash' }], [1452006, { cat: 'Equip', sub: 'Bow' }]]);
  assert.deepEqual(typeGroups([{ item: 1702000, records: 900 }, { item: 1452006, records: 1 }], m, false)[0].list.map((x) => x.row.item), [1452006, 1702000]);
});
