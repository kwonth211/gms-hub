// Public, anonymous GETs only. Mutations and collector credentials never enter this cache.
// Keep every parameter used by the handler, and discard unrelated cache-busting parameters.
// Handlers use URLSearchParams.get(), so only the first value of a repeated key affects the response, except the keys
// in REPEATED (read with getAll), which keep every value in the key.
const REPEATED = new Set(['gte']);
const parameters = new Map([
  ['/votes', []], ['/prices', ['ids']], ['/prices/all', []], ['/prices/recent', []],
  ['/listings/recent', ['limit']], ['/market/top', []], ['/market/item', ['id']],
  ['/market/catalog', []],
  ['/market/listings', ['days', 'limit', 'page', 'state', 'sort', 'since', 'channel', 'room', 'item', 'ids', 'seller', 'exact', 'min', 'max', 'stat', 'val', 'opts', 'scroll', 'gte']],
  ['/market/reports', ['limit', 'page', 'days', 'item', 'kind', 'ids']],
  ['/market/history', ['id', 'opts', 'stat', 'val', 'scroll', 'gte']], ['/market/status', []], ['/rank', []], ['/rank/lookup', ['name']],
  ['/megaphones', ['id', 'after', 'limit', 'item', 'party']], ['/megaphones/stats', []], ['/scam', []],
  ['/free-megas', ['id', 'after', 'limit']], ['/market/scan-shops', ['days']], ['/report/raw', []], ['/news', []], ['/plus/summary', []]
]);
export async function cachedPublicResponse(req, load, ctx) {
  const url = new URL(req.url);
  if (req.method !== 'GET' || req.headers.has('Authorization') || !parameters.has(url.pathname) || !globalThis.caches?.default) return load();
  const query = new URLSearchParams(url.search);
  url.search = '';
  for (const name of parameters.get(url.pathname)) {
    if (url.pathname === '/market/scan-shops' && query.get(name) !== '7') continue;
    if (REPEATED.has(name)) for (const v of query.getAll(name)) url.searchParams.append(name, v);
    else if (query.has(name)) url.searchParams.set(name, query.get(name));
  }
  // Old history keys omitted option filters and may contain another option's prices.
  if (url.pathname === '/market/history') url.searchParams.set('__gms_history', 'options-v2');
  // Isolate the small allowlist of CORS origins without trusting arbitrary Origin values.
  const origin = req.headers.get('Origin') || '';
  const origins = ['https://gms-hub.com','https://www.gms-hub.com','http://localhost:8790','http://127.0.0.1:8790'];
  url.searchParams.set('__gms_cors', origins.includes(origin) ? origin : 'public');
  url.searchParams.sort();
  const key = new Request(url, { method: 'GET' });
  const cache = caches.default;
  const hit = await cache.match(key).catch(() => null);
  if (hit) { const response = new Response(hit.body, hit); response.headers.set('X-GMS-Cache', 'HIT'); return response; }
  // A second, day-long copy is the fallback when the database refuses (D1 "overloaded" lasts seconds to a minute,
  // 2026-12-13): the visitor gets the last good answer instead of an error.
  const staleUrl = new URL(url); staleUrl.searchParams.set('__gms_stale', '1');
  const staleKey = new Request(staleUrl, { method: 'GET' });
  const response = await load();
  if (response.status >= 500) {
    const old = await cache.match(staleKey).catch(() => null);
    if (old) { const r = new Response(old.body, old); r.headers.set('Cache-Control', 'public, max-age=30'); r.headers.set('X-GMS-Cache', 'STALE'); return r; }
  }
  if (response.ok && /\bpublic\b/.test(response.headers.get('Cache-Control') || '')) {
    const keep = new Response(response.clone().body, response); keep.headers.set('Cache-Control', 'public, max-age=86400');
    const write = Promise.all([cache.put(key, response.clone()), cache.put(staleKey, keep)]).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(write); else await write;
  }
  response.headers.set('X-GMS-Cache', 'MISS');
  return response;
}
