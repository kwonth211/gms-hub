// Local test server for the option price question (owner 2026-12-15: "배포하지 말고 로컬에 띄워"). Serves dist/ and
// answers /ask-price on this Mac: Gemini reads the question (key ~/.config/gms-hub/gemini-key), prices come from the live
// public listings API, the daily count is kept in memory. Every other API path is passed to the live worker.
//   GMS_API=http://localhost:8790 node scripts/build.mjs && node scripts/ask-local.mjs [--plus] [--guest]
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { askKey, parseQuestion, cleanParse, findItem, priceAnswer, answerText, kbRoute, ASK_LOGIN, ASK_PLUS } from '../worker/src/ask-price.js';

const ROOT = path.resolve('dist'), LIVE = 'https://gms-hub-votes.kwonth211.workers.dev';
const KEY = fs.readFileSync(path.join(os.homedir(), '.config/gms-hub/gemini-key'), 'utf8').trim();
const ITEMS = JSON.parse(fs.readFileSync('data/items.json', 'utf8')).items;
const PLUS = process.argv.includes('--plus'), GUEST = process.argv.includes('--guest');
const LIMIT = process.argv.includes("--unlimited") ? 9999 : PLUS ? ASK_PLUS : ASK_LOGIN;
let used = 0;
const seen = new Set();
const SITE = { Origin: 'https://gms-hub.com', 'Sec-Fetch-Site': 'cross-site', Referer: 'https://gms-hub.com/ko/', 'User-Agent': 'Mozilla/5.0 Chrome/131' };
const call = (model, body) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
  method: 'POST', headers: { 'x-goog-api-key': KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain', '.xml': 'application/xml', '.ico': 'image/x-icon' };

async function ask(q, lang, prev) {
  if (/[a-z]{3}/i.test(String(q || '')) && !/[가-힣]/.test(String(q || ''))) lang = 'en'; else if (/[가-힣]/.test(String(q || ''))) lang = 'ko';
  const ko = lang !== 'en';
  const allowance = () => ({ plus: PLUS, limit: LIMIT, used, left: Math.max(0, LIMIT - used) });
  const key = askKey(q, prev), again = seen.has(key);
  if (used >= LIMIT && !again) return [429, { error: 'quota', allowance: allowance(), text: ko ? `오늘 질문 ${LIMIT}번을 다 썼어요.` : `You used all ${LIMIT} questions today.` }];
  const p = await parseQuestion({ GEMINI_KEY: KEY }, String(q || '').slice(0, 200), call, prev && typeof prev === 'object' ? cleanParse(JSON.stringify(prev)) : null);
  if (!p) return [200, { error: 'busy', allowance: allowance(), text: ko ? '지금은 질문을 읽지 못했어요. 잠시 뒤 다시 물어봐 주세요.' : 'Could not read the question right now.' }];
  if (!again) { used++; seen.add(key); }
  p.q = String(q || '');
  if (p.intent !== 'price') {
    const r = kbRoute(JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/ask-kb.json'), 'utf8')), p, ko, ITEMS);
    if (r) return [200, { ...r, allowance: allowance() }];
  }
  const item = findItem(ITEMS, p);
  if (!item) return [200, { error: 'item', parsed: p, allowance: allowance(), text: ko ? `아이템 이름을 못 찾았어요${p.item_ko ? ` (${p.item_ko})` : ''}. 게임 속 정식 이름으로 다시 물어봐 주세요.` : 'Could not find that item.' }];
  const r = await fetch(`${LIVE}/market/listings?item=${item.id}&state=all&days=30&limit=100`, { headers: SITE }).then((x) => x.json());
  let rows = r.rows || [];
  if (p.clean === true) {
    const c = await fetch(`${LIVE}/market/listings?item=${item.id}&state=all&days=7&limit=100&sort=price`, { headers: SITE }).then((x) => x.json()).catch(() => ({ rows: [] }));
    const seen = new Set(rows.map((x) => x.id));
    rows = [...rows, ...(c.rows || []).filter((x) => !seen.has(x.id))];
  }
  const a = priceAnswer(rows, p);
  return [200, { ok: true, parsed: p, item, allowance: allowance(), text: answerText(item, p, a, ko, `https://gms-hub.com/${ko ? 'ko' : 'en'}/market/?item=${item.id}`) }];
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/ask-price') {
      if (GUEST) { res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end('{"error":"login"}'); }
      const [status, body] = req.method === 'POST'
        ? await ask(...(await new Promise((ok) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { const j = JSON.parse(b || '{}'); ok([j.q, j.lang, j.prev]); }); })))
        : [200, { allowance: { plus: PLUS, limit: LIMIT, used, left: Math.max(0, LIMIT - used) } }];
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(body));
    }
    let file = path.join(ROOT, decodeURIComponent(url.pathname));
    if (file.startsWith(ROOT) && fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (file.startsWith(ROOT) && fs.existsSync(file)) {
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      return fs.createReadStream(file).pipe(res);
    }
    if (url.pathname === '/') { res.writeHead(302, { Location: '/ko/lab/ask/' }); return res.end(); }
    // Not a file: an API path, read from the live worker (GET only).
    if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
    const r = await fetch(LIVE + url.pathname + url.search, { headers: SITE });
    res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/json' });
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { res.writeHead(500); res.end(String(e)); }
}).listen(8790, () => console.log(`http://localhost:8790/ko/lab/ask/  (${GUEST ? 'guest' : PLUS ? 'Plus 50' : 'login 5'} a day)`));
