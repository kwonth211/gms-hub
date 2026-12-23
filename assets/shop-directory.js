// Scans use UTC timestamps from D1. Price and trade views only use the last day.
export function scanAge(shop, now = Date.now()) {
  const at = Date.parse(String(shop.at).replace(' ', 'T') + 'Z');
  return Number.isFinite(at) ? Math.max(0, now - at) : Infinity;
}
// Duplicate submissions can update a booth before its listing timestamp catches up.
export const checkedAt = shop => shop.seen && shop.seen < shop.at ? shop.seen : shop.at;
export const recentShop = (shop, now) => scanAge({ at:checkedAt(shop) }, now) < 86400000;
// Booths stand in the lists for three days by default (owner 12/23: "3일동안은 보이게해야 유저들이 스캔을 할텐데"), so a
// scan pays off longer than a day. After 24 h they carry the last scan time and "check stock".
export const SHOW_DAYS = 3;
export const shownShop = (shop, now) => scanAge(shop, now) < SHOW_DAYS * 86400000;
export const visibleShop = (shop, now) => scanAge(shop, now) < 7 * 86400000 && !!shop.items?.length;
const normalize = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
// near: only the default three days; otherwise all seven.
export function searchShops(shops, query, near, labels, now = Date.now()) {
  const words = query.trim().split(/\s+/).filter(Boolean).map(normalize);
  return shops.filter(s => {
    if (!visibleShop(s, now) || (near && !shownShop(s, now))) return false;
    if (!words.length) return true;
    const shop = [s.seller, s.title, 'CH'+s.ch, 'FM'+s.room].map(normalize);
    return s.items.some(([id,,,sold]) => {
      const fields = !sold ? shop.concat(normalize(labels.get(id))) : shop;
      return words.every(w => fields.some(f => f.includes(w)));
    });
  });
}
