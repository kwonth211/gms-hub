// 상점 조회수 (owner 2026-12-13): count one view of a seller's shop per browser per day (the worker also counts one per
// person). Returns today's viewer count, or null when it could not be counted.
export async function countView(api, seller) {
  if (!api || !seller) return null;
  const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10), key = `gms_shop_seen_${day}`;
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem(key) || '[]'); } catch {}
  const name = String(seller).toLowerCase();
  if (seen.includes(name)) {
    const r = await fetch(`${api}/market/shop-views?n=${encodeURIComponent(seller)}`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    return r?.today ?? null;
  }
  // text/plain keeps it a simple request (no CORS preflight); the worker reads the JSON body anyway.
  const r = await fetch(`${api}/market/shop-view`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ seller }) }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  if (r) {
    try {
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith('gms_shop_seen_') && k !== key) localStorage.removeItem(k); }
      localStorage.setItem(key, JSON.stringify([...seen, name].slice(-200)));
    } catch {}
  }
  return r?.today ?? null;
}
