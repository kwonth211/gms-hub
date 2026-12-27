import {alertLimit} from './plus-access.js';
// GMS Hub Bot slash commands, served as a Discord "interactions endpoint" (POST /discord/interactions), so no bot process
// has to stay online. Discord signs every request (Ed25519, DISCORD_PUBLIC_KEY in wrangler.toml). Commands answer from the
// site's own data: assets/bot.json (item search index, monsters, training routes; written by scripts/build.mjs) and the
// price summary of this worker. Replies are Korean for Korean Discord clients and for anyone who types Korean (speaksKorean),
// English otherwise, and link back to the site. /alert and /feedback act through the bot token (discord-alerts.js). Commands are registered by
// scripts/discord-commands.mjs.
import { searchEntries, indexEntry } from '../../assets/search-index.js';
import { addAlert, listAlerts, removeAlert, sendDm, relayFeedback, parseAmount, priceLabel } from './discord-alerts.js';
import { queueMegaAlerts } from './mega-alerts.js';
import { addSaleAlert, listSaleAlerts, removeSaleAlert } from './sale-alerts.js';
import { postFreeMega } from './free-mega.js';
import { freeMegaToDiscord } from './discord.js';
import { PARTY_TYPES, partyType, jobName } from '../../assets/party-model.js';
import { focusName, regionName, discordSafe } from '../../assets/guild-model.js';

const SITE = 'https://gms-hub.com';
const BOT_DATA = `${SITE}/assets/bot.json`;
const hex = (s) => new Uint8Array((s.match(/../g) || []).map((b) => parseInt(b, 16)));

export async function verifyDiscord(req, body, publicKey) {
  const sig = req.headers.get('X-Signature-Ed25519') || '', ts = req.headers.get('X-Signature-Timestamp') || '';
  if (!publicKey || !/^[0-9a-f]{128}$/i.test(sig) || !ts) return false;
  try {
    const key = await crypto.subtle.importKey('raw', hex(publicKey), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify('Ed25519', key, hex(sig), new TextEncoder().encode(ts + body));
  } catch { return false; }
}

let data = null, dataAt = 0;
async function load(fetcher = fetch) {
  if (data && Date.now() - dataAt < 3600000) return data;
  const r = await fetcher(BOT_DATA, { cf: { cacheTtl: 1800 } });
  if (!r.ok) throw new Error(`bot data ${r.status}`);
  const d = await r.json();
  d.mobEntries = d.mobs.map((m) => indexEntry({ id: m.id, title: m.en, names: [m.ko, m.en, ...(m.aka || [])] }));
  d.mobById = new Map(d.mobs.map((m) => [m.id, m]));
  d.itemById = new Map(d.items.map((i) => [i.id, i]));
  // Item facts (level, class, stats, slots, NPC price) from the hover-card data, for /item, /listings option words.
  d.tips = await fetcher(`${SITE}/assets/item-tips.json`, { cf: { cacheTtl: 1800 } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  data = d; dataAt = Date.now();
  return d;
}

const money = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : String(n));
const num = (n) => Number(n || 0).toLocaleString('en-US');
const reply = (payload) => Response.json({ type: 4, data: { allowed_mentions: { parse: [] }, ...payload } });
const embed = (e) => reply({ embeds: [{ color: 0xf08019, footer: { text: 'GMS Hub · gms-hub.com' }, ...e }] });
const JOBS = { warrior: ['전사', 'Warrior'], fighter: ['파이터', 'Fighter'], mage: ['마법사', 'Magician'], fire: ['위자드(불,독)', 'Wizard (Fire, Poison)'],
  ice: ['위자드(썬,콜)', 'Wizard (Ice, Lightning)'], cleric: ['클레릭', 'Cleric'], archer: ['궁수', 'Bowman'], hunter: ['헌터', 'Hunter'],
  crossbow: ['사수', 'Crossbowman'], thief: ['도적', 'Thief'], assassin: ['어쌔신', 'Assassin'], bandit: ['시프', 'Bandit'] };
// A first-job route also suits its second jobs, and the other way round, so the family is matched.
const FAMILY = { warrior: ['warrior', 'fighter'], fighter: ['warrior', 'fighter'], mage: ['mage', 'fire', 'ice', 'cleric'], fire: ['mage', 'fire'], ice: ['mage', 'ice'],
  cleric: ['mage', 'cleric'], archer: ['archer', 'hunter', 'crossbow'], hunter: ['archer', 'hunter'], crossbow: ['archer', 'crossbow'],
  thief: ['thief', 'assassin', 'bandit'], assassin: ['thief', 'assassin'], bandit: ['thief', 'bandit'] };

// The stat players judge a piece of gear by (same rule as assets/opt-grade.js): weapon attack, magic attack for wands and
// staves, else weapon defense, else magic defense.
function mainStat(sub, base) {
  if (base.PAD != null && sub !== 'Wand' && sub !== 'Staff') return 'PAD';
  return base.MAD != null ? 'MAD' : base.PDD != null ? 'PDD' : base.MDD != null ? 'MDD' : null;
}
// "+3" for scrolled gear, else the roll on the main stat: 정옵 / ▲ 2상 / ▼ 1하.
function rollWord(o, base, key, ko) {
  if (o.ups > 0) return `+${o.ups}`;
  if (o.used > 0 || !key || o.stats?.[key] == null) return '';
  const dlt = o.stats[key] - base[key];
  return dlt > 0 ? (ko ? `▲ ${dlt}상` : `▲ +${dlt}`) : dlt < 0 ? (ko ? `▼ ${-dlt}하` : `▼ ${dlt}`) : ko ? '정옵' : 'base roll';
}

const TRADE_OPTS = [{ type: 3, name: 'item', name_localizations: { ko: '아이템' }, description: 'Item name (Korean, English or short names like 장공)', description_localizations: { ko: '아이템 이름 (한글, 영문, 장공 같은 줄임말)' }, required: true, autocomplete: true },
        { type: 3, name: 'price', name_localizations: { ko: '가격' }, description: 'Price, e.g. 3m, 500k, 300만', description_localizations: { ko: '가격 (300만, 3m, 500k)' }, required: true },
        { type: 3, name: 'nick', name_localizations: { ko: '닉네임' }, description: 'Your in-game name, so buyers can whisper you', description_localizations: { ko: '게임 캐릭터 이름 (귓말 받을 이름)' }, required: true, max_length: 20 },
        { type: 4, name: 'channel', name_localizations: { ko: '채널' }, description: 'Game channel', description_localizations: { ko: '게임 채널' }, min_value: 1, max_value: 40 },
        { type: 3, name: 'note', name_localizations: { ko: '메모' }, description: 'Short note (up to 80 characters)', description_localizations: { ko: '짧은 메모 (80자까지)' }, max_length: 80 }];
export const COMMANDS = [
  { name: 'price', name_localizations: { ko: '시세' }, description: 'Free Market price of an item', description_localizations: { ko: '아이템의 자유시장 시세' },
    options: [{ type: 3, name: 'item', name_localizations: { ko: '아이템' }, description: 'Item name (Korean, English or short names like 장공)', description_localizations: { ko: '아이템 이름 (한글, 영문, 장공 같은 줄임말)' }, required: true, autocomplete: true }] },
  { name: 'mob', name_localizations: { ko: '몬스터' }, description: 'Monster level, HP, EXP, maps and drops', description_localizations: { ko: '몬스터 레벨, HP, 경험치, 맵, 드롭' },
    options: [{ type: 3, name: 'name', name_localizations: { ko: '이름' }, description: 'Monster name', description_localizations: { ko: '몬스터 이름' }, required: true, autocomplete: true }] },
  { name: 'train', name_localizations: { ko: '사냥터' }, description: 'Training spots for your level and class', description_localizations: { ko: '레벨과 직업에 맞는 사냥터' },
    options: [{ type: 4, name: 'level', name_localizations: { ko: '레벨' }, description: 'Your level (1-200)', description_localizations: { ko: '내 레벨 (1-200)' }, required: true, min_value: 1, max_value: 200 },
      { type: 3, name: 'class', name_localizations: { ko: '직업' }, description: 'Your class', description_localizations: { ko: '내 직업' }, required: false,
        choices: Object.entries(JOBS).map(([value, [ko, en]]) => ({ name: en, name_localizations: { ko }, value })) }] },
  { name: 'mushie', name_localizations: { ko: '머쉬' }, description: 'Ask Mushie AI: prices with options, items, monsters, quests, training, skill builds, gear', description_localizations: { ko: '머쉬AI에게 물어보기: 옵션 시세, 몬스터, 퀘스트, 사냥터, 스킬트리, 장비 추천' },
    options: [{ type: 3, name: 'question', name_localizations: { ko: '질문' }, description: 'e.g. Work Gloves 5 attack price? / where is Mushmom?', description_localizations: { ko: '예: 노목 공5 얼마? / 머쉬맘 어디 나와? / 클레릭 스킬트리' }, required: true, max_length: 200 }] },
  { name: 'sales', name_localizations: { ko: '판매알림' }, description: 'Get a DM when items in your Free Market shop sell', description_localizations: { ko: '내 자유시장 상점 물건이 팔리면 DM으로 알림' },
    options: [
      { type: 1, name: 'on', name_localizations: { ko: '켜기' }, description: 'Turn on for your character', description_localizations: { ko: '내 캐릭터 상점 알림 켜기' },
        options: [{ type: 3, name: 'character', name_localizations: { ko: '캐릭터' }, description: 'Character name (shop owner)', description_localizations: { ko: '상점 주인 캐릭터 이름' }, required: true, min_length: 2, max_length: 13 }] },
      { type: 1, name: 'off', name_localizations: { ko: '끄기' }, description: 'Turn off for a character', description_localizations: { ko: '캐릭터 상점 알림 끄기' },
        options: [{ type: 3, name: 'character', name_localizations: { ko: '캐릭터' }, description: 'Character name', description_localizations: { ko: '캐릭터 이름' }, required: true, min_length: 2, max_length: 13 }] },
      { type: 1, name: 'list', name_localizations: { ko: '목록' }, description: 'Shops you get sale DMs for', description_localizations: { ko: '판매 알림 받는 상점' } }] },
  { name: 'alert', name_localizations: { ko: '알림' }, description: 'Get a DM when an item is sold at your price or named in a megaphone', description_localizations: { ko: '원하는 가격에 매물이나 확성기가 뜨면 DM으로 알림' },
    options: [
      { type: 1, name: 'add', name_localizations: { ko: '추가' }, description: 'Watch an item', description_localizations: { ko: '아이템 알림 추가' }, options: [{ type: 3, name: 'item', name_localizations: { ko: '아이템' }, description: 'Item name', description_localizations: { ko: '아이템 이름' }, required: true, autocomplete: true },
        { type: 3, name: 'when', name_localizations: { ko: '조건' }, description: 'Which megaphones (default: both)', description_localizations: { ko: '어떤 확성기 (기본: 둘 다)' }, required: false,
          choices: [{ name: 'Someone is selling it', name_localizations: { ko: '누가 팔 때' }, value: 'sell' }, { name: 'Someone wants to buy it', name_localizations: { ko: '누가 살 때' }, value: 'buy' }, { name: 'Both', name_localizations: { ko: '둘 다' }, value: 'any' }] },
        { type: 3, name: 'price', name_localizations: { ko: '가격' }, description: 'Only at this price or cheaper (e.g. 3m, 500k); buy alerts: at least this', description_localizations: { ko: '이 가격 이하일 때만 (예: 300만, 3m). 살 때 알림은 이 가격 이상' }, required: false, max_length: 20 }] },
      { type: 1, name: 'list', name_localizations: { ko: '목록' }, description: 'Your alerts', description_localizations: { ko: '내 알림 목록' } },
      { type: 1, name: 'remove', name_localizations: { ko: '삭제' }, description: 'Stop watching an item', description_localizations: { ko: '아이템 알림 삭제' }, options: [{ type: 3, name: 'item', name_localizations: { ko: '아이템' }, description: 'Item name', description_localizations: { ko: '아이템 이름' }, required: true, autocomplete: true }] }] },
  { name: 'listings', name_localizations: { ko: '매물' }, description: 'Shop listings on sale now, cheapest first, with options', description_localizations: { ko: '지금 판매 중인 상점 매물 (싼 순, 옵션 포함)' },
    options: [{ type: 3, name: 'item', name_localizations: { ko: '아이템' }, description: 'Item name (Korean, English or short names like 장공)', description_localizations: { ko: '아이템 이름 (한글, 영문, 장공 같은 줄임말)' }, required: true, autocomplete: true },
      { type: 4, name: 'option', name_localizations: { ko: '옵션' }, description: 'Only gear at this main stat, e.g. 53 attack', description_localizations: { ko: '이 주 능력치만 (예: 공격력 53)' }, required: false, min_value: 0, max_value: 999 }] },
  { name: 'movers', name_localizations: { ko: '급등락' }, description: 'Items whose typical price moved most in a day', description_localizations: { ko: '하루 사이 시세가 크게 오르고 내린 아이템' },
    options: [{ type: 3, name: 'direction', name_localizations: { ko: '방향' }, description: 'Up, down or both (default)', description_localizations: { ko: '오른 것, 내린 것, 둘 다 (기본)' }, required: false,
      choices: [{ name: 'Up', name_localizations: { ko: '오른 것' }, value: 'up' }, { name: 'Down', name_localizations: { ko: '내린 것' }, value: 'down' }, { name: 'Both', name_localizations: { ko: '둘 다' }, value: 'both' }] }] },
  { name: 'item', name_localizations: { ko: '아이템' }, description: 'Item card: level, class, stats, slots, NPC price and market price', description_localizations: { ko: '아이템 정보: 레벨, 직업, 능력치, 업횟, 상점 판매가, 시세' },
    options: [{ type: 3, name: 'item', name_localizations: { ko: '아이템' }, description: 'Item name (Korean, English or short names like 장공)', description_localizations: { ko: '아이템 이름 (한글, 영문, 장공 같은 줄임말)' }, required: true, autocomplete: true }] },
  { name: 'megaphone', name_localizations: { ko: '고확' }, description: 'Recent megaphones naming an item', description_localizations: { ko: '최근 고확에 나온 아이템 글' },
    options: [{ type: 3, name: 'item', name_localizations: { ko: '아이템' }, description: 'Item name (Korean, English or short names like 장공)', description_localizations: { ko: '아이템 이름 (한글, 영문, 장공 같은 줄임말)' }, required: true, autocomplete: true }] },
  // /거래 (owner 2026-11-19): a sell/buy post from Discord becomes a 무료 고확 — on the site's megaphone feed and header
  // strip, and as a card in #한국어-거래 — the same as one written on the site.
  { name: 'trade', name_localizations: { ko: '거래' }, description: 'Post a sell or buy offer as a free megaphone on GMS Hub', description_localizations: { ko: '팝니다·삽니다를 무료 고확으로 올리기 (사이트 확성기에도 같이 떠요)' },
    options: [
      { type: 1, name: 'sell', name_localizations: { ko: '팝니다' }, description: 'Sell an item', description_localizations: { ko: '아이템 팔기' }, options: TRADE_OPTS },
      { type: 1, name: 'buy', name_localizations: { ko: '삽니다' }, description: 'Buy an item', description_localizations: { ko: '아이템 사기' }, options: TRADE_OPTS }] },
  // /무료고확 (owner 2026-11-20): just a message, like the site's 한마디 free megaphone.
  { name: 'shout', name_localizations: { ko: '무료고확' }, description: 'Send a free megaphone message (shows on GMS Hub too)', description_localizations: { ko: '무료 고확으로 한마디 쏘기 (사이트 확성기에도 같이 떠요)' },
    options: [
      { type: 3, name: 'message', name_localizations: { ko: '메시지' }, description: 'Your message (up to 80 characters)', description_localizations: { ko: '할 말 (80자까지)' }, required: true, max_length: 80 },
      { type: 3, name: 'nick', name_localizations: { ko: '닉네임' }, description: 'Your in-game name', description_localizations: { ko: '게임 캐릭터 이름' }, required: true, max_length: 20 },
      { type: 4, name: 'channel', name_localizations: { ko: '채널' }, description: 'Game channel', description_localizations: { ko: '게임 채널' }, min_value: 1, max_value: 40 }] },
  { name: 'feedback', name_localizations: { ko: '건의' }, description: 'Send feedback or a bug report to GMS Hub', description_localizations: { ko: 'GMS Hub에 건의나 오류 제보 보내기' },
    options: [{ type: 3, name: 'text', name_localizations: { ko: '내용' }, description: 'What should we fix or add?', description_localizations: { ko: '고치거나 추가했으면 하는 것' }, required: true, min_length: 5, max_length: 1000 }] },
  // 2026-12-03, from the community Discord sweep: "점검 언제 끝나요?" is the most asked question in Korean chats, and
  // parties and guilds are found in Discord first.
  { name: 'maintenance', name_localizations: { ko: '점검' }, description: 'Game maintenance: running now, coming up, or the last one', description_localizations: { ko: '게임 점검: 지금 하는지, 다음 점검, 지난 점검' } },
  { name: 'party', name_localizations: { ko: '파티' }, description: 'Open parties on GMS Hub (PQ, training, bosses, spots)', description_localizations: { ko: 'GMS Hub에서 모집 중인 파티 (파퀘·사냥·보스·자리)' },
    options: [{ type: 3, name: 'type', name_localizations: { ko: '종류' }, description: 'Party type', description_localizations: { ko: '파티 종류' }, required: false,
      choices: PARTY_TYPES.map((t) => ({ name: t.en, name_localizations: { ko: t.ko }, value: t.id })) },
      { type: 3, name: 'world', name_localizations: { ko: '월드' }, description: 'World', description_localizations: { ko: '월드' }, required: false, choices: [{ name: 'Windia', value: 'windia' }, { name: 'Zenith', value: 'zenith' }] }] },
  { name: 'guild', name_localizations: { ko: '길드' }, description: 'Guilds recruiting on GMS Hub', description_localizations: { ko: 'GMS Hub에서 길드원 모집 중인 길드' },
    options: [{ type: 3, name: 'world', name_localizations: { ko: '월드' }, description: 'World', description_localizations: { ko: '월드' }, required: false, choices: [{ name: 'Windia', value: 'windia' }, { name: 'Zenith', value: 'zenith' }] },
      { type: 4, name: 'level', name_localizations: { ko: '레벨' }, description: 'Your level (shows guilds you can join)', description_localizations: { ko: '내 레벨 (가입할 수 있는 길드만)' }, required: false, min_value: 1, max_value: 200 },
      { type: 3, name: 'search', name_localizations: { ko: '검색' }, description: 'Name or words in the intro', description_localizations: { ko: '길드 이름이나 소개 글' }, required: false, max_length: 40 }] },
  { name: 'gmshub', description: 'About GMS Hub and its Discord', description_localizations: { ko: 'GMS Hub 사이트와 디스코드 안내' } },
].map((c) => ({ type: 1, integration_types: [0, 1], contexts: [0, 1, 2], ...c }));

// The Discord app's language is not always the player's: many Koreans run it in English and still type Korean item names
// (owner 2026-12-27, "/시세 파란색가운" answered in English). So Korean typed anywhere means a Korean answer. A suggestion
// picked from the list carries the language it was typed in ("1050018:ko"). With nothing typed, a channel with a
// Korean-only name decides.
const HANGUL = /[ㄱ-ㆎ가-힣]/, PICKED = /^(\d+):(ko|en)$/;
const WORDS = new Set(['item', 'name', 'question', 'search', 'message', 'note', 'text']);
export function speaksKorean(i, options) {
  if (String(i.locale || '').startsWith('ko')) return true;
  const typed = options.filter((o) => typeof o.value === 'string');
  if (typed.some((o) => HANGUL.test(o.value))) return true;
  const picked = typed.map((o) => PICKED.exec(o.value)?.[2]).find(Boolean);
  if (picked) return picked === 'ko';
  if (typed.some((o) => WORDS.has(o.name) && /[a-z]/i.test(o.value))) return false;
  const channel = String(i.channel?.name || '');
  return HANGUL.test(channel) && !/[a-z]/i.test(channel);
}

function choices(d, name, q, ko, tag) {
  const list = name === 'mob' ? d.mobEntries : d.items;
  return searchEntries(list, q).slice(0, 20).map((e) => {
    const src = name === 'mob' ? d.mobById.get(e.id) : e;
    const label = ko && src.ko ? `${src.ko} (${src.en || e.title})` : src.en || e.title;
    return { name: label.slice(0, 100), value: `${e.id}${tag}` };
  });
}
// The option holds an id when it was picked from the suggestions, or free text when it was typed and sent.
function pick(d, name, value) {
  const byId = name === 'mob' ? d.mobById : d.itemById, id = Number(PICKED.exec(value)?.[1] ?? value);
  if (Number.isInteger(id) && byId.has(id)) return byId.get(id);
  const hit = searchEntries(name === 'mob' ? d.mobEntries : d.items, String(value))[0];
  return hit ? byId.get(hit.id) : null;
}

export async function handleInteraction(i, { prices, get, discord, fetcher, env, ask, later }) {
  if (i.type === 1) return Response.json({ type: 1 });
  // A subcommand (/alert add …) nests its options one level down.
  const top = i.data?.options || [], sub = top[0]?.type === 1 ? top[0] : null, options = sub ? sub.options || [] : top;
  const ko = speaksKorean(i, options), lang = ko ? 'ko' : 'en';
  const tr = (k, e) => (ko ? k : e);
  const name = i.data?.name, opt = Object.fromEntries(options.map((o) => [o.name, o]));
  const user = i.member?.user || i.user || {};
  const d = await load(fetcher);
  if (i.type === 4) {
    const q = String(options.find((o) => o.focused)?.value || '').trim();
    return Response.json({ type: 8, data: { choices: q ? choices(d, name, q, ko, String(i.locale || '').startsWith('ko') ? '' : `:${lang}`) : [] } });
  }
  if (i.type !== 2) return Response.json({ type: 1 });

  if (name === 'maintenance') {
    const news = await get?.('/news').catch(() => null);
    const items = news?.items || [];
    const t = (iso) => `<t:${Math.floor(Date.parse(iso) / 1000)}:F> (<t:${Math.floor(Date.parse(iso) / 1000)}:R>)`;
    const live = items.find((x) => x.maint && Date.parse(x.maint.end) > Date.now());
    if (live) {
      const on = Date.parse(live.maint.start) <= Date.now();
      return embed({ title: on ? tr('🛠 지금 점검 중이에요', '🛠 Maintenance is on now') : tr('🛠 점검이 잡혀 있어요', '🛠 Maintenance coming up'), url: live.url,
        description: [on ? '' : `${tr('시작', 'Starts')}: ${t(live.maint.start)}`, `${tr('끝', 'Ends')}: ${t(live.maint.end)}`, `[${tr('공식 공지', 'Official notice')}](${live.url})`].filter(Boolean).join('\n') });
    }
    const last = items.find((x) => x.cat === 'maintenance');
    return embed({ title: tr('✅ 지금 예정된 점검은 없어요', '✅ No maintenance scheduled right now'), url: `${SITE}/${lang}/?utm_source=discord&utm_medium=bot`,
      description: last ? [`${tr('지난 점검', 'Last maintenance')}: **${discordSafe(ko ? last.ko || last.en : last.en)}**`, ...((ko ? last.sum?.ko : last.sum?.en) || []).slice(0, 2).map((l) => `• ${discordSafe(l)}`), `[${tr('공식 공지', 'Official notice')}](${last.url})`].join('\n')
        : tr('새 점검 공지가 나오면 GMS Hub 디스코드 #공지에 바로 올라와요.', 'New maintenance notices are posted in the GMS Hub Discord right away.') });
  }
  if (name === 'party') {
    const q = new URLSearchParams(); if (opt.world?.value) q.set('world', opt.world.value); if (opt.type?.value) q.set('category', opt.type.value);
    const list = ((await get?.(`/parties?${q}`).catch(() => null))?.parties || []).filter((p) => p.status === 'open' && p.count < p.capacity).slice(0, 6);
    const link = `${SITE}/${lang}/party/${opt.type?.value ? `?category=${opt.type.value}&` : '?'}utm_source=discord&utm_medium=bot`;
    if (!list.length) return embed({ title: tr('지금 모집 중인 파티가 없어요', 'No open parties right now'), url: link, description: tr(`[GMS Hub 파티 찾기](${link})에서 직접 모집을 열면 이 채널에도 카드로 올라와요.`, `[Start one on GMS Hub](${link}); new parties are posted to the GMS Hub Discord too.`) });
    return embed({ title: tr('🤝 모집 중인 파티', '🤝 Open parties'), url: link,
      description: list.map((p) => { const ty = partyType(p.category); const u = `${SITE}/${lang}/party/?party=${encodeURIComponent(p.id)}&utm_source=discord&utm_medium=bot`;
        return `**[${discordSafe(p.title).slice(0, 50)}](${u})** · ${ko ? ty?.ko : ty?.en}\n${p.world === 'windia' ? 'Windia' : 'Zenith'}${p.channel ? ` · CH ${p.channel}` : ''} · ${discordSafe(p.place).slice(0, 30)} · Lv ${p.minLevel}–${p.maxLevel} · ${jobName(p.wanted, ko)} · ${p.count}/${p.capacity}`; }).join('\n') });
  }
  if (name === 'guild') {
    const q = new URLSearchParams(); if (opt.world?.value) q.set('world', opt.world.value);
    const lv = Number(opt.level?.value) || 0, words = String(opt.search?.value || '').toLowerCase();
    const list = ((await get?.(`/guilds?${q}`).catch(() => null))?.guilds || []).filter((g) => g.recruiting && (!lv || lv >= g.minLevel) && (!words || `${g.name} ${g.intro}`.toLowerCase().includes(words))).slice(0, 6);
    const link = `${SITE}/${lang}/guild/?utm_source=discord&utm_medium=bot`;
    if (!list.length) return embed({ title: tr('조건에 맞는 모집 중인 길드가 없어요', 'No recruiting guild matches'), url: link, description: tr(`[GMS Hub 길드](${link})에서 길드를 만들고 길드원을 모아 보세요.`, `[Create a guild on GMS Hub](${link}) and start recruiting.`) });
    return embed({ title: tr('🛡️ 길드원 모집 중', '🛡️ Guilds recruiting'), url: link,
      description: list.map((g) => { const u = `${SITE}/${lang}/guild/?g=${encodeURIComponent(g.id)}&utm_source=discord&utm_medium=bot`;
        return `**[${discordSafe(g.name)}](${u})** · ${g.world === 'windia' ? 'Windia' : 'Zenith'} · ${tr(`${g.minLevel}레벨부터`, `Lv ${g.minLevel}+`)} · ${g.members}/200\n${[g.focus.map((f) => focusName(f, ko)).join(' · '), g.region ? regionName(g.region, ko) : '', g.hours ? discordSafe(g.hours) : ''].filter(Boolean).join(' · ')}`; }).join('\n') });
  }
  if (name === 'price') {
    const item = pick(d, 'price', opt.item?.value);
    if (!item) return reply({ content: tr('그 이름의 아이템을 찾지 못했어요. 입력할 때 뜨는 목록에서 골라 주세요.', 'No item by that name. Pick one from the suggestions while typing.'), flags: 64 });
    const p = (await prices(item.id).catch(() => ({})))[item.id];
    const url = `${SITE}/${lang}/tools/market/?item=${item.id}&utm_source=discord&utm_medium=bot`;
    const title = ko && item.ko ? `${item.ko} (${item.en})` : item.en;
    const thumbnail = { url: `https://maplestory.io/api/MCW/1/item/${item.id}/icon?resize=2` };
    if (!p) return embed({ title, url, thumbnail, description: tr('아직 시세 기록이 없어요. 게임에서 상점을 스캔하거나 사이트에서 가격을 제보하면 여기에 나와요.', 'No price data yet. Scan a shop in game or report a price on the site and it shows up here.') });
    const BASIS = { sold: tr('판매 완료 기준', 'from completed sales'), selling: tr('판매 중 매물 기준', 'from open listings'), buying: tr('구매 희망가 기준', 'from buy offers'),
      mega: tr('확성기 호가 기준', 'from megaphone asking prices'), typical: tr('참고 가격', 'reference price') };
    const fields = [{ name: tr('가격', 'Price'), value: `**${money(p.median)}** ${tr('메소', 'mesos')}\n${BASIS[p.basis] || ''}`, inline: true }];
    if (p.low && p.high && p.low !== p.high) fields.push({ name: tr('범위', 'Range'), value: `${money(p.low)} – ${money(p.high)}`, inline: true });
    if (p.n) fields.push({ name: tr('기록 수', 'Records'), value: num(p.n), inline: true });
    if (p.mega && p.basis !== 'mega') fields.push({ name: tr('확성기 호가', 'Megaphone asks'), value: `${money(p.mega.p25)} – ${money(p.mega.p75)} (${p.mega.n})`, inline: true });
    return embed({ title, url, thumbnail, fields, description: tr(`[시세 그래프와 판매 중인 상점 보기](${url})`, `[Price chart and open shops](${url})`), ...(p.last ? { timestamp: new Date(`${p.last.replace(' ', 'T')}Z`).toISOString() } : {}) });
  }

  if (name === 'mob') {
    const m = pick(d, 'mob', opt.name?.value);
    if (!m) return reply({ content: tr('그 이름의 몬스터를 찾지 못했어요.', 'No monster by that name.'), flags: 64 });
    const url = `${SITE}/${lang}/monsters/${m.id}/?utm_source=discord&utm_medium=bot`;
    const fields = [{ name: tr('레벨', 'Level'), value: String(m.lv), inline: true }, { name: 'HP', value: num(m.hp), inline: true }, { name: tr('경험치', 'EXP'), value: num(m.exp), inline: true }];
    if (m.maps?.length) fields.push({ name: tr('많이 나오는 맵', 'Busiest maps'), value: m.maps.map(([k, e, n]) => `${ko && k ? k : e} (${n})`).join('\n') });
    if (m.drops?.length) fields.push({ name: tr('드롭 (일부)', 'Drops (some)'), value: m.drops.map(([k, e]) => (ko && k ? k : e)).join(', ') });
    return embed({ title: ko && m.ko ? `${m.ko} (${m.en})` : m.en, url, thumbnail: { url: `${SITE}/assets/monsters/${m.id}.gif` }, fields,
      description: tr(`[전체 드롭, 필요 명중률, 몇 방 컷인지 보기](${url})`, `[All drops, accuracy needed and hits to kill](${url})`) });
  }

  if (name === 'train') {
    const level = Number(opt.level?.value), job = opt.class?.value, fam = FAMILY[job];
    const fits = d.routes.filter((r) => level >= r.min && level <= r.max && (!fam || !r.jobs.length || r.jobs.some((j) => fam.includes(j))))
      .sort((a, b) => (fam ? (b.jobs.includes(job) - a.jobs.includes(job)) || (b.jobs.length > 0) - (a.jobs.length > 0) : 0)).slice(0, 4);
    const url = `${SITE}/${lang}/tools/training/?utm_source=discord&utm_medium=bot`;
    const who = `Lv. ${level}${job ? ` ${JOBS[job][ko ? 0 : 1]}` : ''}`;
    if (!fits.length) return embed({ title: tr(`${who} 사냥터`, `Training spots for ${who}`), url, description: tr(`이 구간에 정리된 사냥터가 아직 없어요. [사냥터 찾기](${url})에서 가까운 구간을 확인해 보세요.`, `No route is written up for this range yet. See nearby ranges in the [training finder](${url}).`) });
    return embed({ title: tr(`${who} 사냥터`, `Training spots for ${who}`), url,
      fields: fits.map((r) => ({ name: `${r.title[lang]} · Lv. ${r.min}–${r.max}`, value: `${r.monsters[lang]}\n${r.summary[lang]}`.slice(0, 1000) })),
      description: tr(`[진입 조건, 동선, 물약 비용까지 보기](${url})`, `[Entry conditions, rotation and supply costs](${url})`) });
  }

  const tipOf = (id) => d.tips?.items?.[id] || null;
  const itemTitle = (item) => (ko && item.ko ? `${item.ko} (${item.en})` : item.en);
  const itemIcon = (id) => ({ url: `https://maplestory.io/api/MCW/1/item/${id}/icon?resize=2` });
  const marketUrl = (id, extra = '') => `${SITE}/${lang}/tools/market/?item=${id}${extra}&utm_source=discord&utm_medium=bot`;
  const ago = (seen) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(`${String(seen).replace(' ', 'T')}Z`)) / 60000)); return m < 60 ? tr(`${m}분 전`, `${m}m ago`) : m < 1440 ? tr(`${Math.round(m / 60)}시간 전`, `${Math.round(m / 60)}h ago`) : tr(`${Math.round(m / 1440)}일 전`, `${Math.round(m / 1440)}d ago`); };
  const STAT = ko ? { PAD: '공격력', MAD: '마력', PDD: '물리방어력', MDD: '마법방어력', STR: '힘', DEX: '덱스', INT: '인트', LUK: '럭', ACC: '명중률', EVA: '회피율', MHP: 'HP', MMP: 'MP', Speed: '이동속도', Jump: '점프력' }
    : { PAD: 'ATT', MAD: 'M.ATT', PDD: 'DEF', MDD: 'M.DEF', STR: 'STR', DEX: 'DEX', INT: 'INT', LUK: 'LUK', ACC: 'ACC', EVA: 'AVOID', MHP: 'HP', MMP: 'MP', Speed: 'Speed', Jump: 'Jump' };
  if (['listings', 'item', 'megaphone'].includes(name)) {
    const item = pick(d, 'price', opt.item?.value);
    if (!item) return reply({ content: tr('그 이름의 아이템을 찾지 못했어요. 입력할 때 뜨는 목록에서 골라 주세요.', 'No item by that name. Pick one from the suggestions while typing.'), flags: 64 });
    const t = tipOf(item.id), base = t?.[2] === 'Equip' && t[7] && Object.keys(t[7]).length ? t[7] : null;
    const key = base ? mainStat(t[3], base) : null;
    if (name === 'listings') {
      const want = opt.option?.value != null && key ? Number(opt.option.value) : null;
      const q = new URLSearchParams({ item: item.id, state: 'open', sort: 'price', limit: 8, days: 7 });
      if (want != null) { q.set('stat', key); q.set('val', want); }
      const res = await get?.(`/market/listings?${q}`).catch(() => null);
      const url = marketUrl(item.id, want != null ? `&opt=${want}` : '');
      const head = want != null ? tr(`${STAT[key]} ${want} 매물`, `${STAT[key]} ${want} listings`) : tr('판매 중 매물', 'On sale now');
      if (!res?.rows?.length) return embed({ title: `${itemTitle(item)} · ${head}`, url, thumbnail: itemIcon(item.id), description: tr(`지금 판매 중인 매물이 없어요. [사이트에서 보기](${url})`, `Nothing on sale right now. [See the site](${url})`) });
      const lines = res.rows.map((r) => {
        const o = r.opts, w = o ? rollWord(o, base, key, ko) : '';
        return `**${num(r.price)}**${r.qty > 1 ? ` ×${r.qty}` : ''}${w ? ` · ${w}` : ''} · ${r.seller} · CH ${r.channel} FM ${r.room} · ${ago(r.seen)}`;
      });
      return embed({ title: `${itemTitle(item)} · ${head}`, url, thumbnail: itemIcon(item.id),
        description: `${lines.join('\n')}\n\n${tr(`싼 순 ${res.rows.length}건 / 전체 ${num(res.total)}건 · [전체 매물과 옵션 필터](${url})`, `Cheapest ${res.rows.length} of ${num(res.total)} · [All listings and option filter](${url})`)}` });
    }
    if (name === 'item') {
      const url = marketUrl(item.id);
      if (!t) return embed({ title: itemTitle(item), url, thumbnail: itemIcon(item.id), description: tr(`[시세 보기](${url})`, `[Market price](${url})`) });
      const [, , cat, , lv, job, req, inc, slots, sell] = t;
      const JOB_BITS = [[1, tr('전사', 'Warrior')], [2, tr('마법사', 'Magician')], [4, tr('궁수', 'Bowman')], [8, tr('도적', 'Thief')], [16, tr('해적', 'Pirate')]];
      const fields = [];
      if (lv) fields.push({ name: tr('레벨', 'Level'), value: String(lv), inline: true });
      if (cat === 'Equip') fields.push({ name: tr('직업', 'Class'), value: JOB_BITS.filter(([b]) => job & b).map(([, n]) => n).join(', ') || tr('모든 직업', 'All classes'), inline: true });
      const reqs = Object.entries(req || {}).map(([k, v]) => `${STAT[k.toUpperCase()] || k.toUpperCase()} ${v}`).join(' · ');
      if (reqs) fields.push({ name: tr('필요 능력치', 'Requires'), value: reqs, inline: true });
      const stats = Object.entries(inc || {}).map(([k, v]) => `${STAT[k] || k} +${v}`).join(' · ');
      if (stats) fields.push({ name: tr('능력치', 'Stats'), value: stats });
      if (slots) fields.push({ name: tr('업그레이드 가능 횟수', 'Upgrade slots'), value: String(slots), inline: true });
      if (sell) fields.push({ name: tr('상점 판매가', 'NPC sell price'), value: `${num(sell)} ${tr('메소', 'mesos')}`, inline: true });
      const p = (await prices(item.id).catch(() => ({})))?.[item.id];
      if (p?.median) fields.push({ name: tr('시세', 'Market price'), value: `**${money(p.median)}**`, inline: true });
      return embed({ title: itemTitle(item), url, thumbnail: itemIcon(item.id), fields, description: tr(`[시세와 판매 중인 상점 보기](${url})`, `[Market price and open shops](${url})`) });
    }
    // megaphone
    const res = await get?.(`/megaphones?item=${item.id}&limit=6`).catch(() => null);
    const url = `${SITE}/${lang}/megaphone/?utm_source=discord&utm_medium=bot`;
    if (!res?.rows?.length) return embed({ title: tr(`${itemTitle(item)} · 최근 고확`, `${itemTitle(item)} · recent megaphones`), url, thumbnail: itemIcon(item.id), description: tr(`최근 3일 고확에 이 아이템이 없어요. \`/알림 추가\`로 뜨면 DM을 받을 수 있어요.`, `No megaphone named it in the last 3 days. Use \`/alert add\` to get a DM when one does.`) });
    return embed({ title: tr(`${itemTitle(item)} · 최근 고확`, `${itemTitle(item)} · recent megaphones`), url, thumbnail: itemIcon(item.id),
      description: res.rows.map((r) => `**${r.nick}**${r.channel ? ` · CH ${r.channel}` : ''} · ${ago(r.seen)}\n${String(r.text).slice(0, 180)}`).join('\n\n') });
  }
  if (name === 'movers') {
    const dir = opt.direction?.value || 'both';
    const cat = await get?.('/market/catalog').catch(() => null);
    // Only items traded enough that a day's change means something; huge swings are usually a few odd listings.
    const rows = (cat?.items || []).filter((r) => r.typicalDay != null && r.open >= 8 && Math.abs(r.typicalDay) <= 300 && d.itemById.has(r.item));
    const line = (r) => `${r.typicalDay > 0 ? '▲' : '▼'} **${itemTitle(d.itemById.get(r.item))}** ${r.typicalDay > 0 ? '+' : ''}${r.typicalDay}% · ${money(r.typical)}`;
    const up = rows.filter((r) => r.typicalDay > 0).sort((a, b) => b.typicalDay - a.typicalDay).slice(0, 6);
    const down = rows.filter((r) => r.typicalDay < 0).sort((a, b) => a.typicalDay - b.typicalDay).slice(0, 6);
    const fields = [];
    if (dir !== 'down') fields.push({ name: tr('오른 아이템', 'Up'), value: up.map(line).join('\n') || tr('없음', 'None') });
    if (dir !== 'up') fields.push({ name: tr('내린 아이템', 'Down'), value: down.map(line).join('\n') || tr('없음', 'None') });
    const url = `${SITE}/${lang}/tools/market/today/?utm_source=discord&utm_medium=bot`;
    return embed({ title: tr('하루 사이 시세 급등락', 'Biggest price moves in a day'), url, fields, description: tr(`판매 중 매물 8건 이상인 아이템의 보통 가격 변화예요. [오늘의 시세 리포트](${url})`, `Change in the typical price of items with 8+ open listings. [Today's market report](${url})`) });
  }

  const hidden = (content) => reply({ content, flags: 64 });
  const label = (it) => (ko && it.ko ? `${it.ko} (${it.en})` : it.en);
  // 옵션 시세 (owner 2026-12-15): Gemini reads the question, our listings give the numbers. The answer takes a second or
  // two, so Discord gets "thinking…" first and the message is edited when it is ready.
  // /머쉬 (owner 2026-12-15 "디스코드 봇을 머쉬AI로"); 'optprice' kept for clients that still show the old command.
  if (name === 'mushie' || name === 'optprice') {
    const q = String(opt.question?.value || '').trim();
    if (!ask || !later || !i.token || !user.id) return reply({ content: tr('옵션 시세를 준비하고 있어요.', 'Option prices are not available yet.'), flags: 64 });
    later((async () => {
      const r = await ask(user.id, q, lang).catch(() => null);
      const content = `> ${q.replace(/\n/g, ' ').slice(0, 200)}\n` + (r?.text || tr('지금은 답하지 못했어요. 잠시 뒤 다시 물어봐 주세요.', 'Could not answer right now. Try again shortly.'))
        + tr('\n-# 🍄 머쉬AI · <https://gms-hub.com/ko/>', '\n-# 🍄 Mushie AI · <https://gms-hub.com/en/>')
        + (r?.allowance && r.error !== 'quota' ? (r.allowance.unlimited ? tr('\n-# 무제한', '\n-# Unlimited') : tr(`\n-# 오늘 남은 질문 ${r.allowance.left}/${r.allowance.limit}`, `\n-# Questions left today: ${r.allowance.left}/${r.allowance.limit}`)) : '');
      await fetch(`https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: content.slice(0, 1990), allowed_mentions: { parse: [] } }) }).catch(() => null);
    })());
    return Response.json({ type: 5 });
  }
  if (name === 'sales') {
    if (!env?.DISCORD_BOT_TOKEN || !user.id) return hidden(tr('판매 알림을 준비하고 있어요.', 'Sale alerts are not available yet.'));
    const who = String(opt.character?.value || '').trim();
    if (sub?.name === 'list') {
      const { alerts } = await listSaleAlerts(env, user.id);
      return hidden(alerts.length ? `${tr('판매 알림 받는 상점', 'Sale alerts on for')}: ${alerts.map((a) => `\`${a.seller}\``).join(', ')}` : tr('판매 알림을 켠 상점이 없어요. `/판매알림 켜기`로 내 캐릭터를 넣어 보세요.', 'No shops yet. Use `/sales on` with your character.'));
    }
    if (sub?.name === 'off') { await removeSaleAlert(env, user.id, who); return hidden(tr(`\`${who}\` 판매 알림을 껐어요.`, `Sale alerts for \`${who}\` are off.`)); }
    const r = await addSaleAlert(env, user.id, who, lang);
    if (r.error === 'bad seller') return hidden(tr('캐릭터 이름은 영문·숫자 2~13자예요.', 'Character names are 2 to 13 letters or digits.'));
    if (r.error === 'limit') return hidden(tr(`판매 알림은 상점 ${r.max}곳까지예요. \`/판매알림 끄기\`로 하나를 먼저 꺼 주세요.`, `Up to ${r.max} shops. Turn one off first with \`/sales off\`.`));
    return hidden(r.dm ? tr(`✓ \`${who}\` 판매 알림을 켰어요. 우리 수집기가 상점을 다시 볼 때 팔린 물건을 DM으로 알려 드려요.`, `✓ Sale alerts on for \`${who}\`. When our collector sees the shop again, the bot DMs you what sold.`)
      : tr('켰지만 DM을 보내지 못했어요. 디스코드 설정에서 서버 멤버 DM 허용을 켜 주세요.', 'On, but the DM failed. Allow DMs from server members in Discord settings.'));
  }
  if (name === 'alert') {
    if (!env?.DISCORD_BOT_TOKEN || !user.id) return hidden(tr('알림 기능을 준비하고 있어요.', 'Alerts are not available yet.'));
    if (sub?.name === 'list') {
      const rows = await listAlerts(env, user.id), limit = await alertLimit(env,user.id);
      const WHEN = { sell: tr('누가 팔 때', 'selling'), buy: tr('누가 살 때', 'buying'), any: tr('둘 다', 'both') };
      if (!rows.length) return hidden(tr('설정한 알림이 없어요. `/알림 추가`로 아이템을 넣어 보세요.', 'No alerts yet. Add one with `/alert add`.'));
      let content = `${tr('내 알림', 'Your alerts')} (${rows.length}/${limit === null ? tr('무제한', 'Unlimited') : limit})`;
      let shown = 0;
      for (const r of rows) {
        const line = `- ${d.itemById.has(r.item) ? label(d.itemById.get(r.item)) : r.item} · ${WHEN[r.intent]}${r.price != null ? ` · ${priceLabel(r.price, r.intent, ko)}` : ''}`;
        if (content.length + line.length + 1 > 1800) break;
        content += `\n${line}`; shown++;
      }
      if (shown < rows.length) content += `\n${tr(`나머지 ${rows.length-shown}개는 내 알림에서 확인하세요.`, `See the remaining ${rows.length-shown} alerts in My alerts.`)}\n<${SITE}/${lang}/alerts/>`;
      return hidden(content);
    }
    const item = pick(d, 'price', opt.item?.value);
    if (!item) return hidden(tr('그 이름의 아이템을 찾지 못했어요. 입력할 때 뜨는 목록에서 골라 주세요.', 'No item by that name. Pick one from the suggestions while typing.'));
    if (sub?.name === 'remove') return hidden((await removeAlert(env, user.id, item.id)) ? tr(`${label(item)} 알림을 지웠어요.`, `Stopped watching ${label(item)}.`) : tr('그 아이템에는 알림이 없어요.', 'You had no alert for that item.'));
    const rawPrice = String(opt.price?.value ?? '').trim(), price = rawPrice ? parseAmount(rawPrice) : null;
    if (rawPrice && price == null) return hidden(tr('가격을 알아보지 못했어요. 300만, 3m, 500k, 1,200,000 처럼 적어 주세요.', 'Could not read that price. Write it like 3m, 500k or 1,200,000.'));
    // A price on its own means "tell me when someone sells it this cheap".
    const intent = ['sell', 'buy'].includes(opt.when?.value) ? opt.when.value : price != null ? 'sell' : 'any';
    const r = await addAlert(env, user.id, item.id, intent, lang, price);
    if (r.full) return hidden(tr(`알림은 ${r.limit}개까지예요. \`/알림 삭제\`로 하나를 지워 주세요.`, `You can watch up to ${r.limit} items. Remove one with \`/alert remove\`.`));
    const cond = price != null ? priceLabel(price, intent, ko) : '';
    const now = price != null && prices ? (await prices(item.id).catch(() => ({})))?.[item.id] : null;
    const nowLine = now?.median ? tr(`\n지금 시세: ${money(now.median)}${now.low ? ` (최저 ${money(now.low)})` : ''}`, `\nPrice now: ${money(now.median)}${now.low ? ` (lowest ${money(now.low)})` : ''}`) : '';
    const what = price != null
      ? tr(`**${cond}**로 ${intent === 'buy' ? '사겠다는 확성기' : '상점 매물이나 확성기'}가 뜨면 여기로 알려 드려요.`, `When ${intent === 'buy' ? 'a buyer offers' : 'a shop or megaphone sells it for'} **${cond}**, you get a message here.`)
      : tr('게임 확성기에 이 아이템이 뜨면 여기로 알려 드려요.', 'When a game megaphone names it, you get a message here.');
    const ok = r.channel && await sendDm(env, r.channel, tr(`🔔 **${label(item)}** 알림을 켰어요. ${what}${nowLine}`, `🔔 Watching **${label(item)}**. ${what}${nowLine}`));
    return hidden(ok ? tr(`${label(item)}${cond ? ` ${cond}` : ''} 알림을 켰어요. DM으로 알려 드릴게요.${nowLine}`, `Watching ${label(item)}${cond ? ` at ${cond}` : ''}. Notices arrive by DM.${nowLine}`)
      : tr(`${label(item)} 알림을 저장했지만 DM을 보낼 수 없어요. GMS Hub 디스코드에 들어오면 받을 수 있어요: ${discord || ''}\n들어온 뒤 \`/알림 추가\`를 한 번 더 해 주세요.`, `Saved, but I cannot DM you. Join the GMS Hub Discord to receive notices: ${discord || ''}\nThen run \`/alert add\` once more.`));
  }
  if (name === 'trade' || name === 'shout') {
    if (!env?.DB || !user.id) return hidden(tr('지금은 무료 고확을 올릴 수 없어요.', 'Free megaphones are not available right now.'));
    const shout = name === 'shout';
    const item = shout ? null : pick(d, 'price', opt.item?.value);
    if (!shout && !item) return hidden(tr('그 이름의 아이템을 찾지 못했어요. 입력할 때 뜨는 목록에서 골라 주세요.', 'No item by that name. Pick one from the suggestions while typing.'));
    const price = shout ? null : parseAmount(String(opt.price?.value ?? ''));
    if (!shout && price == null) return hidden(tr('가격을 알아보지 못했어요. 300만, 3m, 500k 처럼 적어 주세요.', 'Could not read that price. Write it like 3m, 500k or 1,200,000.'));
    const intent = shout ? 'talk' : sub?.name === 'buy' ? 'buy' : 'sell';
    const [out] = await postFreeMega(env, { nick: String(opt.nick?.value || '').trim(), intent, item: item?.id ?? null, price, text: (shout ? opt.message?.value : opt.note?.value) || '', channel: opt.channel?.value ?? null, lang }, `discord:${user.id}`, null, user.id);
    if (out.error) {
      const ERR = { nick: tr('닉네임은 2~20자로 적어 주세요. 링크와 @는 넣을 수 없어요.', 'Use 2 to 20 characters for the name, without links or @.'), slow: tr('조금 전에 올리셨어요. 2분 뒤에 다시 올려 주세요.', 'You just posted one. Try again in two minutes.'),
        daily: tr('오늘 올릴 수 있는 만큼 올리셨어요. 내일 다시 올려 주세요.', 'That is today\'s limit. Try again tomorrow.'), rmt: tr('현금 거래 글은 올릴 수 없어요.', 'Real-money trades are not allowed.'), empty: tr('할 말을 두 글자 이상 적어 주세요.', 'Write at least two characters.'), link: tr('메모에 링크나 연락처는 넣을 수 없어요.', 'No links or contact handles in the note.'), length: tr('메모는 80자까지예요.', 'The note can be up to 80 characters.') };
      return hidden(ERR[out.error] || tr('올리지 못했어요. 입력한 내용을 확인해 주세요.', 'Could not post that. Check what you entered.'));
    }
    const row = item ? { ...out.row, en: item.en, ko: item.ko || null } : out.row;
    const live = env.PRESENCE?.get(env.PRESENCE.idFromName('site')).fetch('https://presence/push', { method: 'POST', body: JSON.stringify({ type: 'free', rows: [row] }) }).catch(() => null);
    await Promise.all([live, freeMegaToDiscord(env, row).catch(() => null),
      queueMegaAlerts(env, [row], 'free', (_, language) => row[language], null, user.id)
        .catch(() => console.log('Discord keyword queue unavailable'))]);
    const where = `${SITE}/${lang}/megaphone/?f=${row.id}&utm_source=discord&utm_medium=trade`;
    if (shout) return hidden(tr(`무료 고확을 쐈어요. 사이트 실시간 확성기와 #한국어-거래에 같이 떠요. ${where}`, `Sent. It shows on the site's live megaphones and in #한국어-거래. ${where}`));
    return hidden(tr(`${intent === 'sell' ? '팝니다' : '삽니다'} 글을 올렸어요: ${label(item)} ${money(price)}. 사이트 실시간 확성기와 #한국어-거래에 같이 떠요. ${where}`, `Posted: ${intent === 'sell' ? 'selling' : 'buying'} ${label(item)} for ${money(price)}. It shows on the site's live megaphones and in #한국어-거래. ${where}`));
  }
  if (name === 'feedback') {
    const where = i.guild_id ? `server ${i.guild_id}` : 'DM';
    const r = env ? await relayFeedback(env, user, opt.text?.value || '', where) : 'off';
    return hidden(r === 'ok' ? tr(`고마워요, 개발자에게 바로 전달했어요. 답은 GMS Hub 디스코드 #건의-제보 채널에 멘션과 함께 올라와요: ${discord || ''}`, `Thanks, it went straight to the developer. The answer is posted in the GMS Hub Discord #feedback channel with a mention: ${discord || ''}`)
      : r === 'slow' ? tr('방금 보내셨어요. 1분 뒤에 다시 보내 주세요.', 'You just sent one. Try again in a minute.')
      : tr(`지금은 전달하지 못했어요. GMS Hub 디스코드에 직접 남겨 주세요: ${discord || ''}`, `Could not pass it on right now. Please post it in the GMS Hub Discord: ${discord || ''}`));
  }

  return embed({ title: 'GMS Hub', url: `${SITE}/${lang}/?utm_source=discord&utm_medium=bot`,
    description: tr('메이플스토리 클래식 월드 DB와 도구 모음이에요. 실시간 시세, 드롭, 사냥터, 퀘스트, 맵을 볼 수 있어요.\n🍄 `/머쉬`: 평소 말투로 물어보면 머쉬AI가 답해요 (예: `/머쉬 질문:노목 공5 얼마?`)\n명령어: `/시세`, `/매물`, `/급등락`, `/아이템`, `/고확`, `/몬스터`, `/사냥터`, `/파티`, `/길드`, `/점검`, `/알림`, `/건의`', 'Database and tools for MapleStory Classic World: live prices, drops, training spots, quests and maps.\n🍄 `/mushie`: ask Mushie AI in plain words (e.g. `/mushie question:Work Gloves 5 attack price?`)\nCommands: `/price`, `/listings`, `/movers`, `/item`, `/megaphone`, `/mob`, `/train`, `/party`, `/guild`, `/maintenance`, `/alert`, `/feedback`')
      + (discord ? tr(`\n질문, 건의, 오류 제보는 디스코드에서: ${discord}`, `\nQuestions, feedback and bug reports: ${discord}`) : '') });
}

export async function discordInteractions(req, env, deps) {
  const body = await req.text();
  if (!(await verifyDiscord(req, body, env.DISCORD_PUBLIC_KEY))) return new Response('invalid request signature', { status: 401 });
  try { return await handleInteraction(JSON.parse(body), deps); }
  catch { return Response.json({ type: 4, data: { content: 'Something went wrong. Try again in a moment. · 잠시 후 다시 시도해 주세요.', flags: 64 } }); }
}
