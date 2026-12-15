import test from 'node:test';
import assert from 'node:assert/strict';
import { filterDeals, sortDeals, kindOf, jobLabel } from '../assets/plus-filter.js';

const tips = { items: {
  1452006: ['발터2000', 'Vaulter 2000', 'Equip', 'Bow', 40, 4],
  1082000: ['노가다 목장갑', 'Work Gloves', 'Equip', 'Gloves', 0, 0],
  1372005: ['위저드 완드', 'Wizard Wand', 'Equip', 'Wand', 35, 2],
  2040804: ['장갑 공격력 주문서: 상급', 'Gloves Attack Scroll', 'Use', 'Gloves', 0, 0],
} };
const meta = (id) => { const x = tips.items[id]; return { ko: x[0], en: x[1], lv: x[4], job: x[5] }; };
const D = (item, price, discount, saving, seller = 'Shop', seen = '2026-12-15 08:00:00') => ({ item, price, discount, saving, seller, seen, name: tips.items[item][0] });
const deals = [D(1452006, 20000, 43, 15000, 'Smil3'), D(1082000, 150000, 66, 294000, 'Gloveman'), D(1372005, 9500, 61, 15500), D(2040804, 900000, 25, 300000)];
const ids = (f) => filterDeals(deals, f, meta).map((d) => d.item);

test('kinds come from the item id', () => {
  assert.equal(kindOf(1452006), 'weapon'); assert.equal(kindOf(1082000), 'armor');
  assert.equal(kindOf(1122000), 'acc'); assert.equal(kindOf(2040804), 'scroll'); assert.equal(kindOf(4000012), 'other');
});
test('search matches Korean name, English name and seller', () => {
  assert.deepEqual(ids({ q: '목장갑' }), [1082000]);
  assert.deepEqual(ids({ q: 'vaulter' }), [1452006]);
  assert.deepEqual(ids({ q: 'smil' }), [1452006]);
});
test('job keeps gear for that job and gear for everyone; scrolls always pass', () => {
  assert.deepEqual(ids({ job: 'bowman' }), [1452006, 1082000, 2040804]);
  assert.deepEqual(ids({ job: 'magician' }), [1082000, 1372005, 2040804]);
});
test('level keeps only gear I can wear; max price and minimum discount cut', () => {
  assert.deepEqual(ids({ lv: '38' }), [1082000, 1372005, 2040804]);
  assert.deepEqual(ids({ max: '100,000' }), [1452006, 1372005]);
  assert.deepEqual(ids({ min: '50' }), [1082000, 1372005]);
  assert.deepEqual(ids({ kind: 'weapon', min: '50' }), [1372005]);
});
test('sorting: saving by default, discount, recent', () => {
  assert.deepEqual(sortDeals([...deals], '').map((d) => d.item), [2040804, 1082000, 1372005, 1452006]);
  assert.deepEqual(sortDeals([...deals], 'discount').map((d) => d.item), [1082000, 1372005, 1452006, 2040804]);
});
test('job labels', () => { assert.equal(jobLabel(0, true), '모든 직업'); assert.equal(jobLabel(4, true), '궁수'); assert.equal(jobLabel(9, false), 'Warrior·Thief'); });
