// 상점 조회수 (owner 2026-12-13; 12/14 "사람이 클릭할 때마다 카운트 증가"): every time someone opens a seller's shop it
// counts once. Returns today's view count, or null when it could not be counted.
export async function countView(api, seller) {
  if (!api || !seller) return null;
  // text/plain keeps it a simple request (no CORS preflight); the worker reads the JSON body anyway.
  const r = await fetch(`${api}/market/shop-view`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ seller }) }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  return r?.today ?? null;
}
