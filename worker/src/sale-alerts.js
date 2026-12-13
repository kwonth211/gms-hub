// 판매 알림 (owner 2026-12-13: "팔림 알림 넣어주자. 다만 유저가 디코로 판매알림 받으시겠어요? 라고해서"): a seller who
// uploaded a shop scan can choose to get a Discord DM when one of their listings is seen sold. Opt-in only, with the site
// login (Discord OAuth; logging in also joins the GMS Hub server, so the bot can DM them).
//   GET    /sale-alerts                 -> { alerts: [{ seller }] }          (Authorization: Bearer <session>)
//   POST   /sale-alerts  { seller }     -> { ok, dm }                        (dm false: the bot could not DM them)
//   DELETE /sale-alerts?seller=<name>   -> { ok }
// The 15-minute cron reads each watched seller's sold listings since the last check through the listings
// (seller, channel, room, last_seen) index and DMs every listing once (sale_sent). Tables are made by the worker.
import { dmChannel, sendDm } from './discord-alerts.js';

const NAME = /^[A-Za-z0-9]{2,13}$/;
export const MAX_SELLERS = 3;
let ready = null;
export function ensureSaleAlerts(env) {
  ready ||= env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS sale_alerts (user_id TEXT NOT NULL, seller TEXT NOT NULL COLLATE NOCASE, lang TEXT NOT NULL DEFAULT \'ko\', created TEXT NOT NULL, PRIMARY KEY (user_id, seller))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS sale_sent (user_id TEXT NOT NULL, listing_id INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (user_id, listing_id))'),
  ]).catch((e) => { ready = null; throw e; });
  return ready;
}

const nf = (n, ko) => Number(n).toLocaleString(ko ? 'ko-KR' : 'en-US');
export function saleMessage(seller, rows, nameOf, ko = true) {
  const list = rows.slice(0, 10).map((r) => {
    const name = nameOf(r.item, ko ? 'ko' : 'en') || nameOf(r.item, 'en') || `#${r.item}`;
    return ko ? `• **${name}**${r.qty > 1 ? ` ×${r.qty}` : ''} — ${nf(r.price, ko)} 메소${r.qty > 1 ? ' (개당)' : ''} · CH ${r.channel} 자유시장 ${r.room}`
      : `• **${name}**${r.qty > 1 ? ` ×${r.qty}` : ''} — ${nf(r.price, ko)} mesos${r.qty > 1 ? ' each' : ''} · CH ${r.channel} FM ${r.room}`;
  });
  if (rows.length > 10) list.push(ko ? `… 외 ${rows.length - 10}개` : `… and ${rows.length - 10} more`);
  const off = `<https://gms-hub.com/${ko ? 'ko' : 'en'}/tools/scan/?utm_source=discord&utm_medium=sale-alert#sale-alert>`;
  return ko
    ? `💰 **팔렸어요!** \`${seller}\` 상점\n${list.join('\n')}\n상점에서 메소를 찾아가세요. 알림 끄기: ${off}`
    : `💰 **Sold!** \`${seller}\`'s shop\n${list.join('\n')}\nCollect your mesos from the shop. Turn alerts off: ${off}`;
}

export async function listSaleAlerts(env, user) {
  await ensureSaleAlerts(env);
  const { results } = await env.DB.prepare('SELECT seller FROM sale_alerts WHERE user_id = ? ORDER BY created').bind(user).all();
  return { alerts: results || [] };
}

export async function addSaleAlert(env, user, seller, lang) {
  if (!NAME.test(String(seller || ''))) return { error: 'bad seller', status: 400 };
  await ensureSaleAlerts(env);
  const have = (await listSaleAlerts(env, user)).alerts;
  if (!have.some((a) => a.seller.toLowerCase() === seller.toLowerCase())) {
    if (have.length >= MAX_SELLERS) return { error: 'limit', max: MAX_SELLERS, status: 409 };
    const ko = lang !== 'en';
    // Sales already on record are marked sent, so the first DM is about a new sale, not an old one seen again.
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO sale_alerts (user_id, seller, lang, created) VALUES (?, ?, ?, datetime('now'))").bind(user, seller, ko ? 'ko' : 'en'),
      env.DB.prepare("INSERT OR IGNORE INTO sale_sent (user_id, listing_id, at) SELECT ?, id, datetime('now') FROM listings WHERE seller = ? AND sold = 1 AND last_seen >= datetime('now', '-2 days')").bind(user, seller),
    ]);
  }
  const ko = lang !== 'en';
  const ch = await dmChannel(env, user);
  const dm = await sendDm(env, ch, ko
    ? `🔔 **판매 알림을 켰어요** · \`${seller}\` 상점\n상점 스캔에 올라온 물건이 팔리면 여기로 알려 드려요. 상점을 다시 스캔할수록 빨리 알 수 있어요.`
    : `🔔 **Sale alerts are on** · \`${seller}\`'s shop\nWhen an item from your scanned shop sells, you get a DM here. Scanning again makes alerts faster.`);
  return { ok: true, dm };
}

export async function removeSaleAlert(env, user, seller) {
  await ensureSaleAlerts(env);
  await env.DB.prepare('DELETE FROM sale_alerts WHERE user_id = ? AND seller = ?').bind(user, String(seller || '')).run();
  return { ok: true };
}

export async function checkSaleAlerts(env, nameOf) {
  if (!env.DISCORD_BOT_TOKEN) return 0;
  await ensureSaleAlerts(env);
  const { results: alerts } = await env.DB.prepare('SELECT user_id, seller, lang, created FROM sale_alerts').all();
  if (!alerts?.length) return 0;
  const bySeller = new Map();
  for (const a of alerts) { const k = a.seller.toLowerCase(); (bySeller.get(k) || bySeller.set(k, []).get(k)).push(a); }
  let sent = 0;
  for (const subs of bySeller.values()) {
    const oldest = subs.reduce((m, a) => (a.created < m ? a.created : m), subs[0].created);
    const { results: rows } = await env.DB.prepare(`SELECT id, item, price, qty, channel, room, last_seen FROM listings
      WHERE seller = ? AND sold = 1 AND last_seen >= MAX(?, datetime('now', '-1 day')) ORDER BY last_seen LIMIT 50`).bind(subs[0].seller, oldest).all();
    if (!rows?.length) continue;
    for (const a of subs) {
      const mine = rows.filter((r) => r.last_seen >= a.created);
      if (!mine.length) continue;
      const res = await env.DB.batch(mine.map((r) => env.DB.prepare("INSERT OR IGNORE INTO sale_sent (user_id, listing_id, at) VALUES (?, ?, datetime('now'))").bind(a.user_id, r.id)));
      const fresh = mine.filter((_, i) => res[i].meta?.changes);
      if (!fresh.length) continue;
      const ch = await dmChannel(env, a.user_id);
      if (await sendDm(env, ch, saleMessage(subs[0].seller, fresh, nameOf, a.lang !== 'en'))) sent++;
    }
  }
  return sent;
}

export async function pruneSaleSent(env) {
  await ensureSaleAlerts(env);
  await env.DB.prepare("DELETE FROM sale_sent WHERE at < datetime('now', '-3 days')").run();
}

export async function handleSaleAlerts(req, env, cors, readSession) {
  const headers = { ...cors, 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS' };
  const out = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  const s = await readSession(env.DISCORD_CLIENT_SECRET, (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')).catch(() => null);
  if (!s?.u) return out({ error: 'login' }, 401);
  if (req.method === 'GET') return out(await listSaleAlerts(env, s.u));
  if (req.method === 'POST') {
    const b = await req.json().catch(() => null);
    const r = await addSaleAlert(env, s.u, b?.seller, b?.lang);
    return out(r, r.status || 200);
  }
  if (req.method === 'DELETE') return out(await removeSaleAlert(env, s.u, new URL(req.url).searchParams.get('seller')));
  return out({ error: 'method' }, 405);
}
