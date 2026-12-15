// Bank transfer (계좌이체, requests held one day) for Plus: the buyer files a request with the depositor name, the owner sees the deposit in
// the bank app and confirms it on /admin/bank/. No processor, no fee. The receiving account is typed by the owner on
// that admin page and kept in D1; it is shown only to a logged-in buyer who has an open request.
import { sendDm, dmChannel } from './discord-alerts.js';
import { sameSecret } from './secure.js';

const PRICE = 2900, HOLD = 864e5;
const first = (e, sql, ...a) => e.DB.prepare(sql).bind(...a).first();
const run = (e, sql, ...a) => e.DB.prepare(sql).bind(...a).run();
const fail = (code) => { throw Error(code); };
const ready = new WeakSet();

export async function ensureBankTables(e) {
  if (ready.has(e.DB)) return;
  await e.DB.prepare('CREATE TABLE IF NOT EXISTS plus_bank (order_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, depositor TEXT NOT NULL, name TEXT NOT NULL DEFAULT \'\', created INTEGER NOT NULL)').run();
  await e.DB.prepare('CREATE TABLE IF NOT EXISTS plus_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)').run();
  ready.add(e.DB);
}

export async function bankAccount(e) {
  await ensureBankTables(e);
  const r = await first(e, "SELECT value FROM plus_settings WHERE key='bank'");
  try { const v = r && JSON.parse(r.value); return v?.bank && v?.holder && v?.number ? v : null; } catch { return null; }
}

function monthLater(t) {
  const d = new Date(t), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last)); return +d;
}

const expire = (e, user) => run(e, "UPDATE plus_orders SET status='expired' WHERE user_id=? AND method='bank' AND status='pending' AND expires<?", user, Date.now());

// The buyer's open request, with the account to send to.
export async function bankPending(e, user) {
  if (!user) return null;
  await ensureBankTables(e); await expire(e, user);
  const o = await first(e, "SELECT o.id,o.created,o.expires,b.depositor FROM plus_orders o JOIN plus_bank b ON b.order_id=o.id WHERE o.user_id=? AND o.method='bank' AND o.status='pending' ORDER BY o.created DESC LIMIT 1", user);
  if (!o) return null;
  return { id: o.id, depositor: o.depositor, created: o.created, expires: o.expires, amount: PRICE, account: await bankAccount(e) };
}

export async function createBankOrder(e, user, b, access, name) {
  if (access.active) fail('active');
  if (b.consent !== 'month-pass-v1') fail('consent');
  const depositor = String(b.depositor || '').replace(/\s+/g, ' ').trim();
  if (depositor.length < 2 || depositor.length > 20) fail('depositor');
  const account = await bankAccount(e); if (!account) fail('unavailable');
  await expire(e, user);
  const open = await first(e, "SELECT id,method FROM plus_orders WHERE user_id=? AND status IN ('pending','processing')", user);
  if (open && open.method !== 'bank') fail('pending');
  if (!open) {
    const id = crypto.randomUUID(), now = Date.now();
    await run(e, 'INSERT OR IGNORE INTO plus_orders(id,user_id,method,amount,currency,created,expires,consent,test) VALUES(?,?,?,?,?,?,?,?,0)', id, user, 'bank', PRICE, 'KRW', now, now + HOLD, b.consent);
    const made = await first(e, "SELECT id,method FROM plus_orders WHERE user_id=? AND status IN ('pending','processing')", user);
    if (!made || made.method !== 'bank') fail('pending');
    await run(e, 'INSERT OR REPLACE INTO plus_bank(order_id,user_id,depositor,name,created) VALUES(?,?,?,?,?)', made.id, user, depositor, String(name || '').slice(0, 60), now);
    if (e.DISCORD_FEEDBACK_CHANNEL) await sendDm(e, e.DISCORD_FEEDBACK_CHANNEL, `🏦 **계좌이체 입금 대기** · 입금자명 **${depositor.replace(/[*_`~|>@]/g, '')}** · ₩2,900 · ${String(name || user).replace(/[*_`~|>@]/g, '')}\n입금이 보이면 https://gms-hub.com/admin/bank/ 에서 확인을 눌러 주세요.`).catch(() => false);
  } else await run(e, 'UPDATE plus_bank SET depositor=? WHERE order_id=?', depositor, open.id);
  return bankPending(e, user);
}

export async function cancelBankOrder(e, user, id) {
  await run(e, "UPDATE plus_orders SET status='cancelled' WHERE id=? AND user_id=? AND method='bank' AND status='pending'", id, user);
}

// Owner page: list | confirm {id} | reject {id} | account {bank, holder, number}. Same key as the traffic dashboard.
export function plusStartedText(end) {
  const d = new Date(end + 9 * 3600000);
  return `✅ **GMS Hub Plus가 시작됐어요.** 입금 확인했어요. ${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일까지 써요.\n` +
    '• 가격 알림 개수 제한 없음: https://gms-hub.com/ko/alerts/\n' +
    '• 새 매물을 5분 기다리지 않고 바로 봐요: https://gms-hub.com/ko/tools/market/\n' +
    '• 시세보다 싼 매물 모음: https://gms-hub.com/ko/plus/\n' +
    '사이트에서 이 디스코드 계정으로 로그인해야 적용돼요.';
}

export async function handleBankAdmin(req, env, allowedOrigins) {
  const origin = req.headers.get('Origin') || '';
  const cors = { 'Access-Control-Allow-Origin': allowedOrigins.includes(origin) ? origin : allowedOrigins[0], 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
  const reply = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method' }, 405);
  const b = await req.json().catch(() => ({}));
  if (!env.DASH_TOKEN || typeof b.token !== 'string' || b.token.length > 256 || !(await sameSecret(b.token, env.DASH_TOKEN))) return reply({ error: 'forbidden' }, 403);
  await ensureBankTables(env);
  const now = Date.now(), id = typeof b.id === 'string' && b.id.length < 80 ? b.id : '';
  if (b.action === 'account') {
    const v = { bank: String(b.bank || '').trim().slice(0, 30), holder: String(b.holder || '').trim().slice(0, 30), number: String(b.number || '').replace(/[^\d-]/g, '').slice(0, 30) };
    if (!v.bank || !v.holder || v.number.replace(/-/g, '').length < 8) return reply({ error: 'account' }, 400);
    await run(env, "INSERT OR REPLACE INTO plus_settings(key,value) VALUES('bank',?)", JSON.stringify(v));
    return reply({ ok: true, account: v });
  }
  if (b.action === 'confirm' && id) {
    const o = await first(env, "SELECT * FROM plus_orders WHERE id=? AND method='bank' AND status IN ('pending','expired')", id);
    if (!o) return reply({ error: 'order' }, 404);
    // A buyer who still has days left gets the new month after them.
    const cur = await first(env, "SELECT MAX(period_end) AS until FROM plus_orders WHERE user_id=? AND status='paid' AND test=0", o.user_id);
    const start = Math.max(now, cur?.until || 0);
    const end = monthLater(start);
    await run(env, "UPDATE plus_orders SET status='paid',payment_key=?,period_start=?,period_end=? WHERE id=? AND status IN ('pending','expired')", `bank:${id}`, start, end, id);
    // The buyer hears it at once (12/15: the first bank buyer was switched to Plus and nobody told him).
    const dm = await dmChannel(env, o.user_id).then((c) => (c ? sendDm(env, c, plusStartedText(end)) : false)).catch(() => false);
    return reply({ ok: true, dm: !!dm });
  }
  if (b.action === 'reject' && id) { await run(env, "UPDATE plus_orders SET status='cancelled' WHERE id=? AND method='bank' AND status IN ('pending','expired')", id); return reply({ ok: true }); }
  if (b.action === 'list') {
    const { results } = await env.DB.prepare("SELECT o.id,o.user_id,o.status,o.created,o.expires,o.period_end,b.depositor,b.name FROM plus_orders o JOIN plus_bank b ON b.order_id=o.id WHERE o.method='bank' ORDER BY o.created DESC LIMIT 60").all();
    return reply({ orders: results, account: await bankAccount(env) });
  }
  return reply({ error: 'action' }, 400);
}
