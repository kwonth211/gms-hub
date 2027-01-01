import test from 'node:test';
import assert from 'node:assert/strict';
import { sellPrice, sellText, cleanParse, findItem, priceAnswer, answerText, parseQuestion, askPrice, bareItem, withTurn, cleanPrev, setKbLoader, setListings, setMegas, megaAnswer, looseItem, spelledItem, cashKind } from '../worker/src/ask-price.js';
import { setDocsLoader } from '../worker/src/ask-rag.js';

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
  // 노목 노작 at 222,222 among 1.1m+ copies: bait or misread, left out (owner 2026-12-15).
  const c = priceAnswer([g({ PDD: 6 }, 0, 5, 222222, 0, true), ...[1111111, 1150000, 1300000, 1400000].map((v) => g({ PDD: 6 }, 0, 5, v, 0, true))], { stats: {}, focus: [], successes: null, slots_left: null, clean: true });
  assert.equal(c.ask.min, 1111111);
  // 노작 노목 (crit 1) at about 2,000; bonus crit 2 copies at 1m+ are named apart, never mixed in (owner 2026-12-15).
  const w = (crt, price, sold = 0) => g({ PDD: 6, CRT: crt }, 0, 5, price, sold, true);
  const d = priceAnswer([w(1, 1999, 1), w(1, 2222, 1), w(1, 1800), w(1, 2000), w(1, 2100), w(2, 1150000, 1), w(2, 1399999)], { stats: {}, focus: [], successes: null, slots_left: null, clean: true });
  assert.equal(d.sold.max, 2222);
  assert.equal(d.bonus.mid, 1150000);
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

test('which world the site covers is answered at once, and a drop-rate question hears that rates are not published', async () => {
  setDocsLoader(async () => []); // no site passages, and the model only reads the question: the rule-based answer stands
  const say = (o) => { let n = 0; return async () => (n++ ? new Response('{}', { status: 500 }) : Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ stats: {}, focus: [], keywords: [], ...o }) }] } }] })); };
  const ask = (q, lang, o) => askPrice({ GEMINI_KEY: 'k' }, q, lang, async () => items, say(o));
  for (const q of ['이 사이트에서 취급하는 물품은 다 윈디아 써버 꺼야?', '여기 시세 어느 서버 기준이야?']) assert.match((await ask(q, 'ko', { intent: 'page' })).text, /윈디아\*\* 월드 기준/);
  assert.match((await ask('which world are the prices on this site from?', 'en', { intent: 'page' })).text, /\*\*Windia\*\* world/);
  setKbLoader(async () => ({ quests: [], mobs: [{ id: 48, ko: '스톤골렘', en: 'Stone Golem', lv: 56, hp: 1, exp: 1, locs: [], drops: [[1, '스틸 슬레인', 'Steel Slain']] }] }));
  const rate = await ask('스틸슬레인 드랍확률', 'ko', { intent: 'monster', item_ko: '스틸 슬레인', item_en: 'Steel Slain' });
  assert.match(rate.text, /^🎲 드랍 확률은 게임에서 공개하지 않아요/); assert.match(rate.text, /스톤골렘/);
  const who = await ask('스틸슬레인 누가 떨궈', 'ko', { intent: 'monster', item_ko: '스틸 슬레인', item_en: 'Steel Slain' });
  assert.doesNotMatch(who.text, /공개하지 않아요/);
});

test('daily questions: 5 with a Discord login, 50 with Plus; unread questions are not counted', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { askForUser, askAllowance } = await import('../worker/src/ask-price.js');
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec("CREATE TABLE plus_orders (user_id TEXT, status TEXT, test INTEGER, period_start INTEGER, period_end INTEGER)");
  const DB = { prepare(sql, args = []) { return { bind(...a) { return DB.prepare(sql, a); }, async first() { return sqlite.prepare(sql).get(...args) || null; }, async all() { return { results: sqlite.prepare(sql).all(...args) }; }, async run() { return sqlite.prepare(sql).run(...args); } }; } };
  const env = { DB }; // no GEMINI_KEY: every ask is 'off' and never counted
  assert.equal((await askAllowance(env, 'u1')).limit, 5);
  const r = await askForUser(env, 'u1', '노목 공5', 'ko', async () => items);
  assert.equal(r.error, 'off'); assert.equal(r.allowance.used, 0);
  sqlite.exec("INSERT INTO ask_usage (user_id, day, n) VALUES ('u1', '" + new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10) + "', 5)");
  const q = await askForUser(env, 'u1', '노목 공5', 'ko', async () => items);
  assert.equal(q.error, 'quota'); assert.match(q.text, /Plus는 하루 50번/);
  sqlite.exec(`INSERT INTO plus_orders VALUES ('u1', 'paid', 0, ${Date.now() - 1000}, ${Date.now() + 86400000})`);
  const a = await askAllowance(env, 'u1');
  assert.deepEqual([a.plus, a.limit, a.left], [true, 50, 45]);
  const o = await askAllowance({ DB, ASK_UNLIMITED: '1, u9' }, 'u9');
  assert.deepEqual([o.unlimited, o.limit], [true, null]);
});

test('monsters, quests and training come from the site data with links', async () => {
  const { kbAnswer } = await import('../worker/src/ask-price.js');
  const kb = { mobs: [{ id: 700000, ko: '머쉬맘', en: 'Mushmom', aka: [], lv: 40, hp: 34440, exp: 340, boss: true, locs: [['다른 사람의 집', "Someone Else's House"]], drops: [[2040801, '장갑 Attack 주문서: 중급', 'Gloves Attack Scroll: Intermediate']] }],
    guides: [{ slug: 'glove-attack', title: { ko: '장공 퀘스트 공략', en: 'Glove Attack Quest' }, h1: null, lead: { ko: '사우나 가운…', en: 'Sauna Robe…' }, level: { ko: 'Lv 25–50', en: 'Lv 25–50' }, ids: [] }, { slug: 'arwen-glass-shoe', title: { ko: '아르웬의 유리구두 공략', en: 'Arwen and the Glass Shoe' }, h1: null, lead: { ko: '29레벨부터…', en: 'From Lv 29…' }, level: { ko: 'Lv 29', en: 'Lv 29' }, ids: [] }],
    quests: [], routes: [{ id: 'a', min: 30, max: 35, jobs: ['hunter'], party: 'solo', title: { ko: '방황의 늪', en: 'Swamp' }, summary: { ko: '헌터', en: 'h' }, mobs: ['리게이터'] }, { id: 'b', min: 27, max: 35, jobs: [], party: 'preferred', title: { ko: '유적 발굴지 I', en: 'Excavation I' }, summary: { ko: '파티', en: 'p' }, mobs: [] }] };
  const base = { stats: {}, focus: [], successes: null, slots_left: null, clean: null, item_ko: null, item_en: null };
  assert.match(kbAnswer(kb, { ...base, intent: 'monster', topic: '머쉬맘' }, true).text, /보스.*Lv 40[\s\S]*다른 사람의 집[\s\S]*monsters\/700000\//);
  assert.match(kbAnswer(kb, { ...base, intent: 'quest', topic: '아르웬 퀘스트' }, true).text, /quests\/arwen-glass-shoe\//);
  for (const topic of ['장공', '장공 퀘스트', '장공퀘']) assert.match(kbAnswer(kb, { ...base, intent: 'quest', topic }, true).text, /quests\/glove-attack\//);
  const tr = kbAnswer(kb, { ...base, intent: 'training', level: 33, job: 'ice' }, true).text;
  assert.match(tr, /유적 발굴지 I/); assert.doesNotMatch(tr, /방황의 늪/);
  assert.equal(kbAnswer(kb, { ...base, intent: 'monster', topic: '없는몹' }, true), null);
});

test('the same question again is free; gear picks what the class can wear', async () => {
  const { askKey, kbAnswer } = await import('../worker/src/ask-price.js');
  assert.equal(askKey('노목 공5 얼마?'), askKey('노목  공5 얼마'));
  assert.equal(askKey('Work Gloves?'), askKey('work gloves'));
  assert.notEqual(askKey('공6은?', { item_ko: '노가다 목장갑' }), askKey('공6은?', { item_ko: '냄비 뚜껑' }));
  const g = (id, ko, sub, lv, job, inc, price) => [id, ko, ko, sub, lv, job, inc, 5, price, ''];
  const kb = { gear: [g(1, '위저드 완드', 'Wand', 35, 2, { MAD: 62 }, 19000), g(2, '보닌', 'Claw', 30, 8, { PAD: 29 }, 9000), g(3, '높은 완드', 'Wand', 60, 2, { MAD: 97 }, 1), g(4, '법사 모자', 'Hat', 30, 2, {}, 500), g(5, '방패', 'Shield', 20, 0, {}, 1000)] };
  const base = { stats: {}, focus: [], keywords: [] };
  const t = kbAnswer(kb, { ...base, intent: 'gear', job: 'ice', level: 35 }, true).text;
  assert.match(t, /위저드 완드/); assert.doesNotMatch(t, /보닌|높은 완드|방패/); assert.match(t, /법사 모자/); assert.match(t, /equipment\/magician\//);
  assert.match(kbAnswer(kb, { ...base, intent: 'gear', job: null, level: 35 }, true).text, /직업을 같이/);
});

test('quests by Korean name, quest items, drop yes/no and page matches that cover the question (12/16 misses)', async () => {
  const { kbAnswer, cleanParse } = await import('../worker/src/ask-price.js');
  const q = (id, ko, en, extra = {}) => ({ id, ko, en, area: ['페리온', 'Perion'], lv: 17, npc: ['윈스턴', 'Winston'], end: null, bring: [], hunt: [], exp: 982, meso: 555, gets: [], guide: null, ...extra });
  const kb = { mobs: [{ id: 53, ko: '타우로스피어', en: 'Taurospear', aka: [], lv: 75, hp: 1, exp: 1, boss: false, locs: [], drops: [[4000001, '타우로스피어의 뿔', 'Taurospear Horn']] },
    { id: 700000, ko: '머쉬맘', en: 'Mushmom', aka: [], lv: 40, hp: 1, exp: 1, boss: true, locs: [['다른 사람의 집', 'House']], drops: [[2070005, '일비 표창', 'Ilbi Throwing-Stars']] }],
    guides: [], routes: [], quests: [q(10407, '식물 화석 연구', 'Research on Plant Fossils', { bring: [['식물 샘플', 'Plant Sample', 8]] }), q(10410, '화석 연구 진행 상황', 'Progress on Fossil Research'), q(10422, '나무 심기', 'Planting Trees', { bring: [['묘목', 'Sapling', 50]] })],
    pages: [['ko', '/report/', '글클메 주간 리포트: 이번 주 오른 템', '한 주 시세'], ['en', '/guides/shumi/', 'Shumi jump quests', 'skill points and jumps']] };
  const base = { stats: {}, focus: [], successes: null, slots_left: null, clean: null, item_ko: null, item_en: null, keywords: [] };
  const t = (p, ko = true) => kbAnswer(kb, { ...base, ...p }, ko)?.text || '';
  assert.match(t({ intent: 'quest', q: '나무 심기', topic: '나무 심기' }), /나무 심기\*\* \(Planting Trees\)[\s\S]*묘목 50개[\s\S]*quests\/#q10422/);
  assert.match(t({ intent: 'quest', q: '화석 연구 진행', topic: '화석 연구' }), /화석 연구 진행 상황/);
  assert.match(t({ intent: 'quest', q: '식물 샘플', topic: '식물 샘플' }), /모아 오는 퀘스트:\n- 식물 화석 연구/);
  assert.match(t({ intent: 'monster', topic: '타우로스피어', item_ko: '일비 표창' }), /^❌ 아니요[\s\S]*머쉬맘/);
  assert.match(t({ intent: 'monster', topic: '머쉬맘', item_ko: '일비 표창' }), /^✅ 네/);
  assert.match(t({ intent: 'page', keywords: ['주간리포트', 'weekly report'] }), /\/ko\/report\//);
  assert.equal(t({ intent: 'page', keywords: ['pet mp skill'] }, false), '');
  // "크리 1상옵" is a crit value, not one scroll success; a price ceiling and a gear kind are read.
  const p = cleanParse('{"intent":"price","stats":{"CRT":1},"clean":true,"max_price":1000000,"gear_type":"claw","level":40}');
  assert.deepEqual([p.stats, p.max_price, p.gear_type, p.level], [{ CRT: 1 }, 1000000, 'claw', 40]);
  assert.equal(cleanParse('{"gear_type":"rocket"}').gear_type, null);
});

test('a follow-up is read with the last questions and answers, and becomes one full question', async () => {
  const first = withTurn({ intent: 'training', level: 40, job: 'ice', stats: {}, focus: [], keywords: [] }, null, '40레벨 썬콜 사냥터', '**위험한 골짜기**가 좋아요. <https://gms-hub.com/ko/x/>');
  const prev = cleanPrev(JSON.parse(JSON.stringify(first)));
  assert.deepEqual(prev.ctx, [{ q: '40레벨 썬콜 사냥터', a: '위험한 골짜기가 좋아요. ' }]);
  let seen = '';
  const call = async (m, body) => { seen = body.contents[0].parts[0].text; return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"intent":"page","topic_ko":"위험한 골짜기","standalone":"위험한 골짜기 어떻게 가?"}' }] } }] })); };
  const p = await parseQuestion({}, '거기 어떻게 가?', call, prev);
  assert.match(seen, /Mushie: 위험한 골짜기가 좋아요/); assert.match(seen, /New message: 거기 어떻게 가\?/);
  assert.equal(p.standalone, '위험한 골짜기 어떻게 가?');
  let c = first; for (let i = 0; i < 6; i++) c = withTurn(c, c, 'q' + i, 'x'.repeat(2000));
  assert.equal(c.ctx.length, 3); assert.equal(c.ctx[2].a.length, 500); assert.equal(c.ctx[2].q, 'q5');
  assert.equal(cleanPrev('x'), null); assert.deepEqual(cleanPrev({ intent: 'price', ctx: [{ q: 1 }, null] }).ctx, []);
});
test('an exact item name is that item; a monster of the same name keeps the question', () => {
  const list = [{ id: 1, en: 'Rower', ko: '로우어' }, { id: 2, en: 'Earring Crit. Damage Scroll: Lesser', ko: 'a' }, { id: 3, en: 'Earring Crit. Damage Scroll: Intermediate', ko: 'b' }, { id: 4, en: 'Earring STR Scroll: Lesser', ko: 'c' }];
  assert.equal(bareItem(list, 'rower').id, 1); assert.equal(bareItem(list, 'earring crit damage').id, 3);
  assert.equal(bareItem(list, 'crit damage'), null); assert.equal(bareItem(list, 'Rower', { mobs: [{ en: 'Rower' }] }), null);
});
test('with a real match, only real matches are counted', () => {
  const a = priceAnswer([g({ PAD: 5 }, 2, 2, 8000000), g({ PAD: 5 }, 5, 0, 2222222), g({ PAD: 5 }, 5, 0, 2550000)], { stats: { PAD: 5 }, focus: [], successes: null, slots_left: 2, clean: null });
  assert.equal(a.near, 1); assert.equal(a.rows[0].price, 8000000);
});

test('a recommended selling price: sold copies first, one lowball shop never sets it, thin data gives none', () => {
  const now = Date.parse('2026-12-15T06:00:00Z');
  const s = (price, sold = 0) => g({ PAD: 5 }, 4, 0, price, sold);
  assert.deepEqual(sellPrice([s(2400000, 1), s(2500000, 1), s(2600000, 1), s(2450000)], now), { quick: 2450000, wait: 2500000, bySold: true, n: 3 });
  assert.equal(sellPrice([s(2400000, 1), s(2500000, 1), s(2600000, 1), s(900000)], now).quick, 2400000);
  assert.equal(sellPrice([s(1000), s(2000), s(3000)], now).bySold, false);
  assert.equal(sellPrice([s(1000), s(2000)], now), null);
  const a = { exact: true, groups: [], sell: { quick: 2000000, wait: 2500000, bySold: true, n: 5 } };
  assert.equal(sellText(a, true), '💡 추천 판매가: 빨리 팔려면 **200만**, 기다려도 되면 **250만** (팔린 5건 기준)');
  assert.match(sellText({ ...a, exact: false }, false), /closest options/);
  const rows = [2400000, 2500000, 2600000].map((v) => s(v, 1)), p = { stats: { PAD: 5 }, focus: [], successes: null, slots_left: null, clean: null };
  assert.match(answerText(items[0], p, priceAnswer(rows, p)), /추천 판매가/);
  assert.doesNotMatch(answerText(items[0], { ...p, max_price: 3000000 }, priceAnswer(rows, p)), /추천 판매가/);
});

test('a bare gear name: unscrolled copies never form a value group of their own', () => {
  const rows = [g({ PAD: 0, CRT: 2 }, 0, 5, 1150000, 1, true), g({ PAD: 0, CRT: 2 }, 0, 5, 1100000, 1, true), g({ PAD: 5 }, 5, 0, 2500000), g({ PAD: 5 }, 4, 0, 2600000), g({ PAD: 6 }, 5, 0, 3900000)];
  const a = priceAnswer(rows, { stats: {}, focus: [], successes: null, slots_left: null, clean: null });
  assert.deepEqual(a.groups.map((x) => x.v), [5, 6]);
  assert.match(sellText({ ...a, clean: { mid: 1220, sell: { quick: 1220, wait: 1220, bySold: true, n: 53 } } }, true), /노작: \*\*1,220\*\*/);
});

test('an item no shop lists is priced from megaphones, and a patch-new name is found there too (1/1 log: love letter)', async () => {
  const rows = [['sell', 250000, 'A'], ['sell', 250000, 'A'], ['sell', 230000, 'B'], ['sell', 270000, 'C'], ['sell', 9000000, 'Joke'], ['buy', 200000, 'D'], ['buy', 220000, 'E'], ['buy', 210000, 'F']]
    .map(([intent, price, nick]) => ({ intent, price, nick, channel: 4 }));
  const item = { id: 2430072, ko: '수수께끼의 러브레터', en: 'Mysterious Love Letter', cat: 'Use' };
  const t = megaAnswer(item, rows, true);
  assert.match(t, /팔아요: \*\*25만\*\* \(23만~27만, 3명\)/);
  assert.match(t, /사요: \*\*21만\*\*/);
  assert.match(t, /빨리 팔려면 \*\*21만\*\*, 기다려도 되면 \*\*25만\*\*/);
  assert.equal(megaAnswer(item, [], true), null);
  assert.equal(megaAnswer(item, [{ intent: 'buy', price: 1900000, nick: 'One' }], true), null);
  const reply = (p) => async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(p) }] } }] }));
  setKbLoader(async () => ({ mobs: [], quests: [], guides: [], maps: [], pages: [], routes: [], skills: [], gear: [], items: {} }));
  setDocsLoader(async () => [['ko', '/ko/hearth-and-hollow/', '12월 업데이트 · 수수께끼의 러브레터', '수수께끼의 러브레터 쓰면 인기도 +27. 상점에서 10만 메소에 사요. 셋째 문장.']]);
  setListings(async () => ({ rows: [] })); setMegas(async (env, it) => (/love letter/i.test(it.en) ? rows : []));
  const known = await askPrice({ GEMINI_KEY: 'k' }, '러브레터 시세알려줘 a', 'ko', async () => [item], reply({ intent: 'price', item_ko: '러브레터' }));
  assert.match(known.text, /25만[\s\S]*📌 쓰면 인기도 \+27\. 상점에서 10만 메소에 사요\.\n자세히: <https:\/\/gms-hub\.com\/ko\/hearth-and-hollow\/>/);
  const unknown = await askPrice({ GEMINI_KEY: 'k' }, '러브레터 시세알려줘 b', 'ko', async () => [], reply({ intent: 'price', item_ko: '러브레터', item_en: 'Mysterious Love Letter' }));
  assert.match(unknown.text, /Mysterious Love Letter[\s\S]*25만/);
  const none = await askPrice({ GEMINI_KEY: 'k' }, '없는물건 시세', 'ko', async () => [], reply({ intent: 'price', item_ko: '없는물건', item_en: 'Nothing Here' }));
  assert.equal(none.error, 'item');
});

test('other spellings, pieces of a name and bare cash gear words reach the item (12/30 to 1/1 log)', () => {
  const items = [{ id: 4020101, ko: '자수정', en: 'Amethyst' }, { id: 1032001, ko: '자수정 귀고리', en: 'Amethyst Earrings' }, { id: 2430072, ko: '수수께끼의 러브레터', en: 'Mysterious Love Letter' }];
  assert.equal(spelledItem(items, '아메티스트').id, 4020101);
  assert.equal(spelledItem(items, '자수정'), null);
  assert.equal(looseItem(items, 'love letters').id, 2430072);
  for (const w of ['안녕', 'hello', '고마워', 'thank you', '너 누구야']) assert.equal(looseItem(items, w), null, w);
  assert.equal(cashKind('캐시무기')[1], '1702');
  assert.equal(cashKind('캐시 무기 시세 알려줘')[1], '1702');
  assert.equal(cashKind('cash weapons')[1], '1702');
  assert.equal(cashKind('캐시 모자 추천해줘')[1], '1007');
  for (const w of ['캐시샵 점검 언제야', '무기 추천', '캐시 무기 효과 끄는 법']) assert.equal(cashKind(w), null, w);
});
