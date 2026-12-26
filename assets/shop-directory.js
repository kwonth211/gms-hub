// Scans use UTC timestamps from D1. Price and trade views only use the last day.
export function scanAge(shop, now = Date.now()) {
  const at = Date.parse(String(shop.at).replace(' ', 'T') + 'Z');
  return Number.isFinite(at) ? Math.max(0, now - at) : Infinity;
}
// Booths are ordered by shop.at (the last scan) and must print that same time (owner 12/26: a booth scanned a minute ago
// stood first but read "19 h ago"). The listing time below only decides "check stock" and the 24 h price views.
const checkedAt = shop => shop.seen && shop.seen < shop.at ? shop.seen : shop.at;
export const recentShop = (shop, now) => scanAge({ at:checkedAt(shop) }, now) < 86400000;
// Booths stand in every list for seven days by default (owner 12/24: "7일로하자"; do not shorten it). After 24 h they
// carry the last scan time and "check stock". NEAR_DAYS is only the optional filter button, off at first.
export const NEAR_DAYS = 3;
export const nearShop = (shop, now) => scanAge(shop, now) < NEAR_DAYS * 86400000;
export const visibleShop = (shop, now) => scanAge(shop, now) < 7 * 86400000 && !!shop.items?.length;
const normalize = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
// near: only the last three days; otherwise all seven.
export function searchShops(shops, query, near, labels, now = Date.now()) {
  const words = query.trim().split(/\s+/).filter(Boolean).map(normalize);
  return shops.filter(s => {
    if (!visibleShop(s, now) || (near && !nearShop(s, now))) return false;
    if (!words.length) return true;
    const shop = [s.seller, s.title, 'CH'+s.ch, 'FM'+s.room].map(normalize);
    return s.items.some(([id,,,sold]) => {
      const fields = !sold ? shop.concat(normalize(labels.get(id))) : shop;
      return words.every(w => fields.some(f => f.includes(w)));
    });
  });
}
