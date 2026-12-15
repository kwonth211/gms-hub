// "이 옵션 얼마예요?" (owner 2026-12-15: "LLM 써서 옵션 얼마에요? 물어보면 답할 수 있게 디코·웹 연동"). A free Gemini key
// (GEMINI_KEY, project gmshub-ask on the free tier: 500 a day per model) only turns the question into a small JSON query;
// every price in the answer comes from our listings (30 days, read options). Unknown names are said plainly, never guessed.
//   POST /ask-price { q, lang } -> { ok, text, item, exact, near, sold, ask, groups, rows } | { error }
//   Discord: /옵션시세 질문:<text> (discord-bot.js)
import { browseListings } from './market-browser.js';

const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
const STATS = ['STR', 'DEX', 'INT', 'LUK', 'PAD', 'MAD', 'PDD', 'MDD', 'MHP', 'MMP', 'ACC', 'EVA', 'Speed', 'Jump'];
const KO_STAT = { STR: '힘', DEX: '덱', INT: '인트', LUK: '럭', PAD: '공', MAD: '마', PDD: '물방', MDD: '마방', MHP: 'HP', MMP: 'MP', ACC: '명중', EVA: '회피', Speed: '이속', Jump: '점프' };
export const PROMPT = `Output one JSON object only, nothing else. Parse this MapleStory Classic (GMS) Free Market price question.
Schema: {"item_ko":str|null,"item_en":str|null,"stats":{STAT:int},"focus":[STAT],"successes":int|null,"slots_left":int|null,"clean":bool|null}
"stats" = stat values the asker states with a number (노목 공5 -> {"PAD":5}). "focus" = stats named without a number, or the stat their scrolls raise.
A stat followed by % (덱10%, 공60%, 이속 10%) names the SCROLL used, not a stat value: put that stat in focus, never in stats.
STAT keys: STR DEX INT LUK PAD MAD PDD MDD MHP MMP ACC EVA Speed Jump.
Korean slang: N작 or N상 = N scroll successes ("2상" -> successes 2, "냄뚜 2상" -> 냄비 뚜껑 with successes 2), 업횟 N = N slots left, 초벌/노작 = clean (no scroll used), 떡작 = heavily scrolled, 정옵 = average base stats,
공 = PAD, 마/마력 = MAD, 덱 = DEX, 힘 = STR, 럭 = LUK, 인 = INT, 이속 = Speed, 점프 = Jump, 명중 = ACC, 회피 = EVA.
Item nicknames: 노목 = 노가다 목장갑 (Work Gloves), 냄뚜 = 냄비 뚜껑. Give item_ko as the full Korean in-game name and item_en as the GMS English name if you know it; null when you do not know the item.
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

const memo = new Map();
export async function parseQuestion(env, q, call = relayFetch(env)) {
  const key = q.toLowerCase().replace(/\s+/g, ' ').trim();
  if (memo.has(key)) return memo.get(key);
  for (const model of MODELS) {
    const r = await call(model, { contents: [{ parts: [{ text: PROMPT + q }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: 300 } }).catch(() => null);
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
  for (const [k, v] of Object.entries(raw.stats || {})) if (STATS.includes(k) && int(v, -99, 5000) !== null) stats[k] = v;
  return {
    item_ko: typeof raw.item_ko === 'string' ? raw.item_ko.slice(0, 40) : null,
    item_en: typeof raw.item_en === 'string' ? raw.item_en.slice(0, 60) : null,
    stats, focus: (Array.isArray(raw.focus) ? raw.focus : []).filter((k) => STATS.includes(k) && !(k in stats)).slice(0, 3),
    successes: int(raw.successes, 0, 20), slots_left: int(raw.slots_left, 0, 20), clean: typeof raw.clean === 'boolean' ? raw.clean : null,
  };
}

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');
// items: [{ id, ko, en, cat }]. Partial names only when most of the name matches (Maple Sword never becomes plain Sword).
export function findItem(items, p) {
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
export function priceAnswer(rows, p) {
  rows = rows.filter((r) => r.opts);
  if (!rows.length) return null;
  const clean = rows.filter((r) => r.opts.clean).map((r) => r.opts.stats || {});
  const base = Object.fromEntries(STATS.map((k) => [k, clean.length ? med(clean.map((c) => c[k] || 0)) : 0]));
  const stat = (r, k) => (r.opts.stats || {})[k] || 0;
  let pool = rows;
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
  let near = scored.filter((x) => x.s <= best + 2).map((x) => x.r);
  // Joke asks (over 4x the middle asking price) stay out of every number.
  const asks = near.filter((r) => !r.sold).map((r) => r.price);
  if (asks.length >= 3) { const m = med(asks); near = near.filter((r) => r.sold || r.price <= m * 4); }
  const sold = near.filter((r) => r.sold).map((r) => r.price);
  const ask = near.filter((r) => !r.sold).map((r) => r.price);
  const k = [...Object.keys(p.stats), ...p.focus][0];
  const groups = {};
  if (k) for (const r of near) (groups[stat(r, k)] ||= []).push(r.price);
  return {
    exact: best <= 0.5, total: rows.length, near: near.length, key: k || null,
    sold: sold.length ? { min: Math.min(...sold), max: Math.max(...sold), mid: med(sold), n: sold.length } : null,
    ask: ask.length ? { min: Math.min(...ask), max: Math.max(...ask), mid: med(ask), n: ask.length } : null,
    groups: Object.keys(groups).length > 1 ? Object.entries(groups).map(([v, ps]) => ({ v: Number(v), mid: med(ps), n: ps.length })).sort((a, b) => a.v - b.v) : [],
    rows: [...near].sort((a, b) => a.price - b.price).slice(0, 5).map((r) => ({ price: r.price, sold: !!r.sold, stats: r.opts.stats || {}, ups: r.opts.ups || 0, slots: r.opts.slots ?? null, seen: r.seen })),
  };
}

const nf = (n, ko) => Number(n).toLocaleString(ko ? 'ko-KR' : 'en-US');
const man = (n, ko) => (ko && n >= 10000 ? `${(Math.round(n / 1000) / 10).toLocaleString('ko-KR')}만` : nf(n, ko));
export function answerText(item, p, a, ko = true, link = '') {
  const name = ko ? item.ko : item.en;
  const want = [...Object.entries(p.stats).map(([k, v]) => `${ko ? KO_STAT[k] : k} ${v}`), ...p.focus.map((k) => (ko ? `${KO_STAT[k]} 주문서` : `${k} scrolls`)),
    p.successes !== null ? (ko ? `${p.successes}작` : `${p.successes} passes`) : '', p.slots_left !== null ? (ko ? `업횟 ${p.slots_left}` : `${p.slots_left} slots left`) : '',
    p.clean ? (ko ? '노작' : 'clean') : ''].filter(Boolean).join(' · ');
  if (!a) return ko ? `**${name}**: 최근 30일 동안 옵션이 읽힌 매물이 없어요.` : `**${name}**: no listings with read options in the last 30 days.`;
  const lines = [ko ? `🔎 **${name}**${want ? ` · ${want}` : ''}` : `🔎 **${name}**${want ? ` · ${want}` : ''}`];
  lines.push(a.exact ? (ko ? `같은 옵션 매물 ${a.near}개를 찾았어요.` : `${a.near} listings with the same options.`)
    : (ko ? `똑같은 옵션은 없어서 가장 가까운 매물 ${a.near}개로 봤어요.` : `No exact match; the ${a.near} closest listings.`));
  if (a.sold) lines.push(ko ? `💰 팔린 가격: **${man(a.sold.mid, ko)}** (${man(a.sold.min, ko)}~${man(a.sold.max, ko)}, ${a.sold.n}건)` : `💰 Sold: **${nf(a.sold.mid)}** (${nf(a.sold.min)}–${nf(a.sold.max)}, ${a.sold.n})`);
  if (a.ask) lines.push(ko ? `🏷️ 판매 중: **${man(a.ask.mid, ko)}** (${man(a.ask.min, ko)}~${man(a.ask.max, ko)}, ${a.ask.n}건)` : `🏷️ Asking: **${nf(a.ask.mid)}** (${nf(a.ask.min)}–${nf(a.ask.max)}, ${a.ask.n})`);
  if (a.groups.length) lines.push((ko ? `${KO_STAT[a.key]} 값별: ` : `By ${a.key}: `) + a.groups.map((g) => `${ko ? KO_STAT[a.key] : a.key}${g.v} ${man(g.mid, ko)}`).join(' · '));
  for (const r of a.rows.slice(0, 3)) {
    const st = Object.entries(r.stats).filter(([k]) => k === a.key).map(([k, v]) => `${ko ? KO_STAT[k] : k}${v}`).join(' ');
    lines.push(`- ${nf(r.price, ko)} ${r.sold ? (ko ? '팔림' : 'sold') : (ko ? '판매 중' : 'listed')} · ${[st, ko ? `${r.ups}작` : `${r.ups} passes`, r.slots != null ? (ko ? `업횟${r.slots}` : `${r.slots} slots`) : ''].filter(Boolean).join(' ')}`);
  }
  if (link) lines.push(ko ? `전체 매물: <${link}>` : `All listings: <${link}>`);
  return lines.join('\n');
}

const hits = new Map();
function limited(ip) {
  // Until the owner sets per-plan counts: 10 a day per address (the free key gives 1,000 a day over two models).
  const now = Date.now(), list = (hits.get(ip) || []).filter((t) => now - t < 86400000);
  if (list.length >= 10) return true;
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return false;
}

// items(): [{ id, ko, en, cat }]
export async function askPrice(env, q, lang, items, call) {
  const ko = lang !== 'en';
  q = String(q || '').trim().slice(0, 200);
  if (q.length < 2) return { error: 'empty' };
  if (!env.GEMINI_KEY) return { error: 'off' };
  const p = await parseQuestion(env, q, call);
  if (!p) return { error: 'busy', text: ko ? '지금은 질문을 읽지 못했어요. 잠시 뒤 다시 물어봐 주세요.' : 'Could not read the question right now. Try again shortly.' };
  const list = await items();
  const item = findItem(list, p);
  if (!item) return { error: 'item', parsed: p, text: ko ? `아이템 이름을 못 찾았어요${p.item_ko ? ` (${p.item_ko})` : ''}. 게임 속 정식 이름으로 다시 물어봐 주세요. 예: 노가다 목장갑 공5 얼마?` : `Could not find that item${p.item_en ? ` (${p.item_en})` : ''}. Ask with the in-game name, e.g. "Work Gloves 5 attack price?"` };
  const res = await browseListings(env, new URLSearchParams({ item: String(item.id), state: 'all', days: '30', limit: '100' }));
  const a = priceAnswer(res.rows || [], p);
  const link = `https://gms-hub.com/${ko ? 'ko' : 'en'}/market/?item=${item.id}`;
  return { ok: true, parsed: p, item: { id: item.id, ko: item.ko, en: item.en }, answer: a, text: answerText(item, p, a, ko, link) };
}

export async function handleAskPrice(req, env, cors, items) {
  const out = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  if (req.method === 'OPTIONS') return new Response(null, { headers: { ...cors, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' } });
  if (req.method !== 'POST') return out({ error: 'method' }, 405);
  if (limited(req.headers.get('CF-Connecting-IP') || 'x')) return out({ error: 'limit' }, 429);
  const b = await req.json().catch(() => null);
  const r = await askPrice(env, b?.q, b?.lang, items);
  return out(r, r.error === 'empty' ? 400 : 200);
}
