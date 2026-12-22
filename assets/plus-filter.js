// 급매 레이더 검색·필터 (owner 2026-12-15 "검색이라든가 필터링 보강"): pure functions so tests can run them in node.
// meta(item) comes from item-tips.json: [ko, en, cat, sub, lv, job, ...]; job is the client bitmask (0 = every job).
export const JOBS = { warrior: 1, magician: 2, bowman: 4, thief: 8 };
export const KINDS = ['weapon', 'armor', 'acc', 'scroll', 'other'];

export function kindOf(item) {
  const g = Math.floor(item / 10000);
  if (g >= 130 && g < 170) return 'weapon';
  if (item < 2000000 && [100, 104, 105, 106, 107, 108, 109, 110].includes(g)) return 'armor';
  if (item < 2000000) return 'acc';
  if (g === 204) return 'scroll';
  return 'other';
}

export function metaOf(tips, item) {
  const x = tips?.items?.[item];
  return x ? { ko: x[0] || '', en: x[1] || '', lv: Number(x[4]) || 0, job: Number(x[5]) || 0 } : { ko: '', en: '', lv: 0, job: 0 };
}

const num = (v) => { const n = Number(String(v ?? '').replace(/[^\d]/g, '')); return n > 0 ? n : 0; };

// f: { q, kind, job, lv, max, min } as read from the form; empty values mean "any".
export function filterDeals(deals, f, meta) {
  const q = String(f.q || '').trim().toLowerCase(), lv = num(f.lv), max = num(f.max), min = num(f.min), bit = JOBS[f.job] || 0;
  return deals.filter((d) => {
    if (min && d.discount < min) return false;
    if (max && d.price > max) return false;
    if (f.kind && kindOf(d.item) !== f.kind) return false;
    const m = meta(d.item);
    // Job and level limits only apply to gear; a scroll or a chair fits everyone.
    if (d.item < 2000000) {
      if (bit && m.job && !(m.job & bit)) return false;
      if (lv && m.lv > lv) return false;
    }
    if (q && ![d.name, m.ko, m.en, d.seller].some((s) => String(s || '').toLowerCase().includes(q))) return false;
    return true;
  });
}

export function sortDeals(list, sort) {
  return list.sort(sort === 'discount' ? (a, b) => b.discount - a.discount : sort === 'recent' ? (a, b) => b.seen.localeCompare(a.seen) : (a, b) => b.saving - a.saving);
}

export function jobLabel(job, ko) {
  if (!job) return ko ? '모든 직업' : 'All jobs';
  const n = { 1: ['전사', 'Warrior'], 2: ['마법사', 'Magician'], 4: ['궁수', 'Bowman'], 8: ['도적', 'Thief'], 16: ['해적', 'Pirate'] };
  return Object.entries(n).filter(([b]) => job & Number(b)).map(([, v]) => v[ko ? 0 : 1]).join('·');
}

// "마력 10 · 크리 5 · 주문서 4번 성공 · 업횟 0": what this copy has, so a good roll reads as one (owner 2026-12-23).
const STAT = { PAD: ['공격력', 'ATT'], MAD: ['마력', 'M.ATT'], STR: ['STR', 'STR'], DEX: ['DEX', 'DEX'], INT: ['INT', 'INT'], LUK: ['LUK', 'LUK'] };
export function optText(o, ko) {
  if (!o?.stats) return '';
  const list = Object.keys(STAT).filter((k) => o.stats[k]).map((k) => `${STAT[k][ko ? 0 : 1]} ${o.stats[k]}`);
  if (!list.length && o.stats.PDD) list.push(`${ko ? '방어력' : 'DEF'} ${o.stats.PDD}`);
  if (o.ups > 0) list.push(ko ? `주문서 ${o.ups}번 성공` : `${o.ups} scrolls passed`);
  if (Number.isInteger(o.slots)) list.push(ko ? `업횟 ${o.slots}` : `${o.slots} upgrades left`);
  return list.join(' · ');
}
