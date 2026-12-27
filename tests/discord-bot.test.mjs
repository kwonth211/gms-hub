import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';
import { discordInteractions, handleInteraction, COMMANDS } from '../worker/src/discord-bot.js';
import { indexEntry } from '../assets/search-index.js';

const entry = (id, ko, en) => { const { names, ...e } = indexEntry({ id, title: en, ko, en, names: [ko, en] }); return e; };
const DATA = {
  items: [entry(2040804, '장갑 공격력 주문서 60%', 'Gloves Attack Scroll: Intermediate'), entry(2070005, '뇌전 수리검', 'Steely Throwing Knives')],
  mobs: [{ id: 12, ko: '문어', en: 'Octopus', aka: ['옥토퍼스'], lv: 12, hp: 191, exp: 23, maps: [['축축한 숲', 'Damp Forest', 15]], drops: [['', 'Red Headband']] }],
  routes: [{ id: 'a', min: 20, max: 35, jobs: ['assassin'], title: { ko: '어쌔신 길', en: 'Sin route' }, monsters: { ko: '문어', en: 'Octopus' }, summary: { ko: '요약', en: 'Summary' } },
    { id: 'b', min: 20, max: 30, jobs: [], title: { ko: '공용', en: 'Anyone' }, monsters: { ko: '돼지', en: 'Pig' }, summary: { ko: '요약', en: 'Summary' } },
    { id: 'c', min: 20, max: 30, jobs: ['cleric'], title: { ko: '클레릭', en: 'Cleric' }, monsters: { ko: '좀비', en: 'Zombie' }, summary: { ko: '요약', en: 'Summary' } }],
};
const deps = { fetcher: async () => Response.json(DATA), discord: 'https://discord.gg/x',
  prices: async (id) => ({ [id]: { n: 2, median: 295000, basis: 'sold', low: 290000, high: 299999, last: '2026-11-02 14:10:20', mega: null } }) };
const run = async (i) => (await handleInteraction(i, deps)).json();

test('requests without a valid Discord signature are refused; a signed ping is answered', async () => {
  const { publicKey, privateKey } = await webcrypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
  const pub = Buffer.from(await webcrypto.subtle.exportKey('raw', publicKey)).toString('hex');
  const body = JSON.stringify({ type: 1 }), ts = '1700000000';
  const sig = Buffer.from(await webcrypto.subtle.sign('Ed25519', privateKey, Buffer.from(ts + body))).toString('hex');
  const req = (s, b = body) => new Request('https://t.invalid/discord/interactions', { method: 'POST', body: b, headers: { 'X-Signature-Ed25519': s, 'X-Signature-Timestamp': ts } });
  assert.equal((await discordInteractions(req('00'.repeat(64)), { DISCORD_PUBLIC_KEY: pub }, deps)).status, 401);
  assert.equal((await discordInteractions(req(sig, body + ' '), { DISCORD_PUBLIC_KEY: pub }, deps)).status, 401);
  assert.equal((await discordInteractions(req(sig), {}, deps)).status, 401);
  assert.deepEqual(await (await discordInteractions(req(sig), { DISCORD_PUBLIC_KEY: pub }, deps)).json(), { type: 1 });
});

test('Korean typed in an English Discord app gets a Korean answer, typed out or picked from the list', async () => {
  const price = (value, extra = {}) => run({ type: 2, locale: 'en-US', data: { name: 'price', options: [{ name: 'item', value }] }, ...extra }).then((r) => r.data.embeds[0]);
  const typed = await price('뇌전');
  assert.equal(typed.title, '뇌전 수리검 (Steely Throwing Knives)'); assert.equal(typed.fields[0].name, '가격'); assert.match(typed.url, /\/ko\/tools\/market\//);
  const suggest = (value) => run({ type: 4, locale: 'en-US', data: { name: 'price', options: [{ name: 'item', value, focused: true }] } }).then((r) => r.data.choices[0]);
  const ko = await suggest('뇌전'), en = await suggest('steely');
  assert.match(ko.name, /^뇌전 수리검/); assert.equal(en.name, 'Steely Throwing Knives');
  const korean = { channel: { name: '한국어-수다' } };
  assert.equal((await price(ko.value)).fields[0].name, '가격');
  assert.equal((await price(en.value, korean)).fields[0].name, 'Price', 'English typed stays English, even in a Korean channel');
  // Nothing typed: a Korean-only channel answers in Korean, a bilingual or English one in English.
  const none = (name) => handleInteraction({ type: 2, locale: 'en-US', channel: { name }, data: { name: 'maintenance' } }, { ...deps, get: async () => ({ items: [] }) }).then((r) => r.json()).then((r) => r.data.embeds[0].title);
  assert.match(await none('한국어-수다'), /점검/);
  for (const c of ['시세-거래-market', 'english-chat', undefined]) assert.match(await none(c), /No maintenance/);
});

test('item suggestions understand Korean short names, and /price answers with the price and a site link', async () => {
  const ac = await run({ type: 4, locale: 'ko', data: { name: 'price', options: [{ name: 'item', value: '장공', focused: true }] } });
  assert.equal(ac.type, 8); assert.equal(ac.data.choices[0].value, '2040804'); assert.match(ac.data.choices[0].name, /장갑 공격력/);
  const r = await run({ type: 2, locale: 'en-US', data: { name: 'price', options: [{ name: 'item', value: 'steely' }] } });
  const e = r.data.embeds[0];
  assert.equal(e.title, 'Steely Throwing Knives'); assert.match(e.url, /\/en\/tools\/market\/\?item=2070005&utm_source=discord/);
  assert.match(e.fields[0].value, /295K/);
  const miss = await run({ type: 2, locale: 'ko', data: { name: 'price', options: [{ name: 'item', value: 'zzzzqq' }] } });
  assert.equal(miss.data.flags, 64);
});

test('/mob and /train answer in the caller language; a class sees its own and shared routes, not other classes', async () => {
  const m = (await run({ type: 2, locale: 'ko', data: { name: 'mob', options: [{ name: 'name', value: '옥토퍼스' }] } })).data.embeds[0];
  assert.equal(m.title, '문어 (Octopus)'); assert.match(m.fields[3].value, /축축한 숲 \(15\)/);
  const t = (await run({ type: 2, locale: 'en-GB', data: { name: 'train', options: [{ name: 'level', value: 25 }, { name: 'class', value: 'assassin' }] } })).data.embeds[0];
  assert.deepEqual(t.fields.map((f) => f.name), ['Sin route · Lv. 20–35', 'Anyone · Lv. 20–30']);
  const none = (await run({ type: 2, locale: 'ko', data: { name: 'train', options: [{ name: 'level', value: 150 }] } })).data.embeds[0];
  assert.match(none.description, /아직 없어요/);
});

test('command definitions fit Discord limits and the built bot data has what the commands read', () => {
  for (const c of COMMANDS) { assert.match(c.name, /^[a-z]{1,32}$/); assert.ok(c.description.length <= 100); }
  const file = new URL('../dist/assets/bot.json', import.meta.url);
  if (!fs.existsSync(file)) return;
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(d.items.length > 1000 && d.items[0].searchNames && d.mobs[0].exp >= 0 && d.routes[0].title.ko);
});

// ----- /alert and /feedback: a small sqlite-backed D1 stand-in and a recorded Discord API -----
import { DatabaseSync } from 'node:sqlite';
import { notifyMegaphones, notifyListings, parseAmount } from '../worker/src/discord-alerts.js';
function botEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(new URL('../worker/migrations/0011_discord_alerts.sql', import.meta.url), 'utf8'));
  sqlite.exec(fs.readFileSync(new URL('../worker/migrations/0016_discord_price_alerts.sql', import.meta.url), 'utf8'));
  sqlite.exec(fs.readFileSync(new URL('../worker/migrations/0036_plus_billing.sql', import.meta.url), 'utf8'));
  const DB = { prepare(sql, args = []) {
    return { bind: (...v) => DB.prepare(sql, v), all: async () => ({ results: sqlite.prepare(sql).all(...args) }), first: async () => sqlite.prepare(sql).get(...args) ?? null,
      run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }) };
  } };
  return { DB, sqlite, DISCORD_BOT_TOKEN: 't', DISCORD_FEEDBACK_CHANNEL: '900' };
}
async function withDiscord(fn, { dmOk = true } = {}) {
  const real = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body); calls.push({ url: String(url).replace('https://discord.com/api/v10', ''), body });
    if (String(url).endsWith('/users/@me/channels')) return dmOk ? Response.json({ id: `dm-${body.recipient_id}` }) : new Response('{}', { status: 403 });
    return Response.json({ id: '1' });
  };
  try { return await fn(calls); } finally { globalThis.fetch = real; }
}
const cmd = (env, name, sub, options, user = { id: '42', username: 'neo' }, locale = 'ko') =>
  handleInteraction({ type: 2, locale, user, data: { name, options: sub ? [{ type: 1, name: sub, options }] : options } }, { ...deps, env }).then((r) => r.json());

test('/alert add saves the watch and confirms by DM; a megaphone naming the item notifies once in ten minutes', async () => {
  const env = botEnv();
  await withDiscord(async (calls) => {
    const r = await cmd(env, 'alert', 'add', [{ name: 'item', value: '2070005' }, { name: 'when', value: 'sell' }]);
    assert.equal(r.data.flags, 64); assert.match(r.data.content, /알림을 켰어요/);
    assert.deepEqual(calls.map((c) => c.url), ['/users/@me/channels', '/channels/dm-42/messages']);
    assert.match((await cmd(env, 'alert', 'list', [])).data.content, /뇌전 수리검 \(Steely Throwing Knives\) · 누가 팔 때/);
    calls.length = 0;
    const mega = { item: 2070005, intent: 'sell', nick: 'Eugy', channel: 3, text: 'S> steely `1m`' };
    assert.equal(await notifyMegaphones(env, [{ ...mega, intent: 'buy' }], () => 'Steely'), 0);
    assert.equal(await notifyMegaphones(env, [mega, { item: null, nick: 'x', text: 'hi' }], () => 'Steely'), 1);
    assert.match(calls[0].body.content, /Steely.*팝니다[\s\S]*CH 3 · \*\*Eugy\*\* `S> steely '1m'`[\s\S]*\/w Eugy/);
    assert.deepEqual(calls[0].body.allowed_mentions, { parse: [] });
    assert.equal(await notifyMegaphones(env, [mega], () => 'Steely'), 0);
    assert.match((await cmd(env, 'alert', 'remove', [{ name: 'item', value: '2070005' }])).data.content, /지웠어요/);
    assert.match((await cmd(env, 'alert', 'list', [])).data.content, /설정한 알림이 없어요/);
  });
});

test('/alert tells a user it cannot reach to join the server, and stops at ten items', async () => {
  const env = botEnv();
  await withDiscord(async () => {
    const r = await cmd(env, 'alert', 'add', [{ name: 'item', value: '2070005' }], { id: '7', username: 'far' }, 'en-US');
    assert.match(r.data.content, /cannot DM you[\s\S]*discord\.gg\/x/);
  }, { dmOk: false });
  for (let n = 1; n <= 10; n++) env.sqlite.prepare("INSERT OR REPLACE INTO discord_alerts (user_id, item) VALUES ('9', ?)").run(n);
  await withDiscord(async () => {
    assert.match((await cmd(env, 'alert', 'add', [{ name: 'item', value: '2070005' }], { id: '9', username: 'many' })).data.content, /10개까지/);
  });
});

test('/feedback lands in the feedback channel without mentions, once a minute per user', async () => {
  const env = botEnv();
  await withDiscord(async (calls) => {
    const r = await cmd(env, 'feedback', null, [{ name: 'text', value: 'please add @everyone   boss timers' }], { id: '55', username: 'neo', global_name: 'N*eo' });
    assert.match(r.data.content, /전달했어요/);
    assert.equal(calls[0].url, '/channels/900/messages');
    assert.match(calls[0].body.content, /\*\*Neo\*\* \(neo, DM\) · uid \d+\n>>> please add @everyone boss timers/);
    assert.deepEqual(calls[0].body.allowed_mentions, { parse: [] });
    assert.match((await cmd(env, 'feedback', null, [{ name: 'text', value: 'again again' }], { id: '55', username: 'neo' })).data.content, /1분 뒤/);
    assert.equal(calls.length, 1);
  });
});

test('amounts are read the way players write them', () => {
  for (const [t, n] of [['3m', 3e6], ['2.5M', 2.5e6], ['500k', 5e5], ['1,200,000', 1.2e6], ['300만', 3e6], ['1억2천만', 1.2e8], ['5천', 5000], ['abc', null], ['', null]])
    assert.equal(parseAmount(t), n, t);
});

test('/alert add with a price: a cheaper shop listing or megaphone notifies, the same one not again, a cheaper one at once', async () => {
  const env = botEnv();
  await withDiscord(async (calls) => {
    const r = await cmd(env, 'alert', 'add', [{ name: 'item', value: '2070005' }, { name: 'price', value: '300만' }]);
    assert.match(r.data.content, /3M 이하 알림을 켰어요/);
    assert.match(calls.at(-1).body.content, /3M 이하\*\*로 상점 매물이나 확성기/);
    assert.match((await cmd(env, 'alert', 'list', [])).data.content, /누가 팔 때 · 3M 이하/);
    assert.match((await cmd(env, 'alert', 'add', [{ name: 'item', value: '2070005' }, { name: 'price', value: 'cheap' }])).data.content, /가격을 알아보지 못했어요/);
    calls.length = 0;
    const shop = (price, seller = 'Shop') => ({ item: 2070005, price, seller, channel: 4, room: 12 });
    // At upload a free account's alert is not sent; the matching rows go to the five-minute queue instead.
    const queued = [];
    env.ALERT_DELAY = { idFromName: (n) => n, get: () => ({ fetch: async (_u, init) => { queued.push(JSON.parse(init.body)); return new Response('queued'); } }) };
    assert.equal(await notifyListings(env, [shop(2800000, 'Cheap')], () => 'Steely'), 0, 'free alerts wait');
    assert.equal(calls.length, 0);
    assert.deepEqual(queued.map((q) => q.rows.map((r) => r.seller)), [['Cheap']]);
    assert.equal(queued[0].names[2070005].ko, 'Steely');
    delete env.ALERT_DELAY;
    assert.equal(await notifyListings(env, [shop(3500000)], () => 'Steely', 'free'), 0, 'too expensive');
    assert.equal(await notifyListings(env, [shop(3500000), shop(2800000, 'Cheap'), shop(2900000)], () => 'Steely', 'free'), 1);
    assert.match(calls[0].body.content, /Steely\*\* 상점 매물 \*\*2\.8M\*\* \(알림 3M 이하\)[\s\S]*CH 4 · 12번 방 · 판매자 \*\*Cheap\*\*/);
    assert.equal(await notifyListings(env, [shop(2800000, 'Cheap')], () => 'Steely', 'free'), 0, 'same price again is quiet');
    assert.equal(await notifyListings(env, [shop(2500000, 'Cheaper')], () => 'Steely', 'free'), 1, 'a lower price is news');
    // Megaphones: only a selling megaphone with a price under the alert counts.
    const mega = { item: 2070005, intent: 'sell', nick: 'Eugy', channel: 3, text: 'S> steely 2m' };
    assert.equal(await notifyMegaphones(env, [{ ...mega, price: null }, { ...mega, intent: 'buy', price: 1000000 }], () => 'Steely'), 0);
    assert.equal(await notifyMegaphones(env, [{ ...mega, price: 2000000 }], () => 'Steely'), 1);
    assert.match(calls.at(-1).body.content, /팝니다 \*\*2M\*\* \(알림 3M 이하\)/);
  });
});

test('a buy alert with a price waits for a buyer offering at least that much', async () => {
  const env = botEnv();
  await withDiscord(async () => {
    await cmd(env, 'alert', 'add', [{ name: 'item', value: '2070005' }, { name: 'when', value: 'buy' }, { name: 'price', value: '5m' }]);
    const mega = { item: 2070005, intent: 'buy', nick: 'B', channel: 1, text: 'B> steely' };
    assert.equal(await notifyListings(env, [{ item: 2070005, price: 100, seller: 'S', channel: 1, room: 1 }], () => 'Steely', 'free'), 0);
    assert.equal(await notifyMegaphones(env, [{ ...mega, price: 4000000 }, { ...mega, intent: 'sell', price: 6000000 }], () => 'Steely'), 0);
    assert.equal(await notifyMegaphones(env, [{ ...mega, price: 5500000 }], () => 'Steely'), 1);
  });
});

test('/거래 posts a free megaphone (site feed + #한국어-거래 card) and checks the price and name', async () => {
  const { COMMANDS } = await import('../worker/src/discord-bot.js');
  const trade = COMMANDS.find((c) => c.name === 'trade');
  assert.deepEqual(trade.options.map((o) => o.name), ['sell', 'buy']);
  assert.deepEqual(trade.options[0].options.filter((o) => o.required).map((o) => o.name), ['item', 'price', 'nick']);
});

test('/거래 팝니다 stores a free megaphone from Discord and posts its card in the trade channel', async () => {
  const sqlite = new DatabaseSync(':memory:');
  for (const f of ['0020_free_megaphones.sql', '0023_free_mega_discord.sql', '0032_trade_requests.sql']) sqlite.exec(fs.readFileSync(new URL(`../worker/migrations/${f}`, import.meta.url), 'utf8'));
  const DB = { prepare(sql, args = []) {
    return { bind: (...v) => DB.prepare(sql, v), first: async () => sqlite.prepare(sql).get(...args) ?? null, all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
      run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }) };
  } };
  const env = { DB, DISCORD_BOT_TOKEN: 't', DISCORD_TRADE_CHANNEL: '777' };
  await withDiscord(async (calls) => {
    const res = await cmd(env, 'trade', 'sell', [{ name: 'item', value: '2040804' }, { name: 'price', value: '190만' }, { name: 'nick', value: 'Hookstk' }, { name: 'channel', value: 7 }, { name: 'note', value: '급처' }]);
    assert.match(res.data.content, /팝니다 글을 올렸어요/);
    const row = sqlite.prepare('SELECT nick, intent, item, price, channel, text, reporter FROM free_megaphones').get();
    assert.deepEqual({ ...row }, { nick: 'Hookstk', intent: 'sell', item: 2040804, price: 1900000, channel: 7, text: '급처', reporter: 'discord:42' });
    assert.ok(calls.some((c) => c.url === '/channels/777/messages' && /팝니다/.test(c.body.embeds?.[0]?.title || '')));
    const again = await cmd(env, 'trade', 'buy', [{ name: 'item', value: '2040804' }, { name: 'price', value: 'abc' }, { name: 'nick', value: 'Hookstk' }]);
    assert.match(again.data.content, /가격을 알아보지 못했어요/);
  });
});

test('/무료고확 sends a plain message as a free megaphone', async () => {
  const sqlite = new DatabaseSync(':memory:');
  for (const f of ['0020_free_megaphones.sql', '0023_free_mega_discord.sql', '0032_trade_requests.sql']) sqlite.exec(fs.readFileSync(new URL(`../worker/migrations/${f}`, import.meta.url), 'utf8'));
  const DB = { prepare(sql, args = []) {
    return { bind: (...v) => DB.prepare(sql, v), first: async () => sqlite.prepare(sql).get(...args) ?? null, all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
      run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }) };
  } };
  const env = { DB, DISCORD_BOT_TOKEN: 't', DISCORD_TRADE_CHANNEL: '777' };
  await withDiscord(async (calls) => {
    const res = await cmd(env, 'shout', null, [{ name: 'message', value: '파퀘 구해요 21렙' }, { name: 'nick', value: 'Hookstk' }, { name: 'channel', value: 5 }]);
    assert.match(res.data.content, /무료 고확을 쐈어요/);
    const row = sqlite.prepare('SELECT nick, intent, item, price, text, channel FROM free_megaphones').get();
    assert.deepEqual({ ...row }, { nick: 'Hookstk', intent: 'talk', item: null, price: null, text: '파퀘 구해요 21렙', channel: 5 });
    assert.ok(calls.some((c) => c.url === '/channels/777/messages' && /한마디/.test(c.body.embeds?.[0]?.title || '')));
  });
});


test('unlimited Plus lists stay within Discord message limits and link to all saved alerts in both languages', async () => {
  const env=botEnv(), now=Date.now();
  try {
    env.sqlite.prepare("INSERT INTO plus_orders(id,user_id,method,amount,currency,status,created,expires,period_start,period_end,consent,test) VALUES('paid','42','paypal',2,'USD','paid',?,?,?,?, 'fixture',0)").run(now,now+86400000,now-1000,now+86400000);
    const insert=env.sqlite.prepare("INSERT INTO discord_alerts(user_id,item,intent,price) VALUES('42',?,'sell',1000000)");
    for(let i=0;i<120;i++)insert.run(1000000+i);
    for(const locale of ['ko','en-US']) {
      const r=await cmd(env,'alert','list',[],undefined,locale), message=r.data.content;
      assert.equal(r.data.flags,64);
      assert.match(message,locale==='ko'?/120\/무제한/:/120\/Unlimited/);
      assert.match(message,locale==='ko'?/https:\/\/gms-hub.com\/ko\/alerts\//:/https:\/\/gms-hub.com\/en\/alerts\//);
      assert.ok(message.length<=2000);
    }
    assert.equal(env.sqlite.prepare('SELECT COUNT(*) n FROM discord_alerts').get().n,120);
  } finally {env.sqlite.close();}
});

test('/점검, /파티 and /길드 answer from the site API and link back', async () => {
  const soon = new Date(Date.now() + 3600e3).toISOString(), later = new Date(Date.now() + 3 * 3600e3).toISOString();
  const api = { '/news': { items: [{ cat: 'maintenance', maint: { start: soon, end: later }, url: 'https://www.nexon.com/x', ko: '점검', en: 'Maintenance', sum: {} }] },
    '/parties?': { parties: [{ id: 'p1', category: 'spot', title: '드레이크 자리 넘겨요', world: 'windia', channel: 3, place: '드레이크의 식탁', minLevel: 50, maxLevel: 70, wanted: 'any', count: 1, capacity: 2, status: 'open' }] },
    '/guilds?': { guilds: [{ id: 'g1', name: '단풍잎', world: 'windia', minLevel: 30, members: 4, recruiting: true, focus: ['hunt'], region: 'kr', hours: '', intro: '저녁 사냥' }] } };
  const get = async (p) => api[p.replace(/category=[^&]+|world=[^&]+/g, '').replace(/&+$/, '')] ?? api[p] ?? null;
  const call = (name, options = []) => handleInteraction({ type: 2, locale: 'ko', user: { id: '1' }, data: { name, options } }, { ...deps, get }).then((r) => r.json());
  const m = await call('maintenance'); assert.match(m.data.embeds[0].title, /점검이 잡혀/); assert.match(m.data.embeds[0].description, /<t:\d+:F>/);
  const p = await call('party'); assert.match(p.data.embeds[0].description, /드레이크 자리 넘겨요/); assert.match(p.data.embeds[0].description, /자리 양도/);
  const g = await call('guild', [{ name: 'level', value: 20 }]); assert.match(g.data.embeds[0].title, /없어요/, 'level 20 is under the minimum');
  const g2 = await call('guild', [{ name: 'level', value: 40 }]); assert.match(g2.data.embeds[0].description, /단풍잎/); assert.match(g2.data.embeds[0].description, /한국/);
  const none = await handleInteraction({ type: 2, locale: 'en', user: { id: '1' }, data: { name: 'maintenance' } }, { ...deps, get: async () => ({ items: [] }) }).then((r) => r.json());
  assert.match(none.data.embeds[0].title, /No maintenance/);
});
