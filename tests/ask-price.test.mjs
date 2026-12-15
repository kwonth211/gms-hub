import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanParse, findItem, priceAnswer, answerText, parseQuestion, askPrice } from '../worker/src/ask-price.js';

const items = [{ id: 1082000, ko: '노가다 목장갑', en: 'Work Gloves', cat: 'Equip' }, { id: 1302000, ko: '검', en: 'Sword', cat: 'Equip' }, { id: 1092003, ko: '냄비 뚜껑', en: 'Pan Lid', cat: 'Equip' }];
const g = (stats, ups, slots, price, sold = 0, clean = false) => ({ price, sold, seen: '2026-12-15 01:00:00', opts: { stats, ups, slots, clean } });

test('the model output is cleaned: unknown stats, scroll % in stats and junk are dropped', () => {
  const p = cleanParse('```json\n{"item_ko":"노가다 목장갑","stats":{"PAD":5,"FOO":3,"DEX":"x"},"focus":["PAD","BAR"],"successes":4,"slots_left":99}\n```');
  assert.deepEqual(p.stats, { PAD: 5 });
  assert.deepEqual(p.focus, []); // PAD already has a number
  assert.equal(p.successes, 4); assert.equal(p.slots_left, null);
  assert.equal(cleanParse('no json here'), null);
});

test('item names: exact first, partial only when most of the name matches', () => {
  assert.equal(findItem(items, { item_ko: '노가다목장갑' }).id, 1082000);
  assert.equal(findItem(items, { item_ko: null, item_en: 'work gloves' }).id, 1082000);
  assert.equal(findItem(items, { item_ko: '메이플 바스타드', item_en: 'Maple Sword' }), null);
});

test('prices come from listings: same options first, value groups, joke asks left out', () => {
  const rows = [g({ PDD: 6 }, 0, 5, 1200000, 1, true), g({ PDD: 6 }, 0, 5, 1300000, 0, true),
    g({ PAD: 5 }, 4, 0, 2500000), g({ PAD: 5 }, 3, 0, 2600000, 1), g({ PAD: 5 }, 4, 0, 99000000), g({ PAD: 5 }, 2, 0, 2550000), g({ PAD: 8 }, 4, 0, 15000000)];
  const a = priceAnswer(rows, { stats: { PAD: 5 }, focus: [], successes: null, slots_left: null, clean: null });
  assert.equal(a.exact, true);
  assert.equal(a.sold.mid, 2600000);
  assert.equal(a.ask.max, 2550000); // 99m is a joke
  const b = priceAnswer(rows, { stats: {}, focus: ['PAD'], successes: 4, slots_left: null, clean: null });
  assert.deepEqual(b.groups.map((x) => x.v), [5, 8]);
  const text = answerText(items[0], { stats: {}, focus: ['PAD'], successes: 4, slots_left: null, clean: null }, b, true, 'https://gms-hub.com/ko/market/?item=1082000');
  assert.match(text, /노가다 목장갑/); assert.match(text, /공5 250만/); assert.match(text, /공8 1,500만/);
});

test('the second model is tried when the first one is out of free calls; no key or no item is said plainly', async () => {
  const seen = [];
  const fetcher = async (model) => { seen.push(model); return model.includes('3.5') ? new Response('{}', { status: 429 })
    : Response.json({ candidates: [{ content: { parts: [{ text: '{"item_ko":"메이플 바스타드","stats":{},"focus":[]}' }] } }] }); };
  const p = await parseQuestion({ GEMINI_KEY: 'k' }, '정옵메바 초벌 얼마 ' + Math.random(), fetcher);
  assert.equal(seen.length, 2); assert.equal(p.item_ko, '메이플 바스타드');
  assert.equal((await askPrice({}, '노목 공5', 'ko', async () => items)).error, 'off');
  const r = await askPrice({ GEMINI_KEY: 'k' }, '정옵메바 초벌 얼마 2', 'ko', async () => items, fetcher);
  assert.equal(r.error, 'item'); assert.match(r.text, /못 찾았어요/);
});
