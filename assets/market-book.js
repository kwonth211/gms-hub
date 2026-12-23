// The per-type sheets of the market workbook (assets/xlsx-live.js): one sheet for each category button on the market page,
// and in it the most traded items of every sub-category (Claw, Bow, Gloves...), so a player can keep just the types they
// trade. Built from the catalog snapshot the page already has.
import { categoryOf } from './market-catalog.js';

export const PER_TYPE = 30;
export const GROUPS = [['weapon', '무기', 'Weapons'], ['equip', '장비', 'Equips'], ['scroll', '주문서', 'Scrolls'], ['stars', '표창', 'Stars'], ['other', '소비·기타', 'Use & other'], ['cash', '캐시', 'Cash']];

// rows: catalog items; items: Map(id -> { cat, sub }). Returns [{ key, name, list: [{ rank, row }] }], types with the most
// records first (looks-only cash gear last) and each type's items by records. Groups with nothing on record are left out.
export function typeGroups(rows, items, ko) {
  const groups = new Map(GROUPS.map(([key]) => [key, new Map()]));
  for (const row of rows) {
    const it = items.get(row.item);
    if (!it) continue;
    const types = groups.get(categoryOf({ id: row.item, cat: it.cat })), sub = it.sub || '';
    types.get(sub)?.push(row) || types.set(sub, [row]);
  }
  const n = (r) => r.records || 0, total = (list) => list.reduce((s, r) => s + n(r), 0);
  return GROUPS.map(([key, k, e]) => ({ key, name: ko ? k : e,
    list: [...groups.get(key)].sort(([x, a], [y, b]) => (x === 'Cash') - (y === 'Cash') || total(b) - total(a)).flatMap(([, list]) => list.sort((a, b) => n(b) - n(a)).slice(0, PER_TYPE).map((row, i) => ({ rank: i + 1, row }))) }))
    .filter((g) => g.list.length);
}

// The sheet of the category picked on the page opens first.
export const pickedFirst = (sheets, key) => (key && sheets.some((s) => s.key === key) ? [...sheets.filter((s) => s.key === key), ...sheets.filter((s) => s.key !== key)] : sheets);
