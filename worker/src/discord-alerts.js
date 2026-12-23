import {markAlertDelivery,unlinkAlertJourney} from './journey-metrics.js';
import {alertLimit, LIVE_DELAY_MS} from './plus-access.js';
import { failedOnly } from '../../assets/price-basis.js';
import { cleanWant, isGear, wantOk, wantText } from '../../assets/alert-want.js';
import { optText } from '../../assets/plus-filter.js';
// What the Discord bot does with its own token (DISCORD_BOT_TOKEN, a worker secret; without it these are no-ops):
// megaphone and price alerts by DM (/alert) and feedback relayed into the GMS Hub server's feedback channel (/feedback).
const API = 'https://discord.com/api/v10';
const call = (env, method, path, body) => fetch(`${API}${path}`, { method, headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const code = (s) => '`' + String(s).replace(/`/g, "'").replace(/\s+/g, ' ').trim() + '`';
export const MAX_ALERTS = 10;

// Returns the DM channel id, or null when the user cannot be reached (no shared server and the app is not on their account).
export async function dmChannel(env, userId) {
  if (!env.DISCORD_BOT_TOKEN) return null;
  const r = await call(env, 'POST', '/users/@me/channels', { recipient_id: userId }).catch(() => null);
  return r?.ok ? (await r.json()).id : null;
}
export async function sendDm(env, channel, content) {
  return (await sendDmResult(env, channel, content)).ok;
}
export async function sendDmResult(env, channel, content) {
  if (!env.DISCORD_BOT_TOKEN || !channel) return { ok: false };
  const r = await call(env, 'POST', `/channels/${channel}/messages`, { content, allowed_mentions: { parse: [] }, flags: 4 }).catch(() => null);
  const retry = r?.status === 429 ? Number(r.headers?.get('retry-after')) || Number((await r.json().catch(() => null))?.retry_after) : 0;
  return { ok: Boolean(r?.ok), status: r?.status, retryMs: Math.ceil((retry || 0) * 1000) };
}

// 거래 신청 (free-mega.js requestTrade): what the writer of a buy or sell post reads when someone asks to trade.
// Names go out as code (no mentions, no markup); the link opens the writer's own post on the market page.
export function tradeRequestMessage({ post, nick, channel, name }, ko = post.lang !== 'en') {
  const what = `${name ? `${code(name)} ` : ''}${post.price ? `${ko ? `${won(post.price)} 메소` : `${short(post.price)} mesos`} ` : ''}`;
  const url = `<https://gms-hub.com/${ko ? 'ko' : 'en'}/trade/?utm_source=discord&utm_medium=trade-request#p-${post.id}>`;
  const ch = channel ? ` (CH ${channel})` : '';
  return ko
    ? `🤝 **거래 신청이 왔어요**\n${what}${post.intent === 'buy' ? '삽니다' : '팝니다'} 글에 ${code(nick)} 님이 신청했어요${ch}.\n게임에서 \`/w ${String(nick).replace(/`/g, "'")}\` 로 귓말하세요.\n거래가 끝나면 글을 내려 주세요: ${url}`
    : `🤝 **Someone wants to trade**\n${code(nick)} asked about your ${what}${post.intent === 'buy' ? 'buying' : 'selling'} post${ch}.\nWhisper them in game: \`/w ${String(nick).replace(/`/g, "'")}\`\nTake the post down once it is done: ${url}`;
}
export async function notifyTradeRequest(env, send, name) {
  const channel = await dmChannel(env, send.owner);
  return sendDm(env, channel, tradeRequestMessage({ ...send, name }));
}

// Option conditions live beside the alerts (one optional row each), so alerts without one stay as they were.
const optsReady = new WeakMap();
export function alertOptsTable(env) {
  if (!optsReady.has(env.DB)) optsReady.set(env.DB, env.DB.prepare('CREATE TABLE IF NOT EXISTS alert_opts (user_id TEXT NOT NULL, item INTEGER NOT NULL, want TEXT NOT NULL, PRIMARY KEY (user_id, item))').run().catch((e) => { optsReady.delete(env.DB); throw e; }));
  return optsReady.get(env.DB);
}
export async function setWant(env, userId, item, want) {
  const w = isGear(item) ? cleanWant(want) : null;
  await alertOptsTable(env);
  if (w) await env.DB.prepare('INSERT OR REPLACE INTO alert_opts (user_id, item, want) VALUES (?, ?, ?)').bind(userId, item, JSON.stringify(w)).run();
  else await env.DB.prepare('DELETE FROM alert_opts WHERE user_id = ? AND item = ?').bind(userId, item).run();
  return w;
}
// want: undefined leaves the option condition as it is (Discord's /alert has none); null clears it.
export async function addAlert(env, userId, item, intent, locale, price = null, { createOnly = false, want } = {}) {
  const limit = await alertLimit(env,userId);
  const have = await env.DB.prepare('SELECT item FROM discord_alerts WHERE user_id = ?').bind(userId).all();
  if (createOnly && have.results.some((r) => r.item === item)) return { exists: true };
  if (!have.results.some((r) => r.item === item) && limit !== null && have.results.length >= limit) return { full: true, limit };
  const channel = await dmChannel(env, userId);
  const saved = createOnly
    ? await env.DB.prepare('INSERT OR IGNORE INTO discord_alerts (user_id, item, intent, locale, dm_channel, price) SELECT ?, ?, ?, ?, ?, ? WHERE ? IS NULL OR (SELECT COUNT(*) FROM discord_alerts WHERE user_id = ?) < ?').bind(userId, item, intent, locale, channel, price, limit, userId, limit).run()
    : await env.DB.prepare(`INSERT INTO discord_alerts (user_id,item,intent,locale,dm_channel,price) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM discord_alerts WHERE user_id=? AND item=?) OR ? IS NULL OR (SELECT COUNT(*) FROM discord_alerts WHERE user_id=?) < ? ON CONFLICT(user_id,item) DO UPDATE SET intent=excluded.intent,locale=excluded.locale,dm_channel=excluded.dm_channel,price=excluded.price,sent_price=NULL`).bind(userId,item,intent,locale,channel,price,userId,item,limit,userId,limit).run();
  if (!saved.meta.changes) {
    const exists = await env.DB.prepare('SELECT item FROM discord_alerts WHERE user_id = ? AND item = ?').bind(userId, item).first();
    return exists ? { exists: true } : { full: true, limit };
  }
  if (want !== undefined) await setWant(env, userId, item, want);
  return { channel };
}
export const listAlerts = async (env, userId) => (await env.DB.prepare('SELECT item, intent, price FROM discord_alerts WHERE user_id = ? ORDER BY created_at').bind(userId).all()).results;
export const removeAlert = async (env, userId, item) => {
 const removed=(await env.DB.prepare('DELETE FROM discord_alerts WHERE user_id = ? AND item = ?').bind(userId,item).run()).meta.changes>0;
 if(removed){await unlinkAlertJourney(env,userId,item);await setWant(env,userId,item,null).catch(()=>null);}
 return removed;
};

// "3m", "2.5M", "500k", "1,200,000", "1.5b", "300만", "1억 2천만" → mesos (null when it is not an amount).
export function parseAmount(text) {
  const t = String(text ?? '').toLowerCase().replace(/[,\s]/g, '').replace(/메소|meso(s)?$/g, '');
  if (!t) return null;
  let n = null;
  if (/[억만천]/.test(t)) {
    // "1억2천만" = 1 × 10^8 + 2,000 × 10^4; each group may carry 천 (thousands) inside it.
    const group = (g) => { if (!g) return 0; const m = g.match(/^(?:(\d+(?:\.\d+)?)천)?(\d+(?:\.\d+)?)?$/); return m ? (+m[1] || 0) * 1e3 + (+m[2] || 0) : NaN; };
    const [eok, rest = ''] = t.includes('억') ? t.split('억') : ['', t];
    const [man, one = ''] = rest.includes('만') ? rest.split('만') : ['', rest];
    n = (eok === '' ? 0 : group(eok)) * 1e8 + group(man) * 1e4 + group(one);
    if (!Number.isFinite(n) || (t.includes('억') && eok === '')) return null;
  } else {
    const m = t.match(/^(\d+(?:\.\d+)?)([kmb])?$/);
    if (!m) return null;
    n = +m[1] * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1);
  }
  n = Math.round(n);
  return n >= 1 && n <= 1e10 ? n : null;
}
const won = (n) => (n >= 1e8 ? `${+(n / 1e8).toFixed(2)}억` : n >= 1e4 ? `${+(n / 1e4).toFixed(n >= 1e6 ? 0 : 1)}만` : String(n));
const short = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : String(n));
export const priceLabel = (price, intent, ko) => price == null ? '' : intent === 'buy' ? (ko ? `${short(price)} 이상` : `${short(price)} or more`) : (ko ? `${short(price)} 이하` : `${short(price)} or less`);
// The asking price fits the alert: a seller at or below it, or (for buy alerts) a buyer offering at least it.
const fits = (a, intent, price) => a.price == null || (price != null && (a.intent === 'buy' ? intent === 'buy' && price >= a.price : intent !== 'buy' && price <= a.price));
// Megaphone alerts without a price: one notice per user and item in 10 minutes. Price alerts: at once when the price is lower
// (higher for buy alerts) than the last notice, otherwise again after 6 hours, and the very same price only after a day (12/23: the same
// 16,000 overall came back four times a day).
const ago = (s) => (s ? Date.now() - Date.parse(`${String(s).replace(' ', 'T')}Z`) : Infinity);
function due(a, price) {
  if (a.price == null) return ago(a.sent_at) >= 600000;
  if (a.sent_price == null || ago(a.sent_at) >= (price === a.sent_price ? 24 : 6) * 3600000) return true;
  return a.intent === 'buy' ? price > a.sent_price : price < a.sent_price;
}
const condition = (a, ko) => [priceLabel(a.price, a.intent, ko), wantText(a.want, ko)].filter(Boolean).join(' · ');
// What the copy has, so nobody walks to a shop for the wrong roll. Unread options are said so.
const optLine = (item, opts, ko) => {
  if (!isGear(item)) return '';
  let o = opts;
  if (typeof opts === 'string') { try { o = JSON.parse(opts); } catch { o = null; } }
  const t = optText(o, ko);
  return t ? `📊 ${t}\n` : '';
};
const manage = (ko) => `\n-# ${ko ? '가격·옵션 바꾸기' : 'Change price or options'}: <https://gms-hub.com/${ko ? 'ko' : 'en'}/alerts/>`;
const marketUrl = (a) => `https://gms-hub.com/${a.locale === 'ko' ? 'ko' : 'en'}/tools/market/?item=${a.item}&utm_source=discord&utm_medium=alert`;
async function alertsFor(env, ids, where = '') {
  await alertOptsTable(env);
  // plus: the owner has paid Plus now. Free accounts get only their first 10 alerts.
  const paid = "EXISTS(SELECT 1 FROM plus_orders o WHERE o.user_id=a.user_id AND o.status='paid' AND o.test=0 AND o.period_start<=?2 AND o.period_end>?2)";
  return (await env.DB.prepare(`SELECT user_id, item, intent, locale, dm_channel, price, sent_at, sent_price, (SELECT want FROM alert_opts w WHERE w.user_id=a.user_id AND w.item=a.item) AS want, ${paid} AS plus FROM discord_alerts a WHERE item IN (SELECT value FROM json_each(?1)) AND dm_channel IS NOT NULL${where} AND (${paid} OR (SELECT COUNT(*) FROM discord_alerts b WHERE b.user_id=a.user_id AND (b.created_at<a.created_at OR (b.created_at=a.created_at AND b.item<a.item)))<10)`).bind(JSON.stringify(ids),Date.now()).all()).results.map((a) => ({ ...a, want: cleanWant(a.want) }));
}
async function deliver(env, a, content, price) {
  if (!(await sendDm(env, a.dm_channel, content))) return false;
  await markAlertDelivery(env,a.user_id,a.item);
  await env.DB.prepare("UPDATE discord_alerts SET sent_at = datetime('now'), sent_price = ? WHERE user_id = ? AND item = ?").bind(price ?? null, a.user_id, a.item).run();
  return true;
}

// Called with the megaphones just ingested (already parsed: item, intent, price). Reads only the alert rows of the items
// named, so with no alerts set it costs nothing. At most 10 DMs a batch.
export async function notifyMegaphones(env, rows, nameOf, wantOnly = false) {
  const named = rows.filter((r) => r.item);
  if (!env.DISCORD_BOT_TOKEN || !named.length) return 0;
  const results = await alertsFor(env, [...new Set(named.map((r) => r.item))]);
  let sent = 0;
  for (const a of results) {
    if (sent >= 10) break;
    if (wantOnly && !a.want) continue;
    const row = named.filter((r) => r.item === a.item && (a.intent === 'any' || r.intent === a.intent || (a.price != null && a.intent === 'sell' && r.intent !== 'buy')) && fits(a, r.intent, r.price) && wantOk(a.want, r.opts))
      .sort((x, y) => (a.intent === 'buy' ? (y.price || 0) - (x.price || 0) : (x.price || Infinity) - (y.price || Infinity)))[0];
    if (!row || !due(a, row.price)) continue;
    const ko = a.locale === 'ko', name = nameOf(a.item, a.locale) || `#${a.item}`;
    const what = row.intent === 'sell' ? (ko ? '팝니다' : 'selling') : row.intent === 'buy' ? (ko ? '삽니다' : 'buying') : (ko ? '확성기' : 'megaphone');
    const head = `🔔 **${name}** · ${what}${row.price ? ` **${short(row.price)}**` : ''}${a.price != null ? ` (${ko ? '알림' : 'alert'} ${condition(a, ko)})` : ''}`;
    const content = `${head}\n${row.channel ? `CH ${row.channel} · ` : ''}**${row.nick}** ${code(row.text)}\n${optLine(a.item, row.opts, ko)}${ko ? '귓속말' : 'Whisper'}: ${code(`/w ${row.nick} `)}\n<${marketUrl(a)}>${manage(ko)}`;
    if (await deliver(env, a, content, row.price)) sent++;
  }
  return sent;
}

// Called with the shop listings a collector run (or a site scan) just stored: item, price, seller, channel, room.
// Only price alerts on the selling side react, with the cheapest new listing of the item.
// Free visitors see a listing on the site five minutes late (LIVE_DELAY_MS), so free accounts' shop alerts wait as long:
// who = 'all' (a player's own scan, shown at once on the site too) sends every alert now. For the owner's collectors
// who = 'plus' (the upload) sends Plus alerts at once and hands the rows that matter to free alerts to the AlertDelay
// object, which runs who = 'free' five minutes later. Megaphone alerts stay instant: every player sees megaphones in game.
export async function notifyListings(env, rows, nameOf, who = 'plus') {
  const priced = rows.filter((r) => r.item && r.price > 0 && !r.sold && !failedOnly(r.item, r.opts));
  if (!env.DISCORD_BOT_TOKEN || !priced.length) return 0;
  const results = await alertsFor(env, [...new Set(priced.map((r) => r.item))], " AND price IS NOT NULL AND intent != 'buy'");
  let sent = 0;
  const later = new Set();
  for (const a of results) {
    const row = priced.filter((r) => r.item === a.item && r.price <= a.price && wantOk(a.want, r.opts)).sort((x, y) => x.price - y.price)[0];
    if (!row) continue;
    if (who === 'plus' && !a.plus) { later.add(a.item); continue; }
    if (who === 'free' && a.plus) continue;
    if (sent >= 10 || !due(a, row.price)) continue;
    const ko = a.locale === 'ko', name = nameOf(a.item, a.locale) || `#${a.item}`;
    const content = `🔔 **${name}** ${ko ? '상점 매물' : 'in a shop for'} **${short(row.price)}** (${ko ? '알림' : 'alert'} ${condition(a, ko)})\n${optLine(a.item, row.opts, ko)}`
      + `${ko ? '자유시장' : 'Free Market'} CH ${row.channel}${row.room != null ? ` · ${ko ? `${row.room}번 방` : `room ${row.room}`}` : ''} · ${ko ? '판매자' : 'seller'} **${row.seller}**\n<${marketUrl(a)}>${manage(ko)}`
      // Free alerts leave five minutes after the listing was seen; say so, so the wait is felt (owner, 2026-12-08: Plus lacked a reason).
      + (who === 'free' ? `\n-# ${ko ? '5분 전에 올라온 매물이에요. 그사이 팔렸을 수 있어요. Plus는 올라오는 즉시 알려 드려요' : 'Listed 5 minutes ago and may be gone. Plus alerts arrive the moment it is listed'}: <https://gms-hub.com/${ko ? 'ko' : 'en'}/plus/>` : '');
    if (await deliver(env, a, content, row.price)) sent++;
  }
  if (later.size && env.ALERT_DELAY) {
    // Only the rows of items a free alert waits for, cheapest first, at most 60; names travel along for the message.
    const keep = priced.filter((r) => later.has(r.item)).sort((x, y) => x.price - y.price).slice(0, 60)
      .map(({ item, price, sold, seller, channel, room, opts }) => ({ item, price, sold, seller, channel, room, opts }));
    const names = Object.fromEntries([...later].map((id) => [id, { ko: nameOf(id, 'ko') || null, en: nameOf(id, 'en') || null }]));
    const stub = env.ALERT_DELAY.get(env.ALERT_DELAY.idFromName('main'));
    await stub.fetch('https://alert-delay/queue', { method: 'POST', body: JSON.stringify({ rows: keep, names }) }).catch(() => null);
  }
  return sent;
}

// Holds free accounts' shop-alert rows for LIVE_DELAY_MS, then sends them. SQLite-backed, one instance ("main").
export class AlertDelay {
  constructor(state, env) { this.state = state; this.env = env; }
  async fetch(req) {
    const body = await req.json().catch(() => null);
    if (!body?.rows?.length) return new Response('empty');
    const at = Date.now() + LIVE_DELAY_MS, queue = ((await this.state.storage.get('queue')) || []).slice(-200);
    queue.push({ at, rows: body.rows, names: body.names || {} });
    await this.state.storage.put('queue', queue);
    if (!(await this.state.storage.getAlarm())) await this.state.storage.setAlarm(at);
    return new Response('queued');
  }
  async alarm() {
    const queue = (await this.state.storage.get('queue')) || [], now = Date.now() + 1000;
    const ready = queue.filter((b) => b.at <= now), rest = queue.filter((b) => b.at > now);
    await this.state.storage.put('queue', rest);
    if (rest.length) await this.state.storage.setAlarm(Math.min(...rest.map((b) => b.at)));
    for (const b of ready) await notifyListings(this.env, b.rows, (id, lang) => b.names[id]?.[lang === 'ko' ? 'ko' : 'en'], 'free').catch(() => 0);
  }
}

// One piece of feedback a minute per user, per isolate: enough to stop a held-down key, not a determined spammer
// (the channel's moderators and Discord's own rate limits handle the rest).
const lastFeedback = new Map();
export async function relayFeedback(env, user, text, where) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_FEEDBACK_CHANNEL) return 'off';
  const now = Date.now();
  if (now - (lastFeedback.get(user.id) || 0) < 60000) return 'slow';
  lastFeedback.set(user.id, now);
  if (lastFeedback.size > 500) lastFeedback.clear();
  const body = String(text).replace(/\s+/g, ' ').trim().slice(0, 1000);
  const r = await call(env, 'POST', `/channels/${env.DISCORD_FEEDBACK_CHANNEL}/messages`, { allowed_mentions: { parse: [] }, flags: 4,
    content: `📝 **${String(user.global_name || user.username).replace(/[*_`~|>@]/g, '')}** (${user.username}, ${where}) · uid ${user.id}\n>>> ${body.replace(/`/g, "'")}` }).catch(() => null);
  return r?.ok ? 'ok' : 'fail';
}
