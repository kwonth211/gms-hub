import { fold, searchText, matchesWords, keywordRule } from '../../assets/mega-match.js';
import { readSession } from './account.js';
import { dmChannel, sendDmResult } from './discord-alerts.js';

// An independent allowance: no price slot is used by watching a phrase.
export const KEYWORD_LIMIT = 10;
const store = env => env.MEGA_ALERTS.get(env.MEGA_ALERTS.idFromName('windia'));
const invoke = (env, path, body) => store(env).fetch('https://keywords/' + path, {
  method: 'POST', body: JSON.stringify(body)
});
export async function handleMegaAlerts(req, env, cors) {
  const headers = { ...cors, 'Cache-Control': 'no-store', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS' };
  const reply = (error, status) => Response.json({ error }, { headers, status });
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  const session = await readSession(env.DISCORD_CLIENT_SECRET, /^Bearer (.+)$/i.exec(req.headers.get('Authorization') || '')?.[1]);
  if (!session) return reply('login', 401);
  if (!env.MEGA_ALERTS) return reply('offline', 503);
  const user = session.u;
  let action = 'list', id, rule;
  if (req.method === 'POST') {
    rule = keywordRule(await req.json().catch(() => null));
    if (!rule) return reply('invalid', 400);
    if (!env.DISCORD_BOT_TOKEN) return reply('offline', 503);
    action = 'add';
  } else if (req.method === 'DELETE') {
    id = Number(new URL(req.url).searchParams.get('id'));
    if (!Number.isSafeInteger(id) || id < 1) return reply('invalid', 400);
    action = 'remove';
  } else if (req.method !== 'GET') return reply('method', 405);
  const result = await invoke(env, action, { user, rule, id });
  return Response.json(await result.json(), { headers, status: result.status });
}

// Supply both item names even when the message is English. Only pass public fields
// to the renderer. A signed-in site author is excluded from their own delivery.
const catalogs = new WeakMap();
export function keywordEvent(row, source, nameOf, names, author = null) {
  const ids = new Set([row.item]);
  const text = row.text || '';
  for (const m of text.matchAll(/\[([^\]]{2,60})\]/g)) ids.add(names?.get(m[1].toLowerCase()));
  if (source === 'game' && names && !text.includes('[')) {
    if (!catalogs.has(names)) catalogs.set(names, [...names.keys()].filter(n => n.length >= 5).sort((a,b) => b.length-a.length));
    const low = text.toLowerCase();
    const match = catalogs.get(names).find(n => low.includes(n));
    if (match) ids.add(names.get(match));
  }
  const aliases = [...ids].filter(Boolean).flatMap(id => [nameOf(id, 'ko'), nameOf(id, 'en')]).filter(Boolean);
  const price = row.price || '';
  return { id: row.id, source, author, intent: row.intent, nick: row.nick, channel: row.channel, text, price,
    ko: row.ko, en: row.en, hay: searchText([row.nick, text, price, ...aliases]) };
}
export async function queueMegaAlerts(env, rows, source, nameOf, names, author) {
  if (!env.MEGA_ALERTS || !env.DISCORD_BOT_TOKEN || !rows.length) return;
  const r = await invoke(env, 'ingest', rows.map(row => keywordEvent(row, source, nameOf, names, author)));
  if (!r.ok) throw Error('keyword queue ' + r.status);
}

const literal = s => '`' + String(s).replace(/[`\r\n]/g, ' ').slice(0, 240) + '`';
export function keywordMessage(entries, ko) {
  const lang = ko ? 'ko' : 'en';
  const blocks = entries.map(({ event: r, keywords }) => {
    const free = r.source === 'free';
    const label = free ? (ko ? '무료 고확' : 'Site post') : (ko ? '게임 고확' : 'Megaphone');
    const trade = r.intent === 'sell' ? (ko ? '팝니다' : 'Selling') : r.intent === 'buy' ? (ko ? '삽니다' : 'Buying') : '';
    const line = free ? [r[lang] || r.en, r.price && Number(r.price).toLocaleString('en-US'), r.text].filter(Boolean).join(' ') : r.text;
    const link = 'https://gms-hub.com/' + lang + '/megaphone/?' + (free ? 'f' : 'm') + '=' + r.id;
    return '🔔 **' + [label, trade, r.channel && 'CH' + r.channel].filter(Boolean).join(' · ') + '** ' +
      keywords.slice(0, 3).map(literal).join(' ') + '\n' + literal(r.nick) + ' ' + literal(line) +
      '\n' + literal('/w ' + r.nick) + '  <' + link + '>';
  });
  return blocks.join('\n\n') + '\n' + (ko ? '알림 관리' : 'Manage alerts') + ' <https://gms-hub.com/' + lang + '/alerts/#keywords>';
}

// One SQLite Durable Object serializes subscription changes and coalesces a burst
// into one DM per user. No global subscription scan on the public read path.
export class MegaAlerts {
  constructor(state, env) {
    this.env = env;
    this.storage = state.storage;
    this.sql = state.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS rules(
        id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, keyword TEXT NOT NULL,
        canonical TEXT NOT NULL, anchor TEXT NOT NULL, source TEXT NOT NULL, intent TEXT NOT NULL,
        locale TEXT NOT NULL, channel TEXT NOT NULL, last_sent INTEGER, blocked INTEGER DEFAULT 0,
        UNIQUE(user,canonical,source,intent));
      CREATE INDEX IF NOT EXISTS match_anchor ON rules(anchor);
      CREATE TABLE IF NOT EXISTS pending(
        user TEXT NOT NULL, event_id TEXT NOT NULL, payload TEXT NOT NULL, ids TEXT NOT NULL,
        due INTEGER NOT NULL, tries INTEGER DEFAULT 0, PRIMARY KEY(user,event_id));
      CREATE INDEX IF NOT EXISTS ready ON pending(due);
      CREATE TABLE IF NOT EXISTS recent(user TEXT, fingerprint TEXT, until_ms INTEGER, PRIMARY KEY(user,fingerprint));
      CREATE INDEX IF NOT EXISTS expiry ON recent(until_ms);
      CREATE TABLE IF NOT EXISTS pace(user TEXT PRIMARY KEY, next_ms INTEGER);
      CREATE INDEX IF NOT EXISTS reset ON pace(next_ms);`);
  }
  rows(sql, ...args) { return [...this.sql.exec(sql, ...args)]; }
  list(user) {
    return this.rows('SELECT id,keyword,source,intent,last_sent,blocked FROM rules WHERE user=? ORDER BY id DESC', user);
  }
  async fetch(req) {
    const path = new URL(req.url).pathname, body = await req.json();
    if (path === '/ingest') {
      this.enqueue(body, Date.now());
      await this.schedule();
      return Response.json({ ok: true });
    }
    const { user, rule, id } = body;
    const fail = (error, status) => Response.json({ error, limit: KEYWORD_LIMIT }, { status });
    if (path === '/remove' || path === '/forget') {
      if (path === '/forget') this.sql.exec('DELETE FROM rules WHERE user=?', user);
      else this.sql.exec('DELETE FROM rules WHERE user=? AND id=?', user, id);
      if (!this.list(user).length) {
        this.sql.exec('DELETE FROM pending WHERE user=?', user);
        this.sql.exec('DELETE FROM recent WHERE user=?', user);
        this.sql.exec('DELETE FROM pace WHERE user=?', user);
      }
    } else if (path === '/add') {
      const { keyword, canonical, intent, source, locale } = rule;
      const duplicate = () => this.rows('SELECT id,blocked FROM rules WHERE user=? AND canonical=? AND intent=? AND source=?', user, canonical, intent, source)[0];
      const existing = duplicate();
      if (existing && !existing.blocked) return fail('exists', 409);
      if (!existing && this.list(user).length >= KEYWORD_LIMIT) return fail('full', 409);
      const channel = await dmChannel(this.env, user);
      if (!channel) return fail('dm', 422);
      // Recheck after the Discord request. No await between checking and writing.
      if (existing?.blocked) {
        this.sql.exec('UPDATE rules SET channel=?,blocked=0 WHERE user=? AND id=?', channel, user, existing.id);
      } else {
        if (duplicate()) return fail('exists', 409);
        if (this.list(user).length >= KEYWORD_LIMIT) return fail('full', 409);
        const anchor = Array.from(canonical.split(' ').sort((a,b) => Array.from(b).length - Array.from(a).length)[0]).slice(0,2).join('');
        this.sql.exec('INSERT INTO rules(user,keyword,canonical,anchor,source,intent,locale,channel) VALUES(?,?,?,?,?,?,?,?)',
          user,keyword,canonical,anchor,source,intent,locale,channel);
      }
    } else if (path !== '/list') return fail('method', 405);
    return Response.json({ alerts: this.list(user), limit: KEYWORD_LIMIT });
  }
  enqueue(events, now) {
    this.sql.exec('DELETE FROM recent WHERE until_ms<=?', now);
    this.sql.exec('DELETE FROM pace WHERE next_ms<=?', now);
    const changed = new Set();
    for (const event of events) {
      const { hay, source, intent, author, ...data } = event;
      const anchors = new Set(), chars = Array.from(hay);
      for (let i=1; i<chars.length; i++) anchors.add(chars[i-1] + chars[i]);
      const rules = this.rows(`SELECT id,user,canonical FROM rules WHERE blocked=0
        AND anchor IN (SELECT value FROM json_each(?)) AND (source='all' OR source=?)
        AND (intent='all' OR intent=?)`, JSON.stringify([...anchors]), source, intent || '');
      const hits = new Map();
      for (const r of rules) {
        if (r.user === author || !matchesWords(hay, r.canonical.split(' '))) continue;
        if (!hits.has(r.user)) hits.set(r.user, []);
        hits.get(r.user).push(r.id);
      }
      const fingerprint = JSON.stringify([source, fold(event.nick), fold(event.text), intent, event.price, event.en, event.ko]);
      for (const [user, ids] of hits) {
        if (!this.rows('INSERT OR IGNORE INTO recent VALUES(?,?,?) RETURNING user', user, fingerprint, now+600000).length) continue;
        this.sql.exec(`INSERT OR IGNORE INTO pending(user,event_id,payload,ids,due)
          VALUES(?,?,?,?,max(?,coalesce((SELECT next_ms FROM pace WHERE user=?),0)))`,
          user, source+event.id, JSON.stringify({ ...data, source, intent }), JSON.stringify(ids), now+1500, user);
        changed.add(user);
      }
    }
    // Keep the four freshest digests per subscriber when a popular search spikes.
    for (const user of changed) {
      this.sql.exec('DELETE FROM pending WHERE rowid IN (SELECT rowid FROM pending WHERE user=? ORDER BY rowid DESC LIMIT -1 OFFSET 12)', user);
    }
  }
  async schedule() {
    const due = this.rows('SELECT min(due) AS at FROM pending')[0].at;
    if (due == null) return;
    const alarm = await this.storage.getAlarm();
    if (alarm == null || alarm > due) await this.storage.setAlarm(Math.max(Date.now()+300,due));
  }
  async alarm() {
    const users = this.rows('SELECT DISTINCT user FROM pending WHERE due<=? ORDER BY due LIMIT 12', Date.now());
    for (const { user } of users) await this.deliver(user);
    await this.schedule();
  }
  async deliver(user) {
    const now = Date.now();
    const queue = this.rows('SELECT event_id,payload,ids,tries FROM pending WHERE user=? AND due<=? ORDER BY due,rowid LIMIT 3', user, now);
    const active = this.rows('SELECT id,keyword,channel,locale FROM rules WHERE user=? AND blocked=0', user);
    const entries = [];
    let to;
    for (const q of queue) {
      const ids = JSON.parse(q.ids);
      const rules = active.filter(r => ids.includes(r.id));
      if (!rules.length) {
        this.sql.exec('DELETE FROM pending WHERE user=? AND event_id=?', user, q.event_id);
        continue;
      }
      to = rules[0];
      entries.push({ event: JSON.parse(q.payload), keywords: rules.map(r => r.keyword), rules, q });
    }
    if (!entries.length) return;
    // Fresh posts arriving during the external call must wait for the next digest.
    this.sql.exec('INSERT OR REPLACE INTO pace VALUES(?,?)', user, now+30000);
    this.sql.exec('UPDATE pending SET due=max(due,?) WHERE user=?', now+30000, user);
    const result = await sendDmResult(this.env, to.channel, keywordMessage(entries, to.locale === 'ko'));
    const sent = result.ok;
    if (result.retryMs > 30000 && this.list(user).length) {
      const next = Date.now() + result.retryMs;
      this.sql.exec('UPDATE pace SET next_ms=? WHERE user=?', next, user);
      this.sql.exec('UPDATE pending SET due=max(due,?) WHERE user=?', next, user);
    }
    for (const { rules, q } of entries) {
      if (!sent && q.tries < 2) {
        this.sql.exec('UPDATE pending SET tries=tries+1 WHERE user=? AND event_id=?', user, q.event_id);
        continue;
      }
      this.sql.exec('DELETE FROM pending WHERE user=? AND event_id=?', user, q.event_id);
      for (const r of rules) {
        if (sent) this.sql.exec('UPDATE rules SET last_sent=? WHERE id=?', now, r.id);
        else if ([403,404].includes(result.status)) this.sql.exec('UPDATE rules SET blocked=1 WHERE id=?', r.id);
      }
    }
  }
}
