import test from 'node:test';
import assert from 'node:assert/strict';
import { shopCard } from '../worker/src/discord-shops.js';
import { kstDay } from '../worker/src/shop-views.js';

test('discord shop card lists open items with prices and links back', () => {
  const s = { seller: 'Iqoo', ch: 38, room: 5, at: '2026-12-13 11:00:44', title: 'cheap', face: { photo: 'https://x/y.png', level: 57 },
    items: [[2040805, 418000, 1, 1, null], [1452006, 170000, 1, 0, null], [2000002, 300, 50, 0, null]] };
  const c = shopCard(s, (id, lang) => (lang === 'ko' ? { 1452006: '발터2000' }[id] : null));
  const e = c.embeds[0];
  assert.match(e.title, /Iqoo의 상점/);
  assert.match(e.description, /CH 38 · 자유시장 5/);
  assert.match(e.description, /발터2000 — \*\*170,000\*\*/);
  assert.match(e.description, /#2000002 ×50 — \*\*300\*\* \(개당\)/);
  assert.doesNotMatch(e.description, /418,000/); // sold items are left out
  assert.equal(e.thumbnail.url, 'https://x/y.png');
  assert.match(c.components[0].components[0].url, /trade\/\?shop=Iqoo/);
});

test('kstDay rolls over at Korean midnight', () => {
  assert.equal(kstDay(Date.parse('2026-12-13T14:59:00Z')), '2026-12-13');
  assert.equal(kstDay(Date.parse('2026-12-13T15:00:00Z')), '2026-12-14');
});

import { saleMessage } from '../worker/src/sale-alerts.js';
test('sale DM names each sold item with price and place, and links to turn it off', () => {
  const m = saleMessage('Iqoo', [{ item: 1452006, price: 170000, qty: 1, channel: 38, room: 5 }, { item: 2000002, price: 300, qty: 50, channel: 38, room: 5 }],
    (id, lang) => (lang === 'ko' ? { 1452006: '발터2000' }[id] : null));
  assert.match(m, /팔렸어요/);
  assert.match(m, /\*\*발터2000\*\* — 170,000 메소 · CH 38 자유시장 5/);
  assert.match(m, /#2000002\*\* ×50 — 300 메소 \(개당\)/);
  assert.match(m, /tools\/scan\/.*#sale-alert/);
});
