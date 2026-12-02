// Which listings an item's headline price is made of (owner 2026-12-02: "가격 매길 때 옵션이나 n상까지 같이 보고").
// Equipment of one name is many goods: a +5 earring sells for 300 times a clean one, and a piece whose scrolls all
// failed sells under it. So the price of a piece of equipment is the price of its clean copies (no scroll used):
// those are what "the item" means when nobody names options. Scrolled or failed copies never enter it; they are
// priced by filtering on their own options. Listings whose options were not read count only while fewer than
// MIN_CLEAN clean copies are around (thin items, cash gear without options), so an item does not lose its price.
// Shared by the worker (item_market, item_daily, /prices) and the pages, so both say the same number.
export const MIN_CLEAN = 3;
export const isEquip = (item) => item >= 1000000 && item < 2000000;

const parsed = (o) => {
  if (!o) return null;
  if (typeof o === 'object') return o;
  try { return JSON.parse(o); } catch { return null; }
};
// 'clean' = no scroll used, 'scrolled' = at least one scroll used (passed or failed), 'unknown' = options not read.
export function scrollState(opts) {
  const o = parsed(opts);
  if (!o) return 'unknown';
  if (o.ups > 0 || o.used > 0) return 'scrolled';
  if (o.used === 0 || o.clean === true) return 'clean';
  return 'unknown';
}
// The rows (any shape with item and opts) a price of `item` is computed from. Non-equipment is returned as is.
export function priceRows(item, rows, optsOf = (r) => r.opts) {
  if (!isEquip(item)) return rows;
  const states = rows.map((r) => scrollState(optsOf(r)));
  const clean = rows.filter((_, i) => states[i] === 'clean');
  if (clean.length >= MIN_CLEAN) return clean;
  return rows.filter((_, i) => states[i] !== 'scrolled');
}
// Does this one listing belong to its item's headline price? (For tags like "cheap" next to a single listing.)
export const inPriceBasis = (item, opts) => !isEquip(item) || scrollState(opts) === 'clean';
// A piece whose every scroll failed: fewer slots and no gain, so it is worth less than a clean one. A price alert
// for the item ("tell me when it is under X") must not fire on it.
export const failedOnly = (item, opts) => {
  if (!isEquip(item)) return false;
  const o = parsed(opts);
  return !!o && o.used > 0 && !(o.ups > 0);
};
