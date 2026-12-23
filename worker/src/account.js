import {linkAlertJourney} from './journey-metrics.js';
import {alertLimit} from './plus-access.js';
// "Log in with Discord" for the whole site (owner, 2026-11-21): the site keeps working exactly as before without an
// account; logging in only adds a copy of the visitor's own settings (the same localStorage keys the pages already use,
// see assets/account-sync.js) so they follow them to another browser or phone.
//   GET  /discord/oauth/start?intent=login&lang=&ret=   → Discord consent (identify + guilds.join), see discord-oauth.js
//   GET  /discord/oauth?code=&state=                    → joins the GMS Hub server, back to ret with #gmslogin=<session>
//   GET  /account/data      (Authorization: Bearer)     → { user, data: { key: { v, t } } }
//   POST /account/data      { set: { key: { v, t } } }  → newer values win per key (t = when the browser changed it)
//   DELETE /account/data                                → removes everything stored for this account
//   GET/POST/PATCH/DELETE /account/alerts                     → the same Discord price alerts as /alert, without leaving the page
// The session is a signed token (no session table): Discord id, name and avatar, valid for 180 days.
import { sameSecret } from './secure.js';
import { addAlert, sendDm, priceLabel, removeAlert, alertOptsTable, setWant } from './discord-alerts.js';
import { cleanWant, isGear, wantText } from '../../assets/alert-want.js';

const enc = new TextEncoder();
const SESSION_DAYS = 180;
export const MAX_VALUE = 200 * 1024; // one key (a 240 px character picture fits)
export const MAX_TOTAL = 1024 * 1024; // everything one account keeps
export const MAX_KEYS = 400;
// Same rule as the browser (assets/account-sync.js): owner keys, analytics flags and per-tab state never leave the browser.
const KEY_RE = /^(gms|gmshub|fg-|mk-|cb_lang)[A-Za-z0-9_.\-]{0,80}$/;
const NEVER = new Set(['gms-journey-v1', 'gms-plus-flow', 'gms-plus', 'gms-cid', 'gms-last', 'gms-day', 'gms-born', 'gms-sid', 'gms-spv', 'gms-sland', 'gms-sref', 'gms-seng', 'gms-aday', 'cb_admin_token', 'gms-traffic-key', 'gmshub_internal', 'gms-presence', 'gms-exp-session', 'gms-exp-client',
  'gms-market-catalog', 'gms-market-seen', 'gms-account', 'gms-sync-meta', 'gmshub_voted',
  // Caches the page rewrites by itself (owner 2026-11-26: a logged-in visitor's saves were refused): the header
  // megaphone ticker's last lines, rewritten on every megaphone, and the shop scan's place, rewritten every second.
  'gms-ticker-options-v1', 'gmshub_scan_loc']);
export const syncableKey = (k) => typeof k === 'string' && KEY_RE.test(k) && !NEVER.has(k) && !k.startsWith('gms-sync');

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
// A separate signing context, so an OAuth state can never pass as a session and the other way round.
const sessionKey = (secret) => `${secret}:account-session`;
const bytesB64 = (s) => b64url(enc.encode(s));
const textFromB64 = (s) => new TextDecoder().decode(Uint8Array.from(fromB64url(s), (c) => c.charCodeAt(0)));

export async function signSession(secret, user, now = Date.now()) {
  const body = bytesB64(JSON.stringify({ u: String(user.id), n: String(user.name || '').slice(0, 64), a: user.avatar || '', exp: now + SESSION_DAYS * 864e5 }));
  return `${body}.${await hmac(sessionKey(secret), body)}`;
}
export async function readSession(secret, token, now = Date.now()) {
  const [body, sig] = String(token || '').split('.');
  if (!secret || !body || !sig || !(await sameSecret(sig, await hmac(sessionKey(secret), body)))) return null;
  try {
    const d = JSON.parse(textFromB64(body));
    return d && /^\d{5,25}$/.test(d.u) && d.exp > now ? d : null;
  } catch { return null; }
}

// Called by the OAuth callback once Discord has said who this is.
export async function rememberAccount(env, me) {
  const name = me.global_name || me.username || '';
  await env.DB.prepare(`INSERT INTO accounts (id, name, avatar, created, seen) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, avatar = excluded.avatar, seen = excluded.seen`)
    .bind(String(me.id), name, me.avatar || '', Date.now(), Date.now()).run();
  return signSession(env.DISCORD_CLIENT_SECRET, { id: me.id, name, avatar: me.avatar || '' });
}

function reply(data, headers, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

export async function handleAccount(req, env, cors) {
  const headers = { ...cors, 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS' };
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  const s = await readSession(env.DISCORD_CLIENT_SECRET, (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, ''));
  if (!s) return reply({ error: 'login' }, headers, 401);
  const user = { id: s.u, name: s.n, avatar: s.a };
  if (req.method === 'GET') {
    const { results } = await env.DB.prepare('SELECT k, v, t FROM account_data WHERE id = ?').bind(s.u).all();
    const data = {};
    for (const r of results || []) data[r.k] = { v: r.v, t: r.t };
    return reply({ user, data }, headers);
  }
  if (req.method === 'DELETE') {
    if (env.MEGA_ALERTS) {
      const store = env.MEGA_ALERTS.get(env.MEGA_ALERTS.idFromName('windia'));
      const result = await store.fetch('https://keywords/forget', { method: 'POST', body: JSON.stringify({ user: s.u }) });
      if (!result.ok) return reply({ error:'offline' }, headers, 503);
    }
    await env.DB.prepare('DELETE FROM account_data WHERE id = ?').bind(s.u).run();
    await env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(s.u).run();
    // Their buy and sell posts stay up but no longer point at them: trade requests stop reaching this account.
    await env.DB.prepare('UPDATE free_megaphones SET owner = NULL WHERE owner = ?').bind(s.u).run().catch(() => null);
    // Their support thread goes with the account (imported here: support.js reads sessions from this file).
    const { forgetSupport } = await import('./support.js');
    await forgetSupport(env, s.u);
    return reply({ ok: true }, headers);
  }
  if (req.method !== 'POST') return reply({ error: 'method' }, headers, 405);
  let body;
  try { body = await req.json(); } catch { return reply({ error: 'bad json' }, headers, 400); }
  const set = body && typeof body.set === 'object' && body.set ? body.set : {};
  const now = Date.now();
  const rows = [];
  for (const [k, x] of Object.entries(set)) {
    if (!syncableKey(k) || !x || typeof x !== 'object') continue;
    const v = x.v === null ? null : typeof x.v === 'string' ? x.v : null;
    if (x.v !== null && v === null) continue;
    if (v !== null && v.length > MAX_VALUE) continue;
    const t = Math.min(Number(x.t) || now, now + 60e3); // a clock far ahead cannot pin a value forever
    rows.push([k, v, t]);
  }
  if (!rows.length) return reply({ ok: true, saved: 0 }, headers);
  const have = await env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(v)), 0) AS size FROM account_data WHERE id = ?').bind(s.u).first();
  const adding = rows.reduce((a, [, v]) => a + (v ? v.length : 0), 0);
  // Rough caps (an update of an existing key counts as new here, hence the headroom).
  if ((have?.n || 0) >= MAX_KEYS || (have?.size || 0) + adding > MAX_TOTAL * 1.5) return reply({ error: 'full' }, headers, 413);
  const up = env.DB.prepare(`INSERT INTO account_data (id, k, v, t) VALUES (?, ?, ?, ?)
    ON CONFLICT(id, k) DO UPDATE SET v = excluded.v, t = excluded.t WHERE excluded.t > account_data.t`);
  for (const [k, v, t] of rows) await up.bind(s.u, k, v, t).run();
  return reply({ ok: true, saved: rows.length }, headers);
}

// Price alerts for a logged-in visitor: the item panel lists, sets and removes them in place (no Discord round trip).
export async function handleAccountAlerts(req, env, cors, knownItem, nameOf) {
  const headers = { ...cors, 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS' };
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  const s = await readSession(env.DISCORD_CLIENT_SECRET, (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, ''));
  if (!s) return reply({ error: 'login' }, headers, 401);
  const lang = new URL(req.url).searchParams.get('lang') === 'ko' ? 'ko' : 'en';
  const limit = await alertLimit(env,s.u);
  const managedAlerts = async () => {
    await alertOptsTable(env);
    const { results } = await env.DB.prepare('SELECT item, intent, price, sent_at, (dm_channel IS NOT NULL) AS dm_ready, (SELECT want FROM alert_opts w WHERE w.user_id=a.user_id AND w.item=a.item) AS want FROM discord_alerts a WHERE user_id = ? ORDER BY created_at, item').bind(s.u).all();
    return results.map((a,i) => ({ ...a, paused:limit!==null && i>=limit, dm_ready: Boolean(a.dm_ready), want: cleanWant(a.want), name: nameOf(a.item, lang) || `#${a.item}` }));
  };
  if (req.method === 'GET') return reply({ alerts: await managedAlerts(), limit }, headers);
  if (req.method === 'DELETE') {
    const item = Number(new URL(req.url).searchParams.get('item'));
    const ok=Number.isInteger(item) && await removeAlert(env,s.u,item);
    return reply({ok,alerts:await managedAlerts(),limit},headers);
  }
  // Editing an existing alert never recreates it or changes its buy/sell/any intent or DM channel.
  // No confirmation DM on edits: the page reports success. The next matching ingestion sends the alert.
  if (req.method === 'PATCH') {
    let b;
    try { b = await req.json(); } catch { return reply({ error: 'bad json' }, headers, 400); }
    if (!Number.isSafeInteger(b?.item) || b.item < 1 || !Object.hasOwn(b, 'price') ||
      (b.price !== null && (!Number.isSafeInteger(b.price) || b.price < 1 || b.price > 1e10))) return reply({ error: 'bad' }, headers, 400);
    const previous = await env.DB.prepare('SELECT price FROM discord_alerts WHERE user_id = ? AND item = ?').bind(s.u, b.item).first();
    if (!previous) return reply({ error: 'missing' }, headers, 404);
    if (previous.price !== b.price) await env.DB.prepare('UPDATE discord_alerts SET price = ?, sent_price = NULL WHERE user_id = ? AND item = ?').bind(b.price, s.u, b.item).run();
    if (Object.hasOwn(b, 'want')) {
      const before = await env.DB.prepare('SELECT want FROM alert_opts WHERE user_id = ? AND item = ?').bind(s.u, b.item).first().catch(() => null);
      const saved = await setWant(env, s.u, b.item, b.want);
      // A new condition starts fresh: the last notice was for a copy it may not even fit.
      if (JSON.stringify(cleanWant(before?.want)) !== JSON.stringify(saved)) await env.DB.prepare('UPDATE discord_alerts SET sent_price = NULL WHERE user_id = ? AND item = ?').bind(s.u, b.item).run();
    }
    return reply({ ok: true, alerts: await managedAlerts(), limit }, headers);
  }
  if (req.method !== 'POST') return reply({ error: 'method' }, headers, 405);
  let b;
  try { b = await req.json(); } catch { return reply({ error: 'bad json' }, headers, 400); }
  const item = Number(b?.item), price = Math.round(Number(b?.price)), intent = b?.intent === 'buy' ? 'buy' : 'sell';
  const alertLang = b?.lang === 'ko' ? 'ko' : 'en';
  if (!Number.isInteger(item) || !(await knownItem(item)) || !(price >= 1 && price <= 1e10)) return reply({ error: 'bad' }, headers, 400);
  const r = await addAlert(env, s.u, item, intent, alertLang, price, { createOnly: b.createOnly === true, ...(Object.hasOwn(b, 'want') ? { want: b.want } : {}) });
  if (r.exists) return reply({ error: 'exists' }, headers, 409);
  if (r.full) return reply({ error: 'full', limit:r.limit }, headers, 409);
  await linkAlertJourney(env,b.journey,s.u,item);
  const ko = alertLang === 'ko', name = nameOf(item, alertLang) || `#${item}`, cond = [priceLabel(price, intent, ko), isGear(item) ? wantText(cleanWant(b.want), ko) : ''].filter(Boolean).join(' · ');
  const dm = Boolean(r.channel) && await sendDm(env, r.channel, ko
    ? `🔔 **${name}** ${cond} 알림을 켰어요. ${intent === 'buy' ? '그 가격 이상으로 사는 확성기가 뜨면' : '그 가격 이하 상점 매물이나 확성기가 뜨면'} 여기로 알려 드려요.\n끄기는 사이트의 아이템 화면이나 \`/알림 삭제\`예요.`
    : `🔔 Watching **${name}** at ${cond}. ${intent === 'buy' ? 'When a megaphone offers to buy at or above that price' : 'When a shop or megaphone sells at or below that price'}, you get a message here.\nStop it from the item on the site or with \`/alert remove\`.`);
  return reply({ ok: true, dm, alerts: await managedAlerts(), limit }, headers);
}
