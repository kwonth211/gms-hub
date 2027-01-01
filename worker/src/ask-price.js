// "이 옵션 얼마예요?" (owner 2026-12-15: "LLM 써서 옵션 얼마에요? 물어보면 답할 수 있게 디코·웹 연동"). A free Gemini key
// (GEMINI_KEY, project gmshub-ask on the free tier: 500 a day per model) only turns the question into a small JSON query;
// every price in the answer comes from our listings (30 days, read options). Unknown names are said plainly, never guessed.
//   POST /ask-price { q, lang } -> { ok, text, item, exact, near, sold, ask, groups, rows } | { error }
//   Discord: /머쉬 질문:<text> (discord-bot.js)
import { browseListings } from './market-browser.js';
import { entitlement } from './plus-access.js';
import { indexEntry, searchEntries, koreanScrollQuery, canonical } from '../../assets/search-index.js';
import { ragAnswer, passageNamed } from './ask-rag.js';

// Daily questions by plan (owner 2026-12-15: "무료는 0번 디스코드 5번 2900원 50번"). Counted per Discord account per KST day.
export const ASK_LOGIN = 5, ASK_PLUS = 50;
// Guests (owner 2026-12-15 "무료 사용자는 시크릿 탭으로 또 쓰는 거 아니야?" → ㅇㅋ): counted on the server by a hash of the IP
// (incognito and other browsers share it), 2 a day each, and 300 a day for all guests together so the free Gemini key
// (about 500 requests a day per model) keeps room for logged-in visitors and Discord.
export const ASK_GUEST = 2, ASK_GUEST_ALL = 300, GUEST_ALL = 'guest:all';
export const isGuest = (u) => String(u).startsWith('g:');
export async function guestId(req, salt) {
  const ip = req.headers.get('CF-Connecting-IP') || req.headers.get('X-Forwarded-For') || 'unknown';
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${ip}`)));
  return 'g:' + [...h.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
let usageReady = null;
const kstDay = (now = Date.now()) => new Date(now + 9 * 3600000).toISOString().slice(0, 10);
export async function askAllowance(env, user, now = Date.now()) {
  usageReady ||= env.DB.prepare('CREATE TABLE IF NOT EXISTS ask_usage (user_id TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, day))').run().catch((e) => { usageReady = null; throw e; });
  await usageReady;
  if (isGuest(user)) {
    const rows = (await env.DB.prepare('SELECT user_id, n FROM ask_usage WHERE day = ? AND user_id IN (?, ?)').bind(kstDay(now), user, GUEST_ALL).all()).results || [];
    const used = rows.find((r) => r.user_id === user)?.n || 0, all = rows.find((r) => r.user_id === GUEST_ALL)?.n || 0;
    const full = all >= ASK_GUEST_ALL;
    return { guest: true, full, limit: ASK_GUEST, used, left: full ? 0 : Math.max(0, ASK_GUEST - used) };
  }
  const [plan, row] = await Promise.all([entitlement(env, user, now), env.DB.prepare('SELECT n FROM ask_usage WHERE user_id = ? AND day = ?').bind(user, kstDay(now)).first()]);
  const used = row?.n || 0;
  if (String(env.ASK_UNLIMITED || '').split(',').map((s) => s.trim()).includes(String(user))) return { plus: true, unlimited: true, limit: null, used, left: 999 };
  const limit = plan.active ? ASK_PLUS : ASK_LOGIN;
  return { plus: plan.active, limit, used, left: Math.max(0, limit - used) };
}
export async function countAsk(env, user, now = Date.now()) {
  const add = (u) => env.DB.prepare('INSERT INTO ask_usage (user_id, day, n) VALUES (?, ?, 1) ON CONFLICT (user_id, day) DO UPDATE SET n = n + 1').bind(u, kstDay(now)).run();
  await Promise.all([add(user), ...(isGuest(user) ? [add(GUEST_ALL)] : [])]);
}
// The same question asked again the same day is free (owner 2026-12-15 "동일한 질문을 한 거는 크레딧 차감 안 되게"):
// spaces, ? ! . and case are ignored; a follow-up counts as the same only with the same earlier query.
export const askKey = (q, prev) => String(q || '').toLowerCase().replace(/[\s?!.,~]+/g, '') + (prev ? `|${prev.ctx?.length ? norm(prev.ctx[prev.ctx.length - 1].q) + '|' : ''}${JSON.stringify({ ...prev, ctx: undefined, standalone: undefined })}` : '');
let seenReady = null;
async function askedBefore(env, user, key, now = Date.now()) {
  seenReady ||= env.DB.prepare('CREATE TABLE IF NOT EXISTS ask_seen (user_id TEXT NOT NULL, day TEXT NOT NULL, qkey TEXT NOT NULL, PRIMARY KEY (user_id, day, qkey))').run().catch((e) => { seenReady = null; throw e; });
  await seenReady;
  return !!(await env.DB.prepare('SELECT 1 FROM ask_seen WHERE user_id = ? AND day = ? AND qkey = ?').bind(user, kstDay(now), key.slice(0, 500)).first());
}
const markAsked = (env, user, key, now = Date.now()) => env.DB.prepare('INSERT OR IGNORE INTO ask_seen (user_id, day, qkey) VALUES (?, ?, ?)').bind(user, kstDay(now), key.slice(0, 500)).run();
// Asks for one signed-in user: refuses past the day's count, counts only questions that got read.
// Every question with how it was read and answered (owner 2026-12-15 "AI 집계 제대로 되는지, 버그 있는지 나중에 확인"):
// one small row per question, read later with scripts/ask-report.mjs. Kept 30 days.
let logReady = null;
async function logAsk(env, user, q, lang, prev, r, again, ms) {
  logReady ||= env.DB.prepare('CREATE TABLE IF NOT EXISTS ask_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, user_id TEXT, lang TEXT, q TEXT, follow INTEGER, intent TEXT, result TEXT, answer TEXT, repeat INTEGER, ms INTEGER)').run()
    .then(() => env.DB.prepare('CREATE INDEX IF NOT EXISTS ask_log_at ON ask_log (at)').run()).catch((e) => { logReady = null; throw e; });
  await logReady;
  const p = r.parsed || {};
  await env.DB.prepare('INSERT INTO ask_log (at, user_id, lang, q, follow, intent, result, answer, repeat, ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(Date.now(), String(user), lang, String(q).slice(0, 200), prev ? 1 : 0, p.intent || null, r.ok ? 'ok' : r.error || 'none', String(r.text || '').slice(0, 1500), again ? 1 : 0, ms).run();
  if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM ask_log WHERE at < ?').bind(Date.now() - 30 * 864e5).run();
}
// The last turns of the chat, carried inside `parsed`: the page sends it back as `prev` with the next message, so "거기 어떻게
// 가?" or "윈디아 서버만" is read with what was asked and answered before (owner 2026-12-23 "이전맥락을 이해를 못해").
const TURNS = 3, cleanCtx = (v) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x.q === 'string' && typeof x.a === 'string').slice(-TURNS).map((x) => ({ q: x.q.slice(0, 200), a: x.a.slice(0, 500) }));
export function withTurn(parsed, prev, q, text) {
  return parsed ? { ...parsed, ctx: cleanCtx([...(prev?.ctx || []), { q: String(q), a: String(text || '').replace(/<https?:[^>]+>/g, '').replace(/\*\*/g, '') }]) } : parsed;
}
export function cleanPrev(v) {
  if (!v || typeof v !== 'object') return null;
  const { ctx, ...rest } = v, p = cleanParse(JSON.stringify(rest).slice(0, 4000));
  return p && { ...p, ctx: cleanCtx(ctx) };
}
export async function askForUser(env, user, q, lang, items, prev = null) {
  // Answer in the asking page's language (owner 2026-12-18 "질문하는 페이지 위주로 답변언어"): /ko/ pages answer in Korean,
  // /en/ pages in English, whatever script the question is typed in. Only a call without a page language reads the question.
  if (lang !== 'ko' && lang !== 'en') lang = /[가-힣]/.test(String(q || '')) || !/[a-z]{3}/i.test(String(q || '')) ? 'ko' : 'en';
  const ko = lang !== 'en';
  const key = askKey(q, prev);
  const [allow, again] = await Promise.all([askAllowance(env, user), askedBefore(env, user, key).catch(() => false)]);
  if (!allow.left && !again) await logAsk(env, user, q, lang, prev, { error: 'quota' }, false, 0).catch(() => {});
  if (!allow.left && !again && allow.guest) return { error: 'quota', allowance: allow, text: allow.full
    ? (ko ? '오늘 비로그인 무료 질문이 다 찼어요. 디스코드로 로그인하면 하루 5번 물어볼 수 있어요.' : 'Free questions without login are used up for today. Log in with Discord for 5 a day.')
    : (ko ? `로그인하지 않으면 하루 ${ASK_GUEST}번이에요. 디스코드로 로그인하면 하루 ${ASK_LOGIN}번 물어볼 수 있어요.` : `Without login you get ${ASK_GUEST} a day. Log in with Discord for ${ASK_LOGIN} a day.`) };
  if (!allow.left && !again) return { error: 'quota', allowance: allow, text: ko
    ? (allow.plus ? `오늘 질문 ${allow.limit}번을 다 썼어요. 내일 다시 물어봐 주세요.` : `오늘 무료 질문 ${allow.limit}번을 다 썼어요. Plus는 하루 ${ASK_PLUS}번까지 물어볼 수 있어요: <https://gms-hub.com/ko/plus/>`)
    : (allow.plus ? `You used all ${allow.limit} questions today. Ask again tomorrow.` : `You used your ${allow.limit} free questions today. Plus gets ${ASK_PLUS} a day: <https://gms-hub.com/en/plus/>`) };
  const t0 = Date.now();
  const r = await askPrice(env, q, lang, items, undefined, prev);
  // Awaited: a promise left running after the response is cut off by the worker, so the row was never written.
  await logAsk(env, user, q, lang, prev, r, again, Date.now() - t0).catch(() => {});
  if ((r.ok || r.error === 'item') && !again) { await Promise.all([countAsk(env, user), markAsked(env, user, key).catch(() => {})]); allow.used++; if (!allow.unlimited) allow.left--; }
  return { ...r, ...(r.parsed ? { parsed: withTurn(r.parsed, prev, q, r.text) } : {}), allowance: allow };
}

// gear_type (parsed) -> item sub-category names in items.json.
const GEAR_TYPES = { claw: ['Claw'], dagger: ['Dagger'], bow: ['Bow'], crossbow: ['Crossbow'], wand: ['Wand'], staff: ['Staff'], spear: ['Spear'], polearm: ['Pole Arm'],
  '1h-sword': ['One-Handed Sword'], '2h-sword': ['Two-Handed Sword'], '1h-axe': ['One-Handed Axe'], '2h-axe': ['Two-Handed Axe'], '1h-blunt': ['One-Handed Blunt Weapon'], '2h-blunt': ['Two-Handed Blunt'],
  shield: ['Shield'], hat: ['Hat'], top: ['Top'], bottom: ['Bottom'], overall: ['Overall'], shoes: ['Shoes'], glove: ['Glove'], cape: ['Cape'], earrings: ['Earrings'] };
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
const STATS = ['STR', 'DEX', 'INT', 'LUK', 'PAD', 'MAD', 'PDD', 'MDD', 'MHP', 'MMP', 'ACC', 'EVA', 'Speed', 'Jump'];
const KO_STAT = { CRT: '크리', STR: '힘', DEX: '덱', INT: '인트', LUK: '럭', PAD: '공', MAD: '마', PDD: '물방', MDD: '마방', MHP: 'HP', MMP: 'MP', ACC: '명중', EVA: '회피', Speed: '이속', Jump: '점프' };
export const PROMPT = `Output one JSON object only, nothing else. Parse this MapleStory Classic (GMS) Free Market price question.
Schema: {"intent":"price"|"gear"|"item"|"monster"|"quest"|"training"|"skill"|"page"|"other","keywords":[str],"topic":str|null,"topic_ko":str|null,"topic_en":str|null,"level":int|null,"job":str|null,"item_query":str|null,"item_ko":str|null,"item_en":str|null,"stats":{STAT:int},"focus":[STAT],"successes":int|null,"slots_left":int|null,"clean":bool|null,"max_price":int|null,"gear_type":str|null}
"stats" = stat values the asker states with a number (노목 공5 -> {"PAD":5}). "focus" = stats named without a number, or the stat their scrolls raise.
A stat followed by % (덱10%, 공60%, 이속 10%) names the SCROLL used, not a stat value: put that stat in focus, never in stats.
STAT keys: STR DEX INT LUK PAD MAD PDD MDD MHP MMP ACC EVA Speed Jump CRT (CRT = critical rate: 크리, 크리티컬, crit).
"N상옵" or "N 상옵" names a bonus stat value, never scroll successes ("크리 1상옵" -> stats {"CRT":1}).
"max_price" = a price ceiling in meso ("100만 이하" -> 1000000, "under 2m" -> 2000000, "5천 이하" -> 5000).
"gear_type" = the weapon or armor kind when the asker names a kind and a level instead of an item ("level 40 claw", "40제 아대", "35제 활"): one of claw dagger bow crossbow wand staff spear polearm 1h-sword 2h-sword 1h-axe 2h-axe 1h-blunt 2h-blunt shield hat top bottom overall shoes glove cape earrings; then "level" = that required level and item names stay null.
English: "+N", "N passes" or "scrolled N times" = N scroll successes, never a stat ("+3 work gloves" -> successes 3, no stats). "X with N passes of a 60% attack scroll" asks for X scrolled N times: the item is X (focus PAD, successes N), not the scroll. Korean slang: N작 or N상 = N scroll successes ("2상" -> successes 2, "냄뚜 2상" -> 냄비 뚜껑 with successes 2), 업횟 N = N slots left, 초벌/노작 = clean (no scroll used), 떡작 = heavily scrolled, 정옵 = average base stats,
공 = PAD, 마/마력 = MAD, 덱 = DEX, 힘 = STR, 럭 = LUK, 인 = INT, 이속 = Speed, 점프 = Jump, 명중 = ACC, 회피 = EVA.
"intent": price = what an item costs or where to buy it; monster = a monster's level, HP, EXP, where it lives or what it drops ("머쉬맘 어디 나와?", "주황버섯 드랍"); quest = how to do a quest ("아르웬 퀘스트 어떻게 해?", "장공 퀘스트"); training = where to hunt for a level or class ("35레벨 썬콜 사냥터"); skill = a class's skill tree, skill build or SP order ("클레릭 스킬트리", "썬콜 스킬 뭐 찍어"); gear = which equipment to wear or buy for a class or level ("썬콜 아이템 추천", "35 표도 장비 뭐 껴?", "클레릭 무기 추천"); item = facts about an item that are not its price: required level, stats, upgrade slots, NPC sell price, how to get it ("노목 몇 렙부터 껴?", "일비 어디서 구해?"); page = any other MapleStory Classic question a game info site can answer (job choice, scroll rates, boxes, crafting, maps, events, guides, calculators, news); other = small talk or unrelated to the game.
"keywords" = 1-4 short search words for the question in Korean AND English ("전직 어디서 해?" -> ["전직","job advancement"]).
For monster/quest: "topic" = the name as typed, "topic_ko"/"topic_en" = the full in-game names if you know them. For a drop question ("빨간 달팽이 껍질 누가 떨궈?") use intent monster with item_ko set.
"level" = a character level mentioned; "job" = one of warrior fighter page spearman mage fire ice cleric archer hunter crossbow thief assassin bandit pirate. Korean class slang: 전사=warrior, 파이터/검사=fighter, 페이지=page, 창/창맨/스피어맨=spearman, 법사/마법사=mage, 불독=fire, 썬콜=ice, 클레릭/힐러=cleric, 궁수=archer, 헌터/활=hunter, 석궁/사수=crossbow, 도적=thief, 표도/어쌔신=assassin, 시프/칼도/단도=bandit, 해적=pirate.
"item_query" = the item words exactly as the user typed them, with any scroll % kept ("장공 10퍼 얼마" -> "장공 10%", "노목 공5" -> "노목").
Scroll questions (장공 10%, 장공60, 귀작 혼돈, 투속 10%): the item IS the scroll; leave stats and focus empty.
Party quest slang: 커파/커닝 파퀘/커닝 보너스퀘/보너스파퀘/악어팟 = Kerning City Party Quest (intent quest, topic_ko "커닝시티 파티퀘스트", topic_en "Kerning City Party Quest"), never the Kerning citizenship quests. 전직 = job advancement (intent page, topic_ko "전직", topic_en "job advancement").
Item nicknames: 노목 = 노가다 목장갑 (Work Gloves), 냄뚜 = 냄비 뚜껑, 태부 = 태극부채. Give item_ko as the full Korean in-game name and item_en as the GMS English name if you know it; null when you do not know the item.
Question: `;

// A plain object placed in western North America (locationHint), so the call never leaves from a refused region.
export class GeminiRelay {
  constructor(state, env) { this.env = env; }
  async fetch(req) {
    const { model, body } = await req.json();
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'x-goog-api-key': this.env.GEMINI_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return new Response(await r.text(), { status: r.status, headers: { 'Content-Type': 'application/json' } });
  }
}
const relayFetch = (env) => async (model, body) => {
  if (!env.GEMINI_RELAY) return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', headers: { 'x-goog-api-key': env.GEMINI_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const stub = env.GEMINI_RELAY.get(env.GEMINI_RELAY.idFromName('us-west'), { locationHint: 'wnam' });
  return stub.fetch('https://relay/gemini', { method: 'POST', body: JSON.stringify({ model, body }) });
};

export const PROMPT_FOLLOW = PROMPT.replace(/\nQuestion: $/, '') + `
This is a chat. Read the new message together with the conversation, then output the query for what the user means NOW.
Add one more field, "standalone": the new message rewritten as one full question that makes sense without the conversation, in the language of the new message. Replace words like 그거/거기/걔/그럼/이건/it/there/that one with the real names from the conversation, and keep the numbers the user typed.
- It changes or narrows the earlier question ("업횟 2개면?" -> slots_left 2; "4작은?" -> successes 4; "공6은?" -> stats PAD 6; "40은?" after a level 35 training question -> level 40; "윈디아 서버만" after an item price -> the same item's price): keep everything else from the previous query.
- It asks something else about what was just discussed ("거기 어떻게 가?", "걔는 뭐 떨궈?", "그거 어디서 구해?", "보상은?"): set the intent for the new question and the names (topic, topic_ko, topic_en, item_*) from the conversation, including names that appear only in the last answer. Drop stats, successes and slots.
- A new item name replaces the item and drops the old stats. A new kind of question ("아이템 추천" after a training question) keeps level and job.
- It has nothing to do with the conversation: ignore the conversation completely. Output the query for the new message alone and copy it to "standalone".
`;
const convo = (prev) => `Conversation (oldest first):\n${(prev.ctx || []).map((x) => `User: ${x.q}\nMushie: ${x.a}`).join('\n') || '(only the query is known)'}\nPrevious query: ${JSON.stringify({ ...prev, ctx: undefined, standalone: undefined })}`;
const STAT_WORDS = { CRT: '크리티컬|크리|crit(?:ical)?', PAD: '공격력|공|att(?:ack)?', MAD: '마력|마|m\\.?att', STR: '힘|str', DEX: '덱스|덱|dex', INT: '인트|int', LUK: '럭|luk', ACC: '명중|acc', EVA: '회피|avoid' };
const memo = new Map();
// prev: the query read from the earlier question in the same chat ("업횟 2개면?" keeps the item and changes one thing).
export async function parseQuestion(env, q, call = relayFetch(env), prev = null) {
  const p = await parseRaw(env, q, call, prev);
  // Slots and successes only when the asker said them ("초벌 노목" must not become 업횟 7 by the model's guess).
  const same = prev && p && (prev.item_en || prev.item_ko) && prev.item_en === p.item_en && prev.item_ko === p.item_ko;
  if (p && !/업횟|업글|업그레이드|슬롯|slot|upgrade/i.test(q) && !(same && prev.slots_left !== null)) p.slots_left = null;
  if (p && !/\d\s*(작|상(?!옵)|pass|success)|\+\s*\d|scrolled/i.test(q) && !(same && prev.successes !== null)) p.successes = null;
  // A stat value typed in the message wins over the model's reading (12/20 log: follow-up "크리 2 업횟 5 말이야" came back
  // CRT 1 from the previous turn and priced the 2,000 plain gloves instead of the ~1.2m crit-2 ones). Only stats the model
  // already put in the query are corrected, so "공60포" (a 60% scroll) never turns into attack 60.
  if (p?.stats) for (const k of Object.keys(p.stats)) {
    const re = STAT_WORDS[k];
    const m = re && q.match(new RegExp(`(?:${re})\\s*(?:확률\\s*)?\\+?(\\d{1,3})(?!\\s*(?:%|퍼|포|프로|\\d))`, 'i'));
    if (m) p.stats[k] = Number(m[1]);
  }
  return p;
}
async function parseRaw(env, q, call, prev) {
  const key = (prev ? JSON.stringify(prev) + '|' : '') + q.toLowerCase().replace(/\s+/g, ' ').trim();
  const text0 = prev ? `${PROMPT_FOLLOW}${convo(prev)}\nNew message: ${q}` : PROMPT + q;
  if (memo.has(key)) return memo.get(key);
  for (const model of MODELS) {
    const r = await call(model, { contents: [{ parts: [{ text: text0 }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: 450 } }).catch(() => null);
    if (!r?.ok) { console.log('ask-price model fail', model, r?.status, r ? (await r.text().catch(() => '')).slice(0, 200) : 'fetch error'); continue; } // 429 = that model's free day is used up: the next one has its own
    const d = await r.json().catch(() => null);
    const text = d?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    const p = cleanParse(text);
    if (p) { if (memo.size > 500) memo.clear(); memo.set(key, p); return p; }
  }
  return null;
}

export function cleanParse(text) {
  const i = text.indexOf('{'), j = text.lastIndexOf('}');
  if (i < 0 || j < i) return null;
  let raw; try { raw = JSON.parse(text.slice(i, j + 1)); } catch { return null; }
  const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
  const stats = {};
  for (const [k, v] of Object.entries(raw.stats || {})) if ((STATS.includes(k) || k === 'CRT') && int(v, -99, 5000) !== null) stats[k] = v;
  const INTENTS = ['price', 'gear', 'item', 'monster', 'quest', 'training', 'skill', 'page', 'other'];
  const s40 = (v) => (typeof v === 'string' ? v.slice(0, 40) : null);
  return {
    keywords: Array.isArray(raw.keywords) ? raw.keywords.filter((k) => typeof k === 'string').map((k) => k.slice(0, 30)).slice(0, 6) : [],
    intent: INTENTS.includes(raw.intent) ? raw.intent : 'price', topic: s40(raw.topic), topic_ko: s40(raw.topic_ko), topic_en: s40(raw.topic_en),
    level: int(raw.level, 1, 200), job: typeof raw.job === 'string' && /^[a-z]{3,10}$/.test(raw.job) ? raw.job : null,
    item_query: typeof raw.item_query === 'string' ? raw.item_query.replace(/퍼/g, '%').slice(0, 40) : null,
    item_ko: typeof raw.item_ko === 'string' ? raw.item_ko.slice(0, 40) : null,
    item_en: typeof raw.item_en === 'string' ? raw.item_en.slice(0, 60) : null,
    stats, focus: (Array.isArray(raw.focus) ? raw.focus : []).filter((k) => STATS.includes(k) && !(k in stats)).slice(0, 3),
    successes: int(raw.successes, 0, 20), slots_left: int(raw.slots_left, 0, 20), clean: typeof raw.clean === 'boolean' ? raw.clean : null,
    max_price: int(raw.max_price, 1, 1e11), standalone: typeof raw.standalone === 'string' && raw.standalone.trim().length > 1 ? raw.standalone.trim().slice(0, 200) : null, gear_type: typeof raw.gear_type === 'string' && GEAR_TYPES[raw.gear_type] ? raw.gear_type : null,
  };
}

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');
// The site's own search matcher (장공 10% -> 장갑 Attack 주문서: 상급, Korean initials, short names), built once per item list.
let siteIndex = null, siteFor = null;
function siteSearch(items, q) {
  if (!q) return null;
  if (siteFor !== items) { siteIndex = items.map((i) => indexEntry({ type: 'item', id: i.id, title: i.ko || i.en, names: [i.ko, i.en, String(i.id)] })); siteFor = items; }
  const hit = searchEntries(siteIndex, koreanScrollQuery(q) || q)[0];
  return hit ? items.find((i) => i.id === hit.id) || null : null;
}
// Scroll-shaped words go to the site matcher first; then the model's full names; then the matcher on any name we have.
export function findItem(items, p) {
  if (p.item_query && koreanScrollQuery(p.item_query)) { const s = siteSearch(items, p.item_query); if (s) return s; }
  const named = findItemByName(items, p);
  if (named) return named;
  for (const q of [p.item_query, p.item_ko, p.item_en]) { const s = siteSearch(items, q); if (s) return s; }
  // A bare item name as the whole question ("실타래" failed twice on 12/15 when the model's names missed): try it as typed.
  const raw = String(p.q || '').trim();
  if (raw && raw.length <= 16) { const s = siteSearch(items, raw); if (s) return s; }
  return null;
}
const plainName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9가-힣%]+/g, ' ').trim();
// The item a question names and nothing else: its full name, or 3+ English words that all belong to one item (any grade of
// one scroll). A monster, map or quest of the same name keeps the question.
export function bareItem(items, q, kb = null) {
  const n = plainName(q);
  if (n.length < 2 || n.length > 60) return null;
  const taken = (kb?.mobs || []).some((m) => [m.ko, m.en, ...(m.aka || [])].some((x) => plainName(x) === n)) || [...(kb?.maps || []), ...(kb?.quests || [])].some((m) => plainName(m.ko) === n || plainName(m.en) === n);
  if (taken) return null;
  const exact = items.find((i) => plainName(i.en) === n || plainName(i.ko) === n);
  if (exact) return exact;
  const words = n.split(' ');
  if (words.length < 3 || /[가-힣]/.test(n)) return null;
  const hits = items.filter((i) => { const w = plainName(i.en).split(' '); return words.every((x) => w.includes(x)); });
  if (!hits.length || new Set(hits.map((i) => String(i.en).split(':')[0])).size > 1) return null;
  return hits.find((i) => /intermediate/i.test(i.en)) || hits[0];
}
// Another spelling of one item's whole name (12/30 log: "아메티스트" = 자수정), by the site search's word table.
export const spelledItem = (items, q) => { const c = canonical(q); return c.length >= 2 && c !== plainName(q).replace(/ /g, '') ? items.find((i) => i.ko && canonical(i.ko) === c) || null : null; };
// Words taken for small talk that are an item after all (12/31 "love letters" = Mysterious Love Letter): a long piece of
// only a few names, shortest first.
export function looseItem(items, q, kb = null) {
  const n = plainName(q).replace(/([a-z]{3})s$/, '$1');
  if (n.length < (/[가-힣]/.test(n) ? 3 : 6) || n.length > 40) return null;
  if ((kb?.mobs || []).some((m) => [m.ko, m.en, ...(m.aka || [])].some((x) => plainName(x) === n))) return null;
  const has = (s) => { const w = plainName(s); return /[가-힣]/.test(n) ? w.replace(/ /g, '').includes(n.replace(/ /g, '')) : ` ${w} `.includes(` ${n} `); };
  const hits = items.filter((i) => has(i.ko) || has(i.en));
  return hits.length && hits.length <= 6 ? hits.sort((a, b) => String(a.en).length - String(b.en).length)[0] : null;
}
// items: [{ id, ko, en, cat }]. Partial names only when most of the name matches (Maple Sword never becomes plain Sword).
function findItemByName(items, p) {
  for (const [name, field] of [[p.item_ko, 'ko'], [p.item_en, 'en']]) {
    const k = norm(name);
    if (!k) continue;
    const exact = items.find((i) => norm(i[field]) === k);
    if (exact) return exact;
    const part = items.filter((i) => {
      const n = norm(i[field]);
      return i.cat === 'Equip' && n && (n.includes(k) || k.includes(n)) && Math.min(n.length, k.length) >= 0.7 * Math.max(n.length, k.length);
    }).sort((a, b) => Math.abs(norm(a[field]).length - k.length) - Math.abs(norm(b[field]).length - k.length));
    if (part.length) return part[0];
  }
  return null;
}

const med = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
// rows: listings with opts. Base stats = what clean copies show; a scroll's effect is the value above base.
// Items without options (scrolls, ores, potions): the plain market answer, cheapest seller per shop first.
// What to list it for (owner 12/23: "아이템을 이야기하면 판매 추천값까지"). Three sold copies set the going price; with fewer,
// the asking prices do and the answer says so. The quick price also has to meet the cheapest copy seen in the last day, but
// one lowball shop never drags it under what the cheaper quarter really sold for.
const q25 = (xs) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 4)];
const tidy = (n) => { const u = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 2); return Math.round(n / u) * u; };
export function sellPrice(rows, now = Date.now()) {
  const sold = rows.filter((r) => r.sold).map((r) => r.price), asks = rows.filter((r) => !r.sold).map((r) => r.price);
  const fresh = rows.filter((r) => !r.sold && now - Date.parse(String(r.seen).replace(' ', 'T') + 'Z') < 86400000).map((r) => r.price);
  const bySold = sold.length >= 3;
  if (!bySold && asks.length < 3) return null;
  const base = bySold ? sold : asks;
  // Prices this far apart are not one item (a hidden roll we do not split by): no number beats a wrong one.
  if ([...base].sort((x, y) => x - y)[Math.floor((base.length * 3) / 4)] > q25(base) * 5) return null;
  const wait = med(base), low = fresh.length ? Math.min(...fresh) : wait;
  const quick = Math.min(wait, Math.max(q25(base), low));
  return { quick: tidy(quick), wait: tidy(wait), bySold, n: base.length };
}
export function sellText(a, ko) {
  if (!a) return '';
  const m = (v) => `**${ko ? man(v, ko) : nf(v)}**`;
  const one = (s) => (s.quick >= s.wait * 0.95 ? m(s.wait) : ko ? `빨리 팔려면 ${m(s.quick)}, 기다려도 되면 ${m(s.wait)}` : `${m(s.quick)} to sell fast, ${m(s.wait)} if you can wait`);
  const from = (s) => (s.bySold ? (ko ? `팔린 ${s.n}건 기준` : `from ${s.n} sold`) : (ko ? `팔린 기록이 적어 매물 ${s.n}개 기준` : `few sales, from ${s.n} listings`));
  if (a.groups.length) {
    const gs = a.groups.filter((g) => g.sell).sort((x, y) => y.n - x.n).slice(0, 4).sort((x, y) => x.v - y.v);
    const clean = a.clean?.sell ? [`- ${ko ? '노작' : 'Clean'}: ${one(a.clean.sell)} (${from(a.clean.sell)})`] : [];
    if (!gs.length && !clean.length) return '';
    const label = (g) => `${ko ? KO_STAT[a.key] : STAT_EN[a.key] || a.key}${ko ? '' : ' '}${g.v}`;
    return `💡 ${ko ? '추천 판매가' : 'List it for'}\n${[...clean, ...gs.map((g) => `- ${label(g)}: ${one(g.sell)} (${from(g.sell)})`)].join('\n')}`;
  }
  return a.sell ? `💡 ${ko ? '추천 판매가' : 'List it for'}: ${one(a.sell)} (${from(a.sell)}${a.exact ? '' : ko ? ', 가장 가까운 옵션' : ', closest options'})` : '';
}
export function plainAnswer(rows) {
  if (!rows.length) return null;
  const sold = rows.filter((r) => r.sold).map((r) => r.price);
  let open = rows.filter((r) => !r.sold);
  if (open.length >= 3) { const m = med(open.map((r) => r.price)); open = open.filter((r) => r.price <= m * 4 && r.price >= m / 4); }
  const ask = open.map((r) => r.price), mid = ask.length >= 3 ? med(ask) : 0;
  return { plain: true, sell: sellPrice([...open, ...rows.filter((r) => r.sold && (!mid || (r.price >= mid / 4 && r.price <= mid * 4)))]), exact: true, total: rows.length, near: rows.length, key: null, groups: [],
    sold: sold.length ? { min: Math.min(...sold), max: Math.max(...sold), mid: med(sold), n: sold.length } : null,
    ask: ask.length ? { min: Math.min(...ask), max: Math.max(...ask), mid: med(ask), n: ask.length } : null,
    rows: [...open].sort((a, b) => a.price - b.price).slice(0, 5).map((r) => ({ price: r.price, qty: r.qty || 1, sold: false, stats: {}, ups: null, slots: null, seen: r.seen, seller: r.seller || null, channel: r.channel ?? null, room: r.room ?? null })) };
}
export function priceAnswer(rows, p) {
  const all = rows;
  rows = rows.filter((r) => r.opts);
  if (!rows.length || (!Object.keys(p.stats).length && !p.focus.length && p.successes === null && p.slots_left === null && p.clean === null && rows.length < all.length / 2)) return plainAnswer(all);
  const clean = rows.filter((r) => r.opts.clean).map((r) => r.opts.stats || {});
  const base = Object.fromEntries(STATS.map((k) => [k, clean.length ? med(clean.map((c) => c[k] || 0)) : 0]));
  const stat = (r, k) => (r.opts.stats || {})[k] || 0;
  let pool = rows, bonus = null;
  // Clean copies with a bonus crit roll are their own item (owner 2026-12-15: 노작 노목 2,000 vs 크리 +1 노목 115만,
  // the collector reads both right). A plain "노작" question answers the normal roll and names the bonus price apart.
  // The plain roll is the lowest crit that at least two clean copies show (bonus copies can outnumber them in a sample).
  const crts = clean.map((c) => c.CRT || 0), baseCrt = [...new Set(crts)].filter((v) => v > 0).sort((x, y) => x - y).find((v) => crts.filter((c) => c === v).length >= 2) || 0;
  if (p.clean === true && !Object.keys(p.stats).length && !p.focus.length && baseCrt) {
    const extra = rows.filter((r) => r.opts.clean && stat(r, 'CRT') > baseCrt);
    if (extra.length >= 2) {
      pool = rows.filter((r) => stat(r, 'CRT') === baseCrt);
      const ps = extra.filter((r) => r.sold).map((r) => r.price), as = extra.filter((r) => !r.sold).map((r) => r.price);
      bonus = { k: 'CRT', base: baseCrt, mid: med(ps.length ? ps : as), sold: ps.length > 0, n: ps.length || as.length };
    }
  }
  if (p.focus.length && p.successes) pool = rows.filter((r) => p.focus.every((k) => stat(r, k) - base[k] >= p.successes));
  if (!pool.length) pool = rows;
  const score = (r) => {
    let s = 0;
    if (p.successes !== null) s += Math.abs((r.opts.ups || 0) - p.successes) * 3;
    if (p.slots_left !== null && r.opts.slots != null) s += Math.abs(r.opts.slots - p.slots_left);
    if (p.clean === true && !r.opts.clean) s += 4;
    for (const [k, v] of Object.entries(p.stats)) s += Math.abs(stat(r, k) - v) * 3;
    for (const k of p.focus) s -= Math.min(stat(r, k), 20) * 0.01;
    return s;
  };
  const scored = pool.map((r) => ({ r, s: score(r) }));
  const best = Math.min(...scored.map((x) => x.s));
  // With a true match, only true matches count ("업횟 2개면?" 12/23: listed 0-slot gloves as "the same options" next to one
  // real 2-slot pair). Without one, the closest few stand in and the answer says so.
  let near = scored.filter((x) => x.s <= best + (best <= 0.5 ? 0.5 : 2)).map((x) => x.r);
  // Joke asks (over 4x the middle asking price) and bait or misread prices (under a quarter of it, owner 2026-12-15
  // "노목 노작 가격이 이상한데": a 222,222 clean Work Gloves among 1.1–1.7m ones) stay out of every number.
  const asks = near.filter((r) => !r.sold).map((r) => r.price);
  // Sold prices get the same band (12/20: crit-2 Work Gloves showed sold 4.4만~4,600만, a 399만 middle above the 132만 asks).
  if (asks.length >= 3) { const m = med(asks); near = near.filter((r) => (r.sold ? r.price >= m / 4 : true) && r.price <= m * 4); }
  // The low cut compares like with like: within one value of the grouped stat (+4 gloves at 5 and 8 attack are far apart).
  const gk = [...Object.keys(p.stats), ...p.focus][0], same = {};
  for (const r of near) if (!r.sold) (same[gk ? stat(r, gk) : 0] ||= []).push(r.price);
  near = near.filter((r) => { const xs = same[gk ? stat(r, gk) : 0]; return r.sold || !xs || xs.length < 3 || r.price >= med(xs) / 4; });
  const sold = near.filter((r) => r.sold).map((r) => r.price);
  const ask = near.filter((r) => !r.sold).map((r) => r.price);
  // A bare gear name ("노목"): prices split by the stat its scrolls raise, so 노작 and 공7 are never one number.
  let auto = null;
  if (!Object.keys(p.stats).length && !p.focus.length && p.successes === null && p.slots_left === null && p.clean === null) {
    const cnt = {};
    for (const r of near) if ((r.opts.ups || 0) > 0) for (const s of STATS) if (stat(r, s) - base[s] > 0) cnt[s] = (cnt[s] || 0) + 1;
    auto = Object.entries(cnt).sort((x, y) => y[1] - x[1])[0]?.[0] || null;
  }
  const k = [...Object.keys(p.stats), ...p.focus][0] || auto;
  // Bonus crit copies sell far above the plain roll (see above), so they never set the recommended price.
  const forSale = (rs) => sellPrice(baseCrt && p.stats.CRT == null && !p.focus.includes('CRT') ? rs.filter((r) => stat(r, 'CRT') <= baseCrt) : rs);
  const groups = {};
  // A bare name: unscrolled copies are priced apart (cleanPrice), so "공0" never mixes plain, bonus and failed ones.
  if (k) for (const r of near) if (!auto || (r.opts.ups || 0) > 0) (groups[stat(r, k)] ||= []).push(r);
  return {
    exact: best <= 0.5, sell: forSale(near), total: rows.length, near: near.length, key: k || null, bonus, auto: !!(auto && !([...Object.keys(p.stats), ...p.focus][0])),
    sold: sold.length ? { min: Math.min(...sold), max: Math.max(...sold), mid: med(sold), n: sold.length } : null,
    ask: ask.length ? { min: Math.min(...ask), max: Math.max(...ask), mid: med(ask), n: ask.length } : null,
    groups: Object.keys(groups).length > (auto ? 0 : 1) ? Object.entries(groups).map(([v, ps]) => ({ v: Number(v), mid: med(ps.map((r) => r.price)), n: ps.length, sell: forSale(ps) })).sort((a, b) => a.v - b.v) : [],
    // Where to buy (owner 2026-12-15 "현재 시세와 파는 곳을 다 알려줍니다"): open listings first, cheapest first, with seller and place.
    rows: [...near].sort((a, b) => (a.sold - b.sold) || a.price - b.price).slice(0, 5).map((r) => ({ price: r.price, sold: !!r.sold, stats: r.opts.stats || {}, ups: r.opts.ups || 0, slots: r.opts.slots ?? null, seen: r.seen, seller: r.seller || null, channel: r.channel ?? null, room: r.room ?? null })),
  };
}

const nf = (n, ko) => Number(n).toLocaleString(ko ? 'ko-KR' : 'en-US');
// 31,500만 reads badly: 1억 and up is written in 억 (3.15억), below in 만 (85만).
const man = (n, ko) => (!ko || n < 10000 ? nf(n, ko) : n >= 1e8 ? `${(Math.round(n / 1e6) / 100).toLocaleString('ko-KR')}억` : `${(Math.round(n / 1000) / 10).toLocaleString('ko-KR')}만`);
export function answerText(item, p, a, ko = true, link = '') {
  const name = (ko ? item.ko || item.en : item.en || item.ko) || `#${item.id}`;
  const EN = { PAD: 'ATT', MAD: 'M.ATT', PDD: 'DEF', MDD: 'M.DEF', MHP: 'HP', MMP: 'MP', ACC: 'Accuracy', EVA: 'Avoid', CRT: 'Crit' };
  const want = [...Object.entries(p.stats).map(([k, v]) => (ko ? `${KO_STAT[k]} ${v}` : `${v} ${EN[k] || k}`)), ...p.focus.map((k) => (ko ? `${KO_STAT[k]} 주문서` : `${EN[k] || k} scrolls`)),
    p.successes !== null ? (ko ? `${p.successes}작` : `+${p.successes}`) : '', p.slots_left !== null ? (ko ? `업횟 ${p.slots_left}` : `${p.slots_left} slots left`) : '',
    p.clean ? (ko ? '노작' : 'clean') : '', p.max_price ? (ko ? `${man(p.max_price, ko)} 이하` : `under ${nf(p.max_price)}`) : ''].filter(Boolean).join(' · ');
  if (!a) return ko ? `**${name}**: 최근 30일 동안 옵션이 읽힌 매물이 없어요.` : `**${name}**: no listings with read options in the last 30 days.`;
  // A scroll or potion has no options: the model's guessed stats are not shown.
  const lines = [`🔎 **${name}**${want && !a.plain ? ` · ${want}` : ''}`];
  if (a.plain) lines.push(ko ? `최근 30일 매물 ${a.near}개를 봤어요.` : `${a.near} listings in the last 30 days.`);
  else lines.push(a.exact ? (ko ? `같은 옵션 매물 ${a.near}개를 찾았어요.` : `${a.near} listings with the same options.`)
    : (ko ? `똑같은 옵션은 없어서 가장 가까운 매물 ${a.near}개로 봤어요.` : `No exact match; the ${a.near} closest listings.`));
  // Split by stat value: one mixed number (노작 2,000 with 공9 2,000만) would mislead, the value line says it all.
  // "인트 16" with only 14 and 18 on sale (12/27): 600만 between them is nobody's price.
  const split = a.groups.length && (a.auto || !a.exact);
  if (a.sold && !split) lines.push(ko ? `💰 팔린 가격: **${man(a.sold.mid, ko)}** (${man(a.sold.min, ko)}~${man(a.sold.max, ko)}, ${a.sold.n}건)` : `💰 Sold: **${nf(a.sold.mid)}** (${nf(a.sold.min)}–${nf(a.sold.max)}, ${a.sold.n})`);
  if (a.ask && !split) lines.push(ko ? `🏷️ 판매 중: **${man(a.ask.mid, ko)}** (${man(a.ask.min, ko)}~${man(a.ask.max, ko)}, ${a.ask.n}건)` : `🏷️ Asking: **${nf(a.ask.mid)}** (${nf(a.ask.min)}–${nf(a.ask.max)}, ${a.ask.n})`);
  if (a.bonus) lines.push(ko ? `✨ 크리 보너스 붙은 노작(크리 ${a.bonus.base + 1} 이상)은 따로 거래돼요: **${man(a.bonus.mid, ko)}** (${a.bonus.sold ? '팔린 가격' : '판매 중'}, ${a.bonus.n}건)` : `✨ Clean copies with bonus crit (${a.bonus.base + 1}+) sell apart: **${nf(a.bonus.mid)}** (${a.bonus.sold ? 'sold' : 'asking'}, ${a.bonus.n})`);
  if (a.groups.length) lines.push((ko ? `${KO_STAT[a.key]} 값별: ` : `By ${STAT_EN[a.key] || a.key}: `) + (a.clean ? `${ko ? '노작' : 'clean'} ${man(a.clean.mid, ko)} · ` : '') + a.groups.map((g) => `${ko ? KO_STAT[a.key] : STAT_EN[a.key] || a.key}${g.v} ${man(g.mid, ko)}`).join(' · '));
  // Buyers with a ceiling get no selling price; gear with unread options mixes every roll, so it gets none either.
  const sell = p.max_price || (a.plain && item.cat === 'Equip') ? '' : sellText(a, ko);
  if (sell) lines.push(sell);
  for (const r of a.rows.slice(0, 3)) {
    const st = Object.entries(r.stats).filter(([k]) => k === a.key).map(([k, v]) => `${ko ? KO_STAT[k] : STAT_EN[k] || k}${v}`).join(' ');
    const where = !r.sold && r.seller && r.channel != null ? ` · ${r.seller} · CH ${r.channel} ${ko ? '자유시장' : 'FM'} ${r.room}` : '';
    const opt = r.ups === null ? (r.qty > 1 ? (ko ? `${nf(r.qty, ko)}개` : `×${r.qty}`) : '') : [st, ko ? `${r.ups}작` : `+${r.ups}`, r.slots != null ? (ko ? `업횟${r.slots}` : `${r.slots} slots`) : ''].filter(Boolean).join(' ');
    lines.push(`- ${nf(r.price, ko)} ${r.sold ? (ko ? '팔림' : 'sold') : (ko ? '판매 중' : 'listed')}${opt ? ` · ${opt}` : ''}${where}`);
  }
  if (link) lines.push(ko ? `전체 매물: <${link}>` : `All listings: <${link}>`);
  return lines.join('\n');
}

// Monsters, quests and training (ask-kb.json, written by the build). kb: { mobs, guides, quests, routes }.
const JOB_FAMILY = { warrior: ['warrior', 'fighter', 'page', 'spearman'], fighter: ['warrior', 'fighter'], page: ['warrior', 'page'], spearman: ['warrior', 'spearman'],
  mage: ['mage', 'fire', 'ice', 'cleric'], fire: ['mage', 'fire'], ice: ['mage', 'ice'], cleric: ['mage', 'cleric'], archer: ['archer', 'hunter', 'crossbow'], hunter: ['archer', 'hunter'],
  crossbow: ['archer', 'crossbow'], thief: ['thief', 'assassin', 'bandit'], assassin: ['thief', 'assassin'], bandit: ['thief', 'bandit'], pirate: ['pirate'] };
// Names asked one at a time, the user's own words first (the model's guessed full names can be wrong): a whole-name match,
// then one name word ("마야 퀘스트", "리엘 퀘", "루크"; 의·와 and filler words like the/and dropped).
const FILLER = /퀘스트|공략|퀘|quest|guide/gi;
const STOP = new Set(['the', 'and', 'of', 'to', 'in', 'for', 'a', 'an', 'lv', '레벨']);
const nameWords = (s) => String(s).replace(FILLER, ' ').split(/[\s·:()\[\]/,.'’-]+/).map((w) => norm(w.replace(/(의|와|과)$/, ''))).filter((w) => w.length >= 2 && !STOP.has(w));
const nameHit = (names, qs) => {
  const lists = names.map(([obj, list]) => [obj, list.filter(Boolean).map((s) => norm(String(s).replace(FILLER, ''))).filter(Boolean), list.filter(Boolean).flatMap(nameWords)]);
  for (const q of qs) {
    const k = norm(String(q).replace(FILLER, ''));
    if (k.length >= 2) {
      let best = null, bestScore = 0;
      for (const [obj, ns] of lists) for (const n of ns) {
        const sc = n === k ? 3 : (n.includes(k) || k.includes(n)) && Math.min(n.length, k.length) >= 0.6 * Math.max(n.length, k.length) ? 2 : n.includes(k) && k.length >= 3 ? 1 : 0;
        if (sc > bestScore) { best = obj; bestScore = sc; }
      }
      if (bestScore >= 2) return best;
      const ws = nameWords(q);
      const byWord = ws.length && lists.find(([, , nw]) => ws.every((w) => nw.includes(w)));
      if (byWord) return byWord[0];
      if (best) return best;
    }
  }
  return null;
};
const questLink = (x, base) => (x.guide ? `${base}${x.guide}` : `${base}/quests/#q${x.id}`);
function questCard(x, ko, base) {
  const L = (pair) => (ko ? pair[0] : pair[1]), many = (list) => list.map((i) => `${L(i)} ${nf(i[2], ko)}${ko ? '개' : ''}`).join(', ');
  const gets = x.gets.length > 4 ? `${many(x.gets.slice(0, 3))} ${ko ? `외 ${x.gets.length - 3}가지 (직업에 맞는 것)` : `and ${x.gets.length - 3} more (by class)`}` : many(x.gets);
  const pay = [x.exp ? `EXP ${nf(x.exp, ko)}` : '', x.meso ? `${ko ? '메소' : 'meso'} ${nf(x.meso, ko)}` : '', gets].filter(Boolean).join(' · ');
  return { text: [`📜 **${ko ? x.ko || x.en : x.en}**${ko && x.ko ? ` (${x.en})` : ''} · Lv ${x.lv || 1} · ${L(x.area)}`,
    x.npc ? `🙋 ${ko ? '시작' : 'Start'}: ${L(x.npc)}${x.end ? ` → ${ko ? '완료' : 'turn in'}: ${L(x.end)}` : ''}` : '',
    x.bring.length ? `📦 ${ko ? '모아 올 것' : 'Bring'}: ${many(x.bring)}` : '',
    x.hunt.length ? `⚔️ ${ko ? '잡을 몬스터' : 'Hunt'}: ${x.hunt.map((m) => `${L(m)} ${nf(m[2], ko)}${ko ? '마리' : ''}`).join(', ')}` : '',
    !x.bring.length && !x.hunt.length ? (ko ? '💬 NPC와 대화하거나 물건을 전달하면 끝나요.' : '💬 Done by talking to the NPC or delivering something.') : '',
    pay ? `🎁 ${ko ? '보상' : 'Reward'}: ${pay}` : '',
    `${x.guide ? (ko ? '단계별 공략' : 'Step-by-step guide') : (ko ? '퀘스트 도감' : 'Quest list')}: <${questLink(x, base)}>`].filter(Boolean).join('\n') };
}
const PLACE_WORDS = /^(맵|지도|길|길찾기|가는 ?(법|길|방법)|위치|이동|입구|포탈|maps?|location|route|directions?|way|portal|entrance|where|how to get( there| to)?)$/i;
export function kbAnswer(kb, p, ko, site = 'https://gms-hub.com') {
  // A knowledge file from before 12/16 lists quests as [id, name, area, lv] (the cached copy can outlive a deploy).
  if (Array.isArray(kb.quests?.[0])) kb.quests = kb.quests.map(([id, en, area, lv]) => ({ id, en, ko: null, area: [area, area], lv, npc: null, end: null, bring: [], hunt: [], exp: 0, meso: 0, gets: [], guide: null }));
  const L = (o) => (o ? (ko ? o.ko || o.en : o.en || o.ko) : '');
  const base = `${site}/${ko ? 'ko' : 'en'}`;
  const qs = [p.topic, p.topic_ko, p.topic_en, p.item_ko, p.item_en, ...(p.keywords || [])].filter(Boolean);
  if (p.intent === 'monster') {
    let mob = nameHit(kb.mobs.map((m) => [m, [m.ko, m.en, ...(m.aka || [])]]), qs);
    // One slipped letter ("타우르마시스" for 타우로마시스): the site search's typo matcher.
    if (!mob) {
      kb._mobIndex ||= kb.mobs.map((m) => indexEntry({ type: 'monster', id: m.id, title: m.ko || m.en, names: [m.ko, m.en, ...(m.aka || [])] }));
      for (const q of qs) { const hit = searchEntries(kb._mobIndex, String(q).replace(/드랍템?|드롭|어디|체력|경험치/g, '').trim())[0]; if (hit) { mob = kb.mobs.find((m) => m.id === hit.id); break; } }
    }
    // "빨간 달팽이 껍질 누가 떨궈?": the monsters dropping that item.
    let verdict = '';
    if (p.item_ko || p.item_en) {
      const it = norm(p.item_ko || p.item_en);
      const has = (m) => m.drops.some(([, k, e]) => norm(k) === it || norm(e) === it || (it.length >= 3 && (norm(k).includes(it) || norm(e).includes(it))));
      const droppers = kb.mobs.filter(has);
      const whoDrops = droppers.slice(0, 6).map((m) => `- ${L(m)} · Lv ${m.lv}${m.locs[0] ? ` · ${ko ? m.locs[0][0] : m.locs[0][1]}` : ''} · <${base}/monsters/${m.id}/>`).join('\n');
      const itName = ko ? p.item_ko || p.item_en : p.item_en || p.item_ko;
      // "타우로스피어가 일비 줘?" (12/15: answered only with who drops 일비, so the asker asked again): yes or no first.
      if (mob && has(mob)) verdict = ko ? `✅ 네, ${L(mob)}는 ${itName}을(를) 떨궈요.` : `✅ Yes, ${L(mob)} drops ${itName}.`;
      else if (mob) verdict = (ko ? `❌ 아니요, ${L(mob)}는 ${itName}을(를) 안 떨궈요.` : `❌ No, ${L(mob)} does not drop ${itName}.`) + (droppers.length ? (ko ? `\n🎁 ${itName} 떨구는 몬스터:\n` : `\n🎁 Monsters that drop ${itName}:\n`) + whoDrops : '');
      else if (droppers.length) return { text: (ko ? `🎁 **${itName}** 떨구는 몬스터:\n` : `🎁 Monsters that drop **${itName}**:\n`) + whoDrops };
    }
    if (!mob) return null;
    return { text: [verdict,`👾 **${L(mob)}**${mob.boss ? (ko ? ' (보스)' : ' (boss)') : ''} · Lv ${mob.lv} · HP ${nf(mob.hp, ko)} · ${ko ? '경험치' : 'EXP'} ${nf(mob.exp, ko)}`,
      mob.locs.length ? `📍 ${ko ? '나오는 곳' : 'Found in'}: ${mob.locs.map((l) => (ko ? l[0] : l[1])).join(', ')}` : '',
      mob.drops.length ? `🎁 ${ko ? '드랍' : 'Drops'}: ${mob.drops.slice(0, 8).map((d) => (ko ? d[1] : d[2])).join(', ')}` : '',
      `${ko ? '자세히' : 'Details'}: <${base}/monsters/${mob.id}/>`].filter(Boolean).join('\n') };
  }
  if (p.intent === 'quest') {
    // "맵" as a keyword picked the quest "Zelya's Map" for "원숭이의 늪지대 어떻게 가" (12/27).
    for (let i = qs.length - 1; i >= 0; i--) if (PLACE_WORDS.test(String(qs[i]).trim())) qs.splice(i, 1);
    const g = nameHit(kb.guides.map((x) => [x, [x.title.ko, x.title.en, ...(x.aka || [])].filter(Boolean).map((s) => s.replace(/ ?공략.*$/, '').replace(/:.*$/, ''))]), qs)
      || nameHit(kb.guides.map((x) => [x, [x.h1?.ko, x.h1?.en].filter(Boolean).map((s) => s.replace(/:.*$/, ''))]), qs)
      // "커파" sits in brackets: "동료의 증명 공략 (커파 귀고리 60%)".
      || nameHit(kb.guides.map((x) => [x, [x.title.ko, x.title.en]]), qs);
    if (g) return { text: `📜 **${L(g.title)}** · ${L(g.level)}\n${L(g.lead)}\n${ko ? '단계별 공략' : 'Step-by-step guide'}: <${base}/quests/${g.slug}/>` };
    // Every quest by its Korean or English client name ("나무 심기", "발굴단원 샨의 부탁"), then one slipped letter.
    // The asker's own words first: the model may shorten "화석 연구 진행" to "화석 연구", which names another quest.
    // Small talk ("안녕") is checked against the asker's own words only, never the model's guesses.
    let q = nameHit(kb.quests.map((x) => [x, [x.ko, x.en]]), [String(p.q || '').replace(/[?!.~]+$/, ''), ...(p.strict ? [] : qs)].filter(Boolean));
    if (!q) {
      kb._questIndex ||= kb.quests.map((x) => indexEntry({ type: 'quest', id: x.id, title: x.ko || x.en, names: [x.ko, x.en] }));
      // Long names only: a slipped letter in "hello" is not the quest "Welcome to the Hollow".
      if (!p.strict) for (const w of qs.filter((w) => { const n = norm(String(w).replace(FILLER, '')); return /[가-힣]/.test(n) ? n.length >= 3 : n.length >= 7; })) { const hit = searchEntries(kb._questIndex, String(w).replace(FILLER, '').trim())[0]; if (hit) { q = kb.quests.find((x) => x.id === hit.id); break; } }
    }
    if (q) return questCard(q, ko, base);
    // A quest item ("식물 샘플"): the quests that ask for it or hand it out.
    const want = (p.strict ? [p.q] : [p.q, ...qs]).filter(Boolean).map((w) => norm(String(w).replace(FILLER, ''))).filter((w) => w.length >= 2);
    const named = (list) => list.some(([k, e]) => want.includes(norm(k)) || want.includes(norm(e)));
    const needs = kb.quests.filter((x) => named(x.bring)), gives = kb.quests.filter((x) => named(x.gets) && !needs.includes(x));
    if (needs.length || gives.length) {
      const it = [...needs.flatMap((x) => x.bring), ...gives.flatMap((x) => x.gets)].find(([k, e]) => want.includes(norm(k)) || want.includes(norm(e)));
      const line = (x) => `- ${ko ? x.ko || x.en : x.en} · Lv ${x.lv} · ${ko ? x.area[0] : x.area[1]}${x.npc ? ` · ${ko ? x.npc[0] : x.npc[1]}` : ''} · <${questLink(x, base)}>`;
      return { text: [`📦 **${ko ? it[0] : it[1]}**${ko ? ' · 퀘스트 아이템' : ' · quest item'}`,
        needs.length ? (ko ? '이 아이템을 모아 오는 퀘스트:' : 'Quests that ask for it:') : '', ...needs.slice(0, 4).map(line),
        gives.length ? (ko ? '이 아이템을 주는 퀘스트:' : 'Quests that give it:') : '', ...gives.slice(0, 3).map(line)].filter(Boolean).join('\n') };
    }
    return null;
  }
  if (p.intent === 'training') {
    // "메소 벌기 좋은 사냥터" without a level: the meso-farm page ranks monsters by what their drops sell for, per level band.
    const meso = /메소|돈|meso|money/i.test(String(p.q || '') + ' ' + qs.join(' '));
    if (!p.level && meso) return { text: (ko ? '💰 **메소 벌기 좋은 사냥터**\n레벨대마다 드랍템이 비싸게 팔리는 몬스터 순위가 있어요. 레벨을 알려 주면 그 레벨 사냥터를 바로 골라 드려요. 예: 40레벨 메소 사냥터' : '💰 **Meso farming spots**\nMonsters ranked by what their drops sell for, per level band. Tell me your level for spots at it, e.g. "level 40 meso farming".') + `\n${ko ? '레벨대별 메소 사냥터' : 'Meso farming by level'}: <${base}/tools/meso-farm/>` };
    if (!p.level) return { text: (ko ? '레벨을 같이 알려 주세요. 예: 35레벨 썬콜 사냥터 어디?' : 'Tell me your level too, e.g. "level 35 ice mage training spot?"') + `\n${ko ? '레벨·직업별 사냥터 추천' : 'Training spots by level and class'}: <${base}/tools/training/>` };
    const fam = JOB_FAMILY[p.job] || null;
    // Routes made for the asker's class come first, then routes for everyone.
    const fit = kb.routes.filter((r) => r.min <= p.level && p.level <= r.max && (!fam || !r.jobs.length || r.jobs.some((j) => fam.includes(j))))
      .sort((a, b) => (fam ? (b.jobs.length ? 1 : 0) - (a.jobs.length ? 1 : 0) : 0));
    const band = [[1, 10], [11, 20], [21, 30], [31, 40], [41, 50], [51, 60], [61, 80]].find(([a, b]) => p.level >= a && p.level <= b);
    const link = band ? `${base}/tools/training/level-${band[0]}-${band[1]}/` : `${base}/tools/training/`;
    if (!fit.length) return { text: (ko ? `${p.level}레벨에 맞는 사냥터를 아직 정리하지 못했어요.` : `No spots listed for level ${p.level} yet.`) + `\n<${link}>` };
    const r = { text: (ko ? `⚔️ **${p.level}레벨 사냥터**\n` : `⚔️ **Training at level ${p.level}**\n`) + fit.slice(0, 4).map((r) => `- **${L(r.title)}** (Lv ${r.min}~${r.max}${r.party === 'solo' ? (ko ? ' · 솔로' : ' · solo') : r.party === 'preferred' ? (ko ? ' · 파티 추천' : ' · party') : ''}) · ${(ko ? r.mobs : r.mobsEn || r.mobs).slice(0, 3).join(', ')}\n  ${L(r.summary)}`).join('\n') + `\n${ko ? '전체 추천' : 'All spots'}: <${link}>` };
    if (meso) r.text += `\n💰 ${ko ? `${p.level}레벨대 드랍템이 비싸게 팔리는 몬스터` : `Monsters whose drops sell best near level ${p.level}`}: <${base}/tools/meso-farm/>`;
    return r;
  }
  if (p.intent === 'skill') {
    // A 2nd-job class (클레릭 = 230) gets its 1st-job build for that path plus the 2nd-job build; a 1st-job class gets its builds.
    const job = p.job ? JOB_ID[p.job] || null : null;
    let parts = job ? kb.skills.filter((x) => x.job === job) : [];
    if (job && job % 100 === 0) parts = kb.skills.filter((x) => x.first && Math.floor(x.job / 100) * 100 === job).slice(0, 1).map((x) => ({ ...x, builds: kb.skills.filter((y) => y.first && Math.floor(y.job / 100) * 100 === job).flatMap((y) => y.builds).filter((b, i, a) => a.findIndex((c) => c.ko === b.ko) === i) }));
    if (!parts.length) return { text: ko ? `직업을 같이 알려 주세요. 예: 클레릭 스킬트리\n전체 스킬트리: <${base}/skills/>` : `Tell me the class too, e.g. "cleric skill build".\nAll builds: <${base}/skills/>` };
    parts.sort((a, b) => (b.first ? 1 : 0) - (a.first ? 1 : 0));
    const main = parts.find((x) => !x.first) || parts[0];
    const lines = [`⭐ **${L(main)} ${ko ? '스킬트리' : 'skill build'}**`];
    for (const s of parts) {
      if (s.core) lines.push(`${ko ? '핵심' : 'Key'}: ${L(s.core)}`);
      for (const b of s.builds.slice(0, 2)) {
        lines.push(`**${s.first && !main.first ? (ko ? '1차 · ' : '1st job · ') : !s.first ? (ko ? '2차 · ' : '2nd job · ') : ''}${L(b)}**: ${b.steps.map(([k, e, lv]) => `${ko ? k : e} ${lv}`).join(' → ')}`);
        if (L(b.note)) lines.push(`  ${L(b.note)}`);
      }
    }
    if (main.stat) lines.push(`📊 ${ko ? '스탯' : 'Stats'}: ${L(main.stat)}`);
    lines.push(`${ko ? '스킬 설명·찍는 순서 전체' : 'Full skill build'}: <${base}/skills/#${main.anchor}>`);
    return { text: lines.join('\n') };
  }
  if (p.intent === 'gear') {
    const job = p.job ? JOB_ID[p.job] || null : null;
    if (!job) return { text: ko ? `직업을 같이 알려 주세요. 예: 35레벨 썬콜 장비 추천\n장비 찾기: <${base}/equipment/>` : `Tell me the class too, e.g. "level 35 ice mage gear".\nEquipment finder: <${base}/equipment/>` };
    const fam = Math.floor(job / 100), bit = { 1: 1, 2: 2, 3: 4, 4: 8 }[fam];
    const lv = p.level || 200;
    const own = (g) => (g[5] === 0 || (g[5] & bit)) && g[4] <= lv;
    const weaponSubs = GEAR_WEAPONS[job] || GEAR_WEAPONS[fam * 100];
    const atk = fam === 2 ? 'MAD' : 'PAD';
    const won = (g) => (g[8] ? nf(g[8], ko) : g[9] ? `${ko ? '드랍' : 'drop'}: ${g[9]}` : '');
    const statTxt = (g) => Object.entries(g[6]).filter(([k]) => ['PAD', 'MAD', 'STR', 'DEX', 'INT', 'LUK', 'ACC', 'PDD'].includes(k)).slice(0, 3).map(([k, v]) => `${ko ? STAT_KO[k] || k : STAT_EN[k] || k}+${v}`).join(' ');
    const line = (g) => `${ko ? g[1] : g[2]} (Lv ${g[4]}${statTxt(g) ? ` · ${statTxt(g)}` : ''})${won(g) ? ` · ${won(g)}` : ''}`;
    const weapons = kb.gear.filter((g) => own(g) && weaponSubs.includes(g[3]) && (g[8] || g[9]))
      .sort((a, b) => b[4] - a[4] || (b[6][atk] || 0) - (a[6][atk] || 0)).slice(0, 3);
    const out = [`🛡️ **${p.level ? (ko ? `${p.level}레벨 ` : `Level ${p.level} `) : ''}${JOB_KO[job] && ko ? JOB_KO[job] : p.job} ${ko ? '장비 추천' : 'gear'}**`];
    if (weapons.length) out.push(`⚔️ ${ko ? '무기' : 'Weapon'}: ${weapons.map(line).join(' / ')}`);
    const SLOTS = [['Hat', '모자'], ['Overall', '한벌옷'], ['Top', '상의'], ['Bottom', '하의'], ['Shoes', '신발'], ['Glove', '장갑'], ['Shield', '방패'], ['Cape', '망토'], ['Earrings', '귀고리']];
    for (const [sub, sk] of SLOTS) {
      if (sub === 'Shield' && !(fam === 1 || job === 410 || job === 420)) continue;
      // The newest piece the class can wear, its own class first, then the cheapest with a price.
      const pick = kb.gear.filter((g) => own(g) && g[3] === sub && g[8]).sort((a, b) => b[4] - a[4] || (b[5] ? 1 : 0) - (a[5] ? 1 : 0) || a[8] - b[8])[0];
      if (pick && (sub !== 'Earrings' || Object.keys(pick[6]).length)) out.push(`- ${ko ? (sub === 'Overall' ? '한벌옷 (또는 상의+하의)' : sk) : sub}: ${line(pick)}`);
    }
    if (!p.level) out.push(ko ? '💡 레벨을 같이 말하면 그 레벨에 낄 수 있는 것만 골라 줘요. 예: 35레벨 썬콜 장비' : '💡 Add your level to see only what you can wear.');
    if (fam === 2) out.push(ko ? '💡 마력이 붙은 장갑과 인트 작 장비가 사냥 속도를 가장 크게 올려요.' : '💡 Magic-attack gloves and INT-scrolled gear raise your speed most.');
    out.push(`${ko ? '레벨별 전체 장비·얻는 곳' : 'All gear by level'}: <${base}/equipment/${EQ_SLUG[fam]}/>`);
    return { text: out.join('\n') };
  }
  if (p.intent === 'page' || p.intent === 'other') {
    const words = [p.topic, p.topic_ko, p.topic_en, ...(p.keywords || [])].filter(Boolean).flatMap((w) => [norm(w), ...nameWords(w)]).filter((w) => w.length >= 2);
    if (!words.length) return null;
    const lang = ko ? 'ko' : 'en';
    const scored = kb.pages.filter((x) => x[0] === lang).map((x) => {
      // A word in the title's head (before the colon) is what the page is about: "2차 전직: …" beats "궁수 육성: …, 2차 전직".
      const ti = norm(x[2]), head = norm(x[2].split(/[:：]/)[0]), de = norm(x[3]);
      return [x, words.reduce((n, w) => n + (ti.includes(w) ? 3 : 0) + (head.includes(w) ? 2 : 0) + (de.includes(w) ? 1 : 0), 0) - x[1].split('/').length * 0.1];
    }).filter(([, n]) => n >= 2.5)
      // Most of the asked words must be on the page ("Pet mp skill" landed on a jump-quest guide that only says "skill", 12/16).
      // Counted per asked phrase (the Korean and the English one each): a phrase counts when all its words are on the page.
      .filter(([x]) => {
        const hay = norm(x[2]) + ' ' + norm(x[3]);
        const groups = [p.topic, p.topic_ko, p.topic_en, ...(p.keywords || [])].filter(Boolean).map((w) => [norm(w), ...String(w).split(/[\s·:,/]+/).map(norm).filter(Boolean)]);
        const hit = (g) => hay.includes(g[0]) || g.slice(1).every((w) => hay.includes(w.replace(/(의|와|과|을|를|은|는)$/, '')));
        return groups.filter(hit).length >= Math.ceil(groups.length / 2);
      })
      .sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (!scored.length) return null;
    return { text: (ko ? '📚 이 페이지에 답이 있어요:\n' : '📚 These pages answer it:\n') + scored.map(([x]) => `- **${x[2]}**${x[3] ? `\n  ${x[3]}` : ''}\n  <${site}/${lang}${x[1] === '/' ? '/' : x[1]}>`).join('\n') };
  }
  return null;
}
// Facts about one item (not its price): level, stats, slots, NPC price, who drops it.
const STAT_EN = { PAD: 'ATT', MAD: 'M.ATT', PDD: 'DEF', MDD: 'M.DEF', ACC: 'ACC', CRT: 'Crit' };
const STAT_KO = { STR: '힘', DEX: '덱스', INT: '인트', LUK: '럭', PAD: '공격력', MAD: '마력', PDD: '물방', MDD: '마방', ACC: '명중', EVA: '회피', MHP: 'HP', MMP: 'MP', Speed: '이속', Jump: '점프' };
export function itemInfo(kb, item, ko, site = 'https://gms-hub.com') {
  const d = kb.items?.[item.id];
  const base = `${site}/${ko ? 'ko' : 'en'}`;
  const name = ko ? item.ko || item.en : item.en;
  if (!d) return { text: `🔎 **${name}**\n${ko ? '시세' : 'Prices'}: <${base}/tools/market/?item=${item.id}>` };
  const inc = d.inc ? Object.entries(d.inc).map(([k, v]) => `${ko ? STAT_KO[k] || k : STAT_EN[k] || k} +${v}`).join(', ') : '';
  return { text: [`🔎 **${name}**${d.lv ? ` · ${ko ? `${d.lv}레벨부터` : `Lv ${d.lv}`}` : ''}`,
    inc ? `📊 ${ko ? '기본 능력치' : 'Base stats'}: ${inc}${d.slots != null ? ` · ${ko ? `업횟 ${d.slots}` : `${d.slots} slots`}` : ''}` : '',
    d.sell ? `🏪 ${ko ? 'NPC 판매가' : 'NPC sell'}: ${nf(d.sell, ko)}` : '',
    d.by.length ? `🎁 ${ko ? '떨구는 몬스터' : 'Dropped by'}: ${d.by.map(([, k, e, lv]) => `${ko ? k : e}(Lv ${lv})`).join(', ')}` : '',
    `${ko ? '자세히' : 'Details'}: <${base}/items/${d.p}/>`, `${ko ? '시세' : 'Prices'}: <${base}/tools/market/?item=${item.id}>`].filter(Boolean).join('\n') };
}
const GEAR_WEAPONS = { 100: ['One-Handed Sword', 'Two-Handed Sword', 'One-Handed Axe', 'Two-Handed Axe', 'One-Handed Blunt Weapon', 'Two-Handed Blunt', 'Spear', 'Pole Arm'],
  110: ['One-Handed Sword', 'Two-Handed Sword', 'One-Handed Axe', 'Two-Handed Axe'], 120: ['One-Handed Sword', 'Two-Handed Sword', 'One-Handed Blunt Weapon', 'Two-Handed Blunt'], 130: ['Spear', 'Pole Arm'],
  200: ['Wand', 'Staff'], 300: ['Bow', 'Crossbow'], 310: ['Bow'], 320: ['Crossbow'], 400: ['Claw', 'Dagger'], 410: ['Claw'], 420: ['Dagger'] };
const EQ_SLUG = { 1: 'warrior', 2: 'magician', 3: 'bowman', 4: 'thief' };
const JOB_KO = { 100: '전사', 110: '파이터', 120: '페이지', 130: '스피어맨', 200: '마법사', 210: '불독', 220: '썬콜', 230: '클레릭', 300: '궁수', 310: '헌터', 320: '사수', 400: '도적', 410: '어쌔신', 420: '시프' };
const JOB_ID = { warrior: 100, fighter: 110, page: 120, spearman: 130, mage: 200, fire: 210, ice: 220, cleric: 230, archer: 300, hunter: 310, crossbow: 320, thief: 400, assassin: 410, bandit: 420 };
// Every non-price question: item facts, monsters, quests, training, skills, then any page. null = answer as a price question.
// "추락주의 가는법", "개미굴 광장 어디야": a map named in the question (spaces ignored, longest name wins) gets its own card.
const MAP_ASK = /가는\s*(법|길|방법)|어디|위치|(어떻게|어케|어떡해)\s*(가|들어가)|입구|how (do i |to )?(get|go)|where|location|way to/i;
// Asked for the way there (not "where does X spawn"): only then may a misspelled name pick a map.
const MAP_GO = /가는\s*(법|길|방법)|(어떻게|어케|어떡해)\s*(가|들어가)|how (do i |to )?(get|go)\b|way to/gi;
// "원숭이늪1", "원숭이 늪 I" and "monkey swamp 1" are one name.
const ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v'];
const mapKey = (s) => norm(s).replace(/([가-힣a-z])([1-5])(?!\d)/g, (_, c, n) => c + ROMAN[n]);
// "원수이늪1 어떻게가" (12/27 log: not found): the name without its number goes to the site's typo matcher, then the number picks
// the map. "원숭이의 늪지대" is how players say 원숭이 늪.
function mapByTypo(kb, q) {
  let w = String(q).replace(/^\S+에서\s+/, '').replace(MAP_GO, ' ').replace(/[?!.~]+/g, ' ').replace(/(가요|가나요|가야\S*|하나요|해요|알려\S*|맵|좀|\bto\b|\bthe\b|\bmap\b|\bi\b(?=\s+\w))/gi, ' ').trim();
  const num = (w.match(/([1-5])\s*(?:에|로|으로)?$/) || [])[1] || String(ROMAN.indexOf(((w.match(/\s(i{1,3}|iv|v)$/i) || [])[1] || '').toLowerCase()) || '');
  w = w.replace(/\s*[1-5]\s*(?:에|로|으로)?$/, '').replace(/\s(i{1,3}|iv|v)$/i, '').trim();
  if (norm(w).length < 3 || (kb.mobs || []).some((m) => [m.ko, m.en, ...(m.aka || [])].some((x) => norm(x) === norm(w)))) return null;
  kb._mapIndex ||= kb.maps.map((m) => indexEntry({ type: 'map', id: m.id, title: m.ko || m.en, names: [m.ko, m.en] }));
  for (const t of [w, w.replace(/의(?=\s|$)/g, '').replace(/(지대|지역)$/, '').trim()]) {
    // A few letters inside a long name prove nothing: the typed name covers most of the map's name (numbers aside).
    const hits = norm(t).length < 3 ? [] : searchEntries(kb._mapIndex, t).map((h) => kb.maps.find((m) => m.id === h.id))
      .filter((m) => [m.ko, m.en].some((n) => { const k = norm(String(n || '').replace(/\s(i{1,3}|iv|v)$/i, '')); return Math.abs(k.length - norm(t).length) <= Math.max(1, k.length * 0.3); }));
    if (hits.length) return hits.find((m) => num > 0 && mapKey(m.en).endsWith(ROMAN[num]) && new RegExp(`\\s${ROMAN[num]}$`, 'i').test(m.en)) || hits.sort((x, y) => x.id - y.id)[0];
  }
  return null;
}
export function mapAnswer(kb, p, ko, site = 'https://gms-hub.com') {
  if (!kb?.maps) return null;
  const q = mapKey(p.q || ''), names = [p.topic, p.topic_ko, p.topic_en, ...(p.keywords || [])].map(mapKey).filter(Boolean);
  const go = new RegExp(MAP_GO.source, 'i').test(p.q || '');
  const find = (ok, base) => {
    let hit = null, len = 0;
    for (const m of [...kb.maps].sort((x, y) => x.id - y.id)) for (const s of [m.ko, m.en, String(m.en || '').replace(/^the /i, '')]) {
      const n = mapKey(base ? String(s || '').replace(/\s(i{1,3}|iv|v)$/i, '') : s);
      if (n.length >= 3 && n.length > len && ok(n)) { hit = m; len = n.length; }
    }
    return hit;
  };
  // The asker's own letters first, whole, then without the number ("골렘의 사원"), then one slip; the model's guess last: it read
  // "원수이늪1" as "Swamp of Despair I".
  const hit = find((n) => q.includes(n)) || (go && (find((n) => n.length >= 4 && q.includes(n), true) || mapByTypo(kb, p.q))) || find((n) => names.includes(n));
  if (!hit) return null;
  const L = (pair) => (ko ? pair[0] : pair[1]), h = ko ? hit.hint?.ko : hit.hint?.en, base = `${site}/${ko ? 'ko' : 'en'}`;
  return { way: !!(go && hit.way), text: [`🗺️ **${ko ? hit.ko : hit.en}**${ko && hit.en ? ` (${hit.en})` : ''} · ${L(hit.r)} · ${ko ? '몬스터' : 'Monsters'} Lv ${hit.lv[0]}–${hit.lv[1]}`,
    // The way there from the game's own portals; a guide's sentence only when it is about this very map.
    hit.way ? `🚶 ${ko ? '가는 길' : 'Way there'}: ${ko ? hit.way.ko : hit.way.en}` : '',
    h && !(hit.way && go) ? `📍 ${h[2]}` : '',
    hit.mobs.length ? `👾 ${hit.mobs.map(L).join(' · ')}` : '',
    h ? `${ko ? '이어서 읽기' : 'Read more'}: <${base}${h[0]}>` : '',
    `${ko ? '맵 지도·몬스터' : 'Map and monsters'}: <${base}/maps/${hit.id}/>`].filter(Boolean).join('\n') };
}
export function kbRoute(kb, p, ko, list) {
  // A bare map name read as a training question with no level ("또 다른길", 12/22 answered "tell me your level"): the map card.
  if (kb && (MAP_ASK.test(p.q || '') || ['page', 'other'].includes(p.intent) || (p.intent === 'training' && !p.level))) { const m = mapAnswer(kb, p, ko); if (m) return { ok: true, parsed: p, text: m.text, way: m.way }; }
  if (p.intent === 'item') {
    const it = list && findItem(list, p);
    // Etc and Use items (실타래, 주문서) are asked for their price; gear gets its stats card.
    if (it && kb && it.cat === 'Equip') return { ok: true, parsed: p, text: itemInfo(kb, it, ko).text };
    if (it) return null;
  }
  // "전신 dex" read as a gear question without a class: the words name a scroll, so it is a price question.
  if (p.intent === 'gear' && !p.job && list) { const it = findItem(list, p); if (it && it.cat !== 'Equip') return null; }
  if (!kb) return { ok: true, parsed: p, text: OTHER(ko) };
  // "커파 하는 법" is read as a page question, but a quest guide named by those words answers it better.
  const a = (p.intent === 'page' || p.intent === 'other' ? kbAnswer(kb, { ...p, intent: 'quest', strict: p.intent === 'other' }, ko) : null) || kbAnswer(kb, p, ko) || (p.intent !== 'page' && p.intent !== 'other' ? kbAnswer(kb, { ...p, intent: 'page' }, ko) : null);
  if (a) return { ok: true, parsed: p, text: a.text };
  if (p.intent === 'other') return { ok: true, parsed: p, text: OTHER(ko) };
  // Nothing in the guides, but the words name an item ("실타래" read as a monster question, 12/15): answer its price.
  if (list && findItem(list, p)) return null;
  const what = p.topic || (ko ? p.topic_ko : p.topic_en) || p.item_query || '';
  return { error: 'item', parsed: p, text: ko ? `"${what}"에 맞는 답을 찾지 못했어요. 게임 속 이름으로 다시 물어봐 주세요.\n${OTHER(ko)}` : `Nothing found for "${what}". Try the in-game name.\n${OTHER(ko)}` };
}
const OTHER = (ko) => (ko ? '시세, 아이템, 몬스터, 퀘스트, 사냥터, 스킬트리처럼 글클메 질문에 답해요.\n예: "노목 공5 얼마?", "머쉬맘 어디 나와?", "클레릭 스킬트리", "35레벨 썬콜 사냥터"'
  : 'I answer prices, monsters, quests and training spots.\nTry "Work Gloves 5 attack price?", "where is Mushmom?", "level 35 ice mage training".');

// items(): [{ id, ko, en, cat }]
// The knowledge file is fetched from the site and kept for an hour (the local test server sets it from dist/).
let kbCache = null, kbAt = 0;
let kbLoad = async () => {
  if (kbCache && Date.now() - kbAt < 3600000) return kbCache;
  const r = await fetch('https://gms-hub.com/assets/ask-kb.json', { cf: { cacheTtl: 3600 } });
  if (!r.ok) throw new Error(`ask-kb ${r.status}`);
  kbCache = await r.json(); kbAt = Date.now();
  return kbCache;
};
export const setKbLoader = (fn) => { kbLoad = fn; };
// The local test server (scripts/ask-local.mjs) reads listings from the live worker instead of D1.
let listings = browseListings;
export const setListings = (fn) => { listings = fn; };
// Megaphones of the last two days that sell or buy one item, by its id or by the [name] the game puts in front (an item new
// in this patch has no id on older rows). Newest first.
let megas = async (env, item) => {
  if (!env.DB) return [];
  const like = `[${String(item.en).replace(/[\\%_]/g, '\\$&')}]%`;
  const { results } = await env.DB.prepare(`SELECT intent, price, seen_at AS seen, channel, nick FROM megaphones
    WHERE seen_at >= datetime('now', '-2 days') AND price > 0 AND intent IN ('sell', 'buy') AND (item = ? OR text LIKE ? ESCAPE '\\') ORDER BY id DESC LIMIT 200`).bind(item.id || -1, like).all();
  return results || [];
};
export const setMegas = (fn) => { megas = fn; };
// No shop listing for it (event items, things sold by shout only; 1/1 log: "러브레터 시세" said the name was unknown while 30
// megaphones a day sold it): what sellers and buyers call out. One price per caller, far-off ones dropped.
export function megaAnswer(item, rows, ko) {
  const side = (intent) => {
    const seen = new Set(), xs = rows.filter((r) => r.intent === intent && !seen.has(r.nick) && seen.add(r.nick));
    if (!xs.length) return null;
    const m = med(xs.map((r) => r.price)), ok = xs.filter((r) => r.price <= m * 4 && r.price >= m / 4), ps = ok.map((r) => r.price);
    // One caller alone is often a shout about something else ("[Small Firework] B> ... 1.9m").
    return ps.length >= 2 ? { mid: med(ps), min: Math.min(...ps), max: Math.max(...ps), n: ps.length, rows: ok } : null;
  };
  const sell = side('sell'); let buy = side('buy');
  if (sell && buy && buy.mid > sell.mid * 2) buy = null;
  if (!sell && !buy) return null;
  const name = ko ? item.ko || item.en : item.en, v = (x) => (ko ? man(x, ko) : nf(x));
  const line = (label, a) => `- ${label}: **${v(a.mid)}** (${a.min === a.max ? '' : `${v(a.min)}~${v(a.max)}, `}${ko ? `${a.n}명` : `${a.n} players`})`;
  const gear = item.cat === 'Equip' && !String(item.id).startsWith('17');
  const quick = sell?.n >= 3 && buy?.n >= 3 && buy.mid <= sell.mid ? [tidy(buy.mid), tidy(sell.mid)] : null;
  return [`🔎 **${name}**${ko && item.ko && item.en ? ` (${item.en})` : ''}`,
    ko ? '📣 최근 2일 고확에서 부른 가격' : '📣 Megaphone prices, last 2 days',
    sell ? line(ko ? '팔아요' : 'Selling', sell) : '', buy ? line(ko ? '사요' : 'Buying', buy) : '',
    gear ? (ko ? '⚠️ 장비라서 옵션에 따라 값이 크게 갈려요.' : '⚠️ It is gear: the price depends on its stats.') : '',
    quick && !gear ? (ko ? `💡 추천 판매가: 빨리 팔려면 **${v(quick[0])}**, 기다려도 되면 **${v(quick[1])}**` : `💡 List it for: **${v(quick[0])}** to sell fast, **${v(quick[1])}** if you can wait`) : '',
    ...(sell?.rows || []).slice(0, 2).map((r) => `- ${nf(r.price, ko)} ${ko ? '판매 고확' : 'selling'} · ${r.nick}${r.channel != null ? ` · CH ${r.channel}` : ''}`)].filter(Boolean).join('\n');
}
// "캐시무기" alone (1/1 log: answered with a sentence about effect settings): what it is, and what the most listed ones cost.
const CASH_KIND = [[/무기|weapon/i, '1702', '무기', 'weapons'], [/모자|hat/i, '1007', '모자', 'hats'], [/망토|cape/i, '1107', '망토', 'capes'], [/신발|shoe/i, '1077', '신발', 'shoes'],
  [/장갑|glove/i, '1087', '장갑', 'gloves'], [/옷|전신|의상|코디|overall|outfit|clothes/i, '1057', '한벌옷', 'overalls']];
const CASH_ASK = /^(?:캐시|캐쉬|cash)\s*(무기|모자|망토|신발|장갑|한벌옷|옷|전신|의상|코디|템|아이템|weapons?|hats?|capes?|shoes?|gloves?|overalls?|outfits?|clothes|items?)$/i;
export function cashKind(q) {
  const m = String(q).replace(/시세|가격|얼마\S*|추천\S*|종류|알려\S*|뭐\s*있\S*|뭐\S*|어디서|사\S*|\bprices?\b|\blist\b|\bhow much\b|\bare\b|\bis\b|\bthe\b|[?!.~]+/gi, ' ').replace(/\s+/g, ' ').trim().replace(/(은|는|이|가|을|를)$/, '').match(CASH_ASK);
  return m ? CASH_KIND.find(([re]) => re.test(m[1])) || ['', '', '아이템', 'items'] : null;
}
async function cashAnswer(env, list, kind, ko) {
  const [, prefix, k, e] = kind, base = `https://gms-hub.com/${ko ? 'ko' : 'en'}`;
  const ids = prefix ? list.filter((i) => String(i.id).startsWith(prefix)).map((i) => i.id) : [];
  const by = new Map();
  await Promise.all(Array.from({ length: Math.ceil(ids.length / 200) }, (_, i) => ids.slice(i * 200, i * 200 + 200)).map(async (part) => {
    const r = await listings(env, new URLSearchParams({ ids: part.join(','), state: 'all', days: '1', limit: '100' })).catch(() => null);
    for (const x of r?.rows || []) (by.get(x.item) || by.set(x.item, []).get(x.item)).push(x.price);
  }));
  const top = [...by].filter(([, ps]) => ps.length >= 3).sort((a, b) => b[1].length - a[1].length).slice(0, 5)
    .map(([id, ps]) => { const it = list.find((i) => i.id === Number(id)); return `- ${ko ? it.ko || it.en : it.en}: **${ko ? man(med(ps), ko) : nf(med(ps))}**`; });
  return [ko ? `🎭 **캐시 ${k}**${prefix === '1702' ? '는 들고 있는 무기의 겉모습만 바꿔요. 공격력은 원래 무기 그대로예요.' : `${/[가-힣]/.test(k) && (k.charCodeAt(k.length - 1) - 0xac00) % 28 ? '은' : '는'} 겉모습만 바꾸는 꾸미기 아이템이에요.`}`
    : `🎭 **Cash ${e}** only change how you look${prefix === '1702' ? '; attack stays that of the weapon you wear' : ''}.`,
    top.length ? (ko ? '🏷️ 오늘 자유시장에 많이 나온 것:' : '🏷️ Most listed in the Free Market today:') : '', ...top,
    ko ? `이름을 말하면 그 아이템 시세를 알려 줘요. 캐시 아이템 매물: <${base}/tools/market/?cat=cash>` : `Ask with a name for its price. Cash item listings: <${base}/tools/market/?cat=cash>`].filter(Boolean).join('\n');
}
const PRICE_WORDS = /^(시세|가격|얼마|매물|시장|price[s]?|cost|market|value|제니스|zenith|윈디아|windia|서버|server|월드|world)$/i;
const PRICE_ASK = /시세|가격|얼마|매물|price|cost|worth/i;
const ZENITH = /제니스|zenith/i;
const zenithText = (ko, price) => (ko
  ? [price ? '💱 GMS Hub 시세·매물·고확은 **윈디아** 월드 기준이에요. **제니스** 시세는 아직 모으지 않아요.' : '🌐 **제니스**는 11월 18일에 새로 열린 두 번째 월드예요. 공식 채널은 10개예요.',
    price ? '윈디아 시세를 참고하려면 아이템 이름으로 물어봐 주세요. 예: 노가다 목장갑 공5 얼마?' : 'GMS Hub 시세·매물·고확은 윈디아 기준이고, 제니스 시세는 아직 모으지 않아요.',
    '두 월드를 합친 캐릭터 수: <https://gms-hub.com/ko/population/>']
  : [price ? '💱 GMS Hub prices, listings and megaphones are from the **Windia** world. **Zenith** prices are not collected yet.' : '🌐 **Zenith** is the second world, opened on November 18 with 10 official channels.',
    price ? 'For Windia prices, ask with an item name, e.g. "Work Gloves 5 attack price?"' : 'GMS Hub prices, listings and megaphones are from Windia; Zenith prices are not collected yet.',
    'Characters in both worlds: <https://gms-hub.com/en/population/>']).join('\n');
// "이 사이트에서 취급하는 물품은 다 윈디아 써버 꺼야?", "시세 어느 서버 기준이야?" (12/27 log: not found).
const siteWorld = (q) => (/윈디아|windia|제니스|zenith/i.test(q) && /사이트|취급|gms\s?hub|\bsite\b/i.test(q))
  || (/[서써]버|월드|\bserver|\bworld/i.test(q) && /어느|어떤|무슨|which|what/i.test(q) && /사이트|취급|시세|매물|가격|\bsite\b|price|listing/i.test(q));
// "스틸슬레인 드랍확률" (12/27 log) got only the monsters: say first that the game does not publish the rate.
const DROP_RATE = /(드[랍롭]|떨[어구궈]\S*|나올|나오는)\s*(확률|률|율)|확률.{0,8}(드[랍롭]|떨[어구궈])|drop\s*(rate|chance|odds)/i;
const rateNote = (ko) => (ko
  ? '🎲 드랍 확률은 게임에서 공개하지 않아요. 몇 마리 잡아야 나올지는 여기서 계산해요: <https://gms-hub.com/ko/tools/drop-rate/>'
  : '🎲 The game does not publish drop rates. Work out how many kills a drop takes here: <https://gms-hub.com/en/tools/drop-rate/>');
export async function askPrice(env, q, lang, items, call, prev = null) {
  const out = await answerQuestion(env, q, lang, items, call, prev);
  return out.ok && DROP_RATE.test(String(q || '')) && !/계산|calculat/i.test(q) && !/공개하지 않|나오지 않아요|not publish|not available/i.test(out.text) ? { ...out, text: `${rateNote(lang !== 'en')}\n${out.text}` } : out;
}
async function answerQuestion(env, q, lang, items, call, prev) {
  const ko = lang !== 'en';
  q = String(q || '').trim().slice(0, 200);
  if (q.length < 2) return { error: 'empty' };
  if (!env.GEMINI_KEY) return { error: 'off' };
  call ||= relayFetch(env);
  const p = await parseQuestion(env, q, call, prev);
  if (!p) return { error: 'busy', text: ko ? '지금은 질문을 읽지 못했어요. 잠시 뒤 다시 물어봐 주세요.' : 'Could not read the question right now. Try again shortly.' };
  // From here on a follow-up is its full question: every rule, search and the writer read that, not the bare "거기 어떻게 가?".
  const typed = q;
  if (prev && p.standalone) q = p.standalone;
  p.q = q;
  // Pages outside the site: that page was removed on 12/08 (12/22 log: asked where to click for wikis, DC and the official site).
  if (/타\s?사이트|다른\s?사이트|외부\s?사이트|공식\s?(홈페이지|홈피|사이트)|official (web)?site/i.test(q)) return { ok: true, parsed: p, text: ko
    ? '다른 사이트로 가는 메뉴는 지금 없어요. 공식 홈페이지는 검색창에 "MapleStory Classic World"를 치면 나와요.\n공식 공지는 GMS Hub 홈의 게임 공지에서 한국어로 볼 수 있어요: <https://gms-hub.com/ko/>'
    : 'There is no menu for other sites right now. Search "MapleStory Classic World" for the official site.\nOfficial notices are on the GMS Hub home page: <https://gms-hub.com/en/>' };
  // Zenith (the second world, opened 11/18): the site's prices, listings and megaphones are Windia only (12/22 log:
  // "제니스" and "제니스서버 시세" got a Forgotten Hollow notice and a quest).
  if (siteWorld(typed) || siteWorld(q)) return { ok: true, parsed: p, text: zenithText(ko, true) };
  const zenith = ZENITH.test(q);
  if (zenith && !p.item_query && !p.item_ko && !p.item_en) return { ok: true, parsed: p, text: zenithText(ko, p.intent === 'price' || PRICE_ASK.test(q)) };
  // Everything but a price: the rule-based answer, then the model rewrites it with the site's passages (ask-rag.js).
  // A small-talk question with no matching passage keeps the short "what I answer" note.
  const rag = async (rule) => {
    const g = await ragAnswer({ q, p, ko, call, models: MODELS, rule: rule?.ok ? rule.text : null }).catch(() => null);
    return g && !g.none ? { ok: true, parsed: p, text: g.text, rag: true } : g?.none && !rule?.ok ? { error: 'item', parsed: p, text: g.text, rag: true } : null;
  };
  // An item's exact name as the whole question is that item's price, whatever the model made of it (12/22: "rower", a level 50
  // crossbow, was taken for small talk; "earring crit damage" for a page question).
  const kb0 = await kbLoad().catch(() => null);
  const cash = cashKind(typed) || cashKind(q);
  if (cash) return { ok: true, parsed: p, text: await cashAnswer(env, await items(), cash, ko) };
  const bare = bareItem(await items(), typed, kb0) || bareItem(await items(), q, kb0) || spelledItem(await items(), typed) || (p.intent === 'other' ? looseItem(await items(), typed, kb0) : null);
  if (bare) Object.assign(p, { intent: 'price', item_query: null, item_ko: bare.ko || null, item_en: bare.en, gear_type: null });
  // "일비 어디서 구해?": who drops it comes first, not its price (gear keeps its own card, which names the droppers).
  if (p.intent === 'item' && /구해|구하|얻|떨[어구궈]|드[랍롭]|where.*(get|find|farm)|drops?\b/i.test(q)) {
    const it = findItem(await items(), p);
    const d = it && it.cat !== 'Equip' && kb0 && kbAnswer(kb0, { ...p, intent: 'monster', topic: null, topic_ko: null, topic_en: null, item_ko: it.ko, item_en: it.en, q: `${it.ko || it.en} ${ko ? '누가 떨궈' : 'who drops'}` }, ko);
    if (d && /떨구는 몬스터|Monsters that drop/.test(d.text)) return { ok: true, parsed: { ...p, item_ko: it.ko, item_en: it.en }, text: d.text + await sellNote(env, it, p, ko) + (ko ? `\n💰 파는 곳과 시세: <https://gms-hub.com/ko/tools/market/?item=${it.id}>` : `\n💰 Shops and prices: <https://gms-hub.com/en/tools/market/?item=${it.id}>`) };
  }
  if (p.intent !== 'price') {
    const r = kbRoute(await kbLoad().catch(() => null), p, ko, await items());
    if (r) {
      // Two entrances in a row became "this one or that one" when the model reworded them (12/27): a way there is sent as written.
      if (r.way) return { ok: true, parsed: p, text: r.text };
      const out = (p.intent === 'other' && r.text === OTHER(ko) ? null : await rag(r)) || r;
      const names = [p.item_ko, p.item_en].filter(Boolean).map(norm);
      const it = out.ok && names.length && ['item', 'gear', 'monster'].includes(p.intent) ? (await items()).find((i) => names.includes(norm(i.ko)) || names.includes(norm(i.en))) : null;
      return it ? { ...out, text: out.text + await sellNote(env, it, p, ko) } : out;
    }
  }
  const list = await items();
  let item = findItem(list, p);
  // A follow-up that names a new item ("+4 slain" after a claw question, 12/15) can lose it in the merge: read it fresh.
  if (!item && prev) {
    const fresh = await parseQuestion(env, typed, call, null);
    if (fresh) { fresh.q = typed; const it = findItem(list, fresh); if (it || fresh.gear_type) { Object.assign(p, fresh); item = it; } }
  }
  // "level 40 claw with 7 passes of 60% attack": no item name, a kind and a level. Each item of that kind and level, priced.
  if (!item && p.gear_type && p.level) {
    const kb = await kbLoad().catch(() => null);
    const r = kb && await gearTypeAnswer(env, kb, p, ko);
    if (r) return r;
  }
  // A price question with no item name may still be a monster, quest or page question ("타우로마시스 드랍" read as price).
  // The price words themselves never pick a guide: "제니스서버 시세" (12/22) became keyword "price" and answered the quest
  // "The Price of Information".
  const named = (p.keywords || []).filter((k) => !PRICE_WORDS.test(String(k).trim()));
  if (!item && p.intent === 'price' && named.length) {
    const kb = await kbLoad().catch(() => null);
    const pp = { ...p, keywords: named };
    const a = kb && (kbAnswer(kb, { ...pp, intent: 'monster' }, ko) || kbAnswer(kb, { ...pp, intent: 'quest' }, ko));
    // An unknown item in a price question stays "item not found" (no guessing from pages); a monster or quest answer is reworded.
    if (a) return (await rag({ ok: true, text: a.text })) || { ok: true, parsed: p, text: a.text };
  }
  // A name our item list does not have yet (items of a patch that just landed) can still be on sale by megaphone.
  if (!item && p.intent === 'price') {
    for (const en of new Set([p.item_en, typed, p.item_query].filter((n) => n && /^[\x20-\x7e]{4,40}$/.test(n)).map((n) => n.trim()))) {
      const t = megaAnswer({ id: 0, en }, await megas(env, { id: 0, en }).catch(() => []), ko);
      if (t) return { ok: true, parsed: p, text: t };
    }
  }
  if (!item) return { error: 'item', parsed: p, text: ko ? `아이템 이름을 못 찾았어요${p.item_ko ? ` (${p.item_ko})` : ''}. 게임 속 정식 이름으로 다시 물어봐 주세요. 예: 노가다 목장갑 공5 얼마?` : `Could not find that item${p.item_en ? ` (${p.item_en})` : ''}. Ask with the in-game name, e.g. "Work Gloves 5 attack price?"` };
  const res = await listings(env, new URLSearchParams({ item: String(item.id), state: 'all', days: '30', limit: '100' }));
  // The newest 100 of a busy item cover a few hours and can miss the cheap plain copies (노작 노목 2,000 among 크리+1 at
  // 115만, owner 2026-12-15): a clean question also reads the 100 cheapest of the last 7 days.
  let rows = res.rows || [];
  if (p.clean === true) rows = await withCheap(env, item, rows);
  rows = await withRare(env, item, rows, p);
  // "인트 16 가운" (12/27 log) names no colour, and robes come in two: the colour with the closest listing leads, the rest follow.
  const colours = [];
  for (const s of colourSiblings(list, item, q)) {
    const r = await listings(env, new URLSearchParams({ item: String(s.id), state: 'all', days: '30', limit: '100' })).catch(() => ({ rows: [] }));
    const rs = await withRare(env, s, r.rows || [], p);
    if (rs.length) colours.push({ item: s, rows: rs, off: rollGap(rs, p) });
  }
  if (colours.length) {
    colours.push({ item, rows, off: rollGap(rows, p) });
    colours.sort((x, y) => x.off - y.off);
    ({ item, rows } = colours.shift());
  }
  const about = item.cat === 'Equip' ? null : await passageNamed([item.ko, item.en], ko).catch(() => null);
  const aboutText = about ? `\n📌 ${about.text}\n${ko ? '자세히' : 'Details'}: <${about.url}>` : '';
  if (!rows.length) {
    const t = megaAnswer(item, await megas(env, item).catch(() => []), ko);
    if (t || aboutText) return { ok: true, parsed: p, item: { id: item.id, ko: item.ko, en: item.en }, text: (t || `🔎 **${ko ? item.ko || item.en : item.en}**\n${ko ? '최근 30일 동안 자유시장 매물이 없어요.' : 'No Free Market listings in the last 30 days.'}`) + aboutText };
  }
  // "장갑 공격력 주문서 10퍼 퀘스트" (12/16, answered with the scroll's price): the quests that give or need that item.
  if (/퀘스트|퀘(?![가-힣])|quest/i.test(q)) {
    const kb = await kbLoad().catch(() => null);
    const qa = kb && kbAnswer(kb, { ...p, intent: 'quest', q: item.ko || item.en, topic: null, topic_ko: null, topic_en: null, keywords: [item.en, item.ko].filter(Boolean) }, ko);
    if (qa && /퀘스트 아이템|quest item|주는 퀘스트|모아 오는 퀘스트|give it|ask for it/.test(qa.text)) return (await rag({ ok: true, text: qa.text })) || { ok: true, parsed: p, text: qa.text };
  }
  // "100만 이하로 팔고 있는 곳" (12/16): only listings at or under the ceiling, still for sale.
  let capNote = '';
  if (p.max_price) {
    const under = rows.filter((r) => !r.sold && r.price <= p.max_price);
    if (under.length) rows = under;
    else capNote = ko ? `\n⚠️ ${man(p.max_price, ko)} 이하로 파는 매물은 지금 없어요. 위는 조건에 가장 가까운 매물이에요.` : `\n⚠️ Nothing listed at or under ${nf(p.max_price)} right now; above are the closest listings.`;
  }
  const a = await cleanPrice(env, item, rows, p, priceAnswer(rows, p));
  if (prev && !capNote && /더\s?(싼|싸|저렴)|cheaper/i.test(q) && a?.ask) capNote = ko ? '\n👉 지금 파는 것 중에서는 맨 위 매물이 가장 싸요.' : '\n👉 The first listing above is the cheapest one on sale now.';
  const link = `https://gms-hub.com/${ko ? 'ko' : 'en'}/tools/market/?item=${item.id}`;
  // A scroll named without its grade ("전신 dex", 12/15 answered only 하급): the other grades' prices too.
  let grades = '';
  const stem = /scroll/i.test(item.en || '') && !/\d\s*(%|퍼)|하급|중급|상급|혼돈|lesser|intermediate|advanced|chaos/i.test(q) ? String(item.en).split(':')[0] : '';
  if (stem) {
    const sib = list.filter((i) => i.id !== item.id && String(i.en || '').split(':')[0] === stem).slice(0, 3);
    const parts = [];
    for (const s of sib) {
      const r = await listings(env, new URLSearchParams({ item: String(s.id), state: 'all', days: '30', limit: '60' })).catch(() => ({ rows: [] }));
      const pa = plainAnswer(r.rows || []), m = pa && (pa.sold || pa.ask);
      parts.push(`${(ko ? s.ko || s.en : s.en).split(/[:：]\s*/).pop()} ${m ? man(m.mid, ko) : (ko ? '매물 없음' : 'no listings')}`);
    }
    if (parts.length) grades = `\n📜 ${ko ? '다른 등급' : 'Other grades'}: ${parts.join(' · ')}`;
  }
  const worldNote = zenith ? `\n${ko ? '⚠️ 위 시세는 윈디아 월드 기준이에요. 제니스 시세는 아직 모으지 않아요.' : '⚠️ These prices are from Windia. Zenith prices are not collected yet.'}` : /윈디아|windia/i.test(q) ? `\n${ko ? '🌐 모두 윈디아 월드 매물이에요.' : '🌐 All of these are Windia listings.'}` : '';
  const other = colours.map((c) => {
    const x = priceAnswer(c.rows, p), m = x && (x.sold || x.ask), k = Object.keys(p.stats)[0];
    const near = k && x?.rows?.[0] && !x.exact ? ` (${ko ? KO_STAT[k] || k : STAT_EN[k] || k} ${x.rows[0].stats?.[k] || 0})` : '';
    return m ? `${ko ? c.item.ko : c.item.en} ${near ? man(x.rows[0].price, ko) + near : man(m.mid, ko)}` : '';
  }).filter(Boolean);
  const colourNote = other.length ? `\n🎨 ${ko ? '다른 색' : 'Other colours'}: ${other.join(' · ')}` : '';
  return { ok: true, parsed: p, item: { id: item.id, ko: item.ko, en: item.en }, answer: a, text: answerText(item, p, a, ko, link) + capNote + grades + colourNote + worldNote + aboutText };
}

// A strong roll ("인트 16") is rare: the newest 100 of a busy item miss it, so listings from just below that value up are read too.
async function withRare(env, item, rows, p) {
  const [k, v] = Object.entries(p.stats || {})[0] || [];
  if (!k || !(v >= 5) || rows.length < 100 || rows.filter((r) => r.opts?.stats?.[k] === v).length >= 3) return rows;
  const more = await listings(env, new URLSearchParams({ item: String(item.id), state: 'all', days: '30', limit: '100', gte: `${k}:${Math.max(1, v - 3)}` })).catch(() => ({ rows: [] }));
  const seen = new Set(rows.map((r) => r.id));
  return [...rows, ...(more.rows || []).filter((r) => !seen.has(r.id))];
}
const rollGap = (rows, p) => { const e = Object.entries(p.stats || {}); return Math.min(...rows.filter((r) => r.opts).map((r) => e.reduce((s, [k, v]) => s + Math.abs((r.opts.stats?.[k] || 0) - v), 0)), Infinity); };
// Same gear in other colours, when the question names no colour (up to 4). "빨가운" and "파가운" name one.
const COLOUR_KO = /^(빨간색?|파란색?|푸른색|붉은색|초록색?|녹색|노란색?|검은색?|검정색?|흰색?|하얀색?|갈색|회색|보라색|분홍색|주황색|하늘색|연두색|남색|은색)\s+/;
const COLOUR_IN = /빨|파란|파랑|파랭|푸른|붉은|초록|녹색|노란|노랑|검은|검정|흰|하얀|갈색|회색|보라|분홍|주황|하늘색|연두|남색|은색|\b(red|blue|green|yellow|black|white|brown|gr[ae]y|purple|pink|orange|navy|silver)\b/i;
export function colourSiblings(list, item, q) {
  if (item.cat !== 'Equip' || !COLOUR_KO.test(item.ko || '') || COLOUR_IN.test(q)) return [];
  const stem = item.ko.replace(COLOUR_KO, '');
  if (new RegExp(`(파|노|검|초|흰|갈|회)${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*')}`).test(q)) return [];
  return list.filter((i) => i.id !== item.id && i.cat === 'Equip' && i.sub === item.sub && COLOUR_KO.test(i.ko || '') && i.ko.replace(COLOUR_KO, '') === stem).slice(0, 4);
}
async function withCheap(env, item, rows) {
  const cheap = await listings(env, new URLSearchParams({ item: String(item.id), state: 'all', days: '7', limit: '100', sort: 'price' })).catch(() => ({ rows: [] }));
  const seen = new Set(rows.map((r) => r.id));
  return [...rows, ...(cheap.rows || []).filter((r) => !seen.has(r.id))];
}
// A bare gear name: its clean copies, read the way "노작" questions read them (12/23: 공0 said 80만 while clean Work Gloves
// sold for 1,220, because the newest 100 listings held only bonus copies).
async function cleanPrice(env, item, rows, p, a) {
  if (!a?.auto || p.max_price) return a;
  const c = priceAnswer(await withCheap(env, item, rows), { ...p, clean: true });
  if (c && !c.plain && c.exact && (c.sold || c.ask)) a.clean = { mid: (c.sold || c.ask).mid, sell: c.sell };
  return a;
}

// The recommended price under an answer that is about the item, not its price. Never costs the answer itself.
async function sellNote(env, item, p, ko) {
  if (!item) return '';
  const res = await listings(env, new URLSearchParams({ item: String(item.id), state: 'all', days: '30', limit: '100' })).catch(() => null);
  const a = res?.rows?.length ? await cleanPrice(env, item, res.rows, p, priceAnswer(res.rows, p)) : null;
  const t = a && !(a.plain && item.cat === 'Equip') ? sellText(a, ko) : '';
  return t ? `\n${t}` : '';
}

// Items of one kind at one required level (kb.gear rows: [id, ko, en, sub, lv, job, inc, slots, median, source]), up to
// three with listings, each priced with the asked scrolls.
async function gearTypeAnswer(env, kb, p, ko) {
  const subs = GEAR_TYPES[p.gear_type] || [];
  const kind = kb.gear.filter((g) => subs.includes(g[3]));
  if (!kind.length) return null;
  const lv = kind.some((g) => g[4] === p.level) ? p.level : kind.map((g) => g[4]).filter((v) => v <= p.level).sort((a, b) => b - a)[0];
  const pick = kind.filter((g) => g[4] === lv).sort((a, b) => (b[8] ? 1 : 0) - (a[8] ? 1 : 0)).slice(0, 3);
  if (!pick.length) return null;
  const base = `https://gms-hub.com/${ko ? 'ko' : 'en'}`;
  const GEAR_KO = { claw: '아대', dagger: '단검', bow: '활', crossbow: '석궁', wand: '완드', staff: '스태프', spear: '창', polearm: '폴암', '1h-sword': '한손검', '2h-sword': '두손검',
    '1h-axe': '한손도끼', '2h-axe': '두손도끼', '1h-blunt': '한손둔기', '2h-blunt': '두손둔기', shield: '방패', hat: '모자', top: '상의', bottom: '하의', overall: '한벌옷', shoes: '신발', glove: '장갑', cape: '망토', earrings: '귀고리' };
  const want = [p.successes !== null ? (ko ? `${p.successes}작` : `+${p.successes}`) : '', ...Object.entries(p.stats).map(([k, v]) => (ko ? `${KO_STAT[k] || k}${v}` : `${STAT_EN[k] || k} ${v}`)), p.clean ? (ko ? '노작' : 'clean') : ''].filter(Boolean).join(' · ');
  const lines = [ko ? `🔎 **${lv}레벨 ${GEAR_KO[p.gear_type] || p.gear_type}**${want ? ` · ${want}` : ''} · ${pick.length}종${lv !== p.level ? ` (${p.level}레벨 장비는 없어서 ${lv}레벨로 봤어요)` : ''}`
    : `🔎 **Level ${lv} ${p.gear_type}**${want ? ` · ${want}` : ''} · ${pick.length} items${lv !== p.level ? ` (none at level ${p.level}; showing level ${lv})` : ''}`];
  for (const g of pick) {
    const res = await listings(env, new URLSearchParams({ item: String(g[0]), state: 'all', days: '30', limit: '100' })).catch(() => ({ rows: [] }));
    const a = (res.rows || []).length ? priceAnswer(res.rows, p) : null;
    const mid = a && (a.sold || a.ask);
    lines.push(`- **${ko ? g[1] : g[2]}**: ${mid ? `${a.sold ? (ko ? '팔린 가격' : 'sold') : (ko ? '판매 중' : 'asking')} ${man(mid.mid, ko)} (${mid.n}${ko ? '건' : ''})${a.exact ? '' : (ko ? ' · 가장 가까운 옵션' : ' · closest options')}` : (ko ? '최근 30일 매물 없음' : 'no listings in 30 days')} · <${base}/tools/market/?item=${g[0]}>`);
  }
  return { ok: true, parsed: p, text: lines.join('\n') };
}

export async function handleAskPrice(req, env, cors, items, readSession) {
  const headers = { ...cors, 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
  const out = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  // Guests ask too (2 a day by IP hash); a login gives 5, Plus 50.
  const s = await readSession(env.DISCORD_CLIENT_SECRET, (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')).catch(() => null);
  // Local test only (wrangler dev --var DEV_ASK_USER:…): the deployed worker never has this variable.
  if (!s?.u && env.DEV_ASK_USER && new URL(req.url).hostname === 'localhost') return handleAs(env.DEV_ASK_USER);
  if (!s?.u) return handleAs(await guestId(req, env.DISCORD_CLIENT_SECRET || 'gms'));
  return handleAs(s.u);
  async function handleAs(u) {
    if (req.method === 'GET') return out({ allowance: await askAllowance(env, u) });
    if (req.method !== 'POST') return out({ error: 'method' }, 405);
    const b = await req.json().catch(() => null);
    // A follow-up sends back the query the last answer was based on; it is cleaned like any model output.
    const prev = cleanPrev(b?.prev);
    const r = await askForUser(env, u, b?.q, b?.lang, items, prev);
    return out(r, r.error === 'empty' ? 400 : r.error === 'quota' ? 429 : 200);
  }
}
