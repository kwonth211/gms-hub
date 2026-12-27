// The way to every map, from the game's own portals (data/map-portals.json, scripts/fetch-map-portals.py): the shortest walk
// from the nearest town. Used on map pages ("가는 길") and in Mushie's answers (assets/ask-kb.json).
export const TOWNS = { 1010: ['암허스트', 'Amherst'], 60: ['사우스페리', 'Southperry'], 10000000: ['리스항구', 'Lith Harbor'], 10001000: ['헤네시스', 'Henesys'], 10002000: ['엘리니아', 'Ellinia'],
  10003000: ['커닝시티', 'Kerning City'], 10004000: ['페리온', 'Perion'], 10005000: ['슬리피우드', 'Sleepywood'], 10007000: ['플로리나 비치', 'Florina Beach'] };
// Maps on the way that have no monsters, so no Korean name in data/monsters.json.
const BETWEEN = { 1012: '암허스트 거리', 10003004: '커닝시티 병원', 10003060: '지하철 매표소', 10001040: '헤네시스 시장', 10001050: '헤네시스 공원', 10002071: '엘리니아 북쪽 숲 나무 터널',
  10004133: '유적 발굴지 캠프', 10005080: '또 다른 입구' };

// Where a portal stands in its map, in words: only the ends and the floor, never a guess about scenery.
export function portalSpot([x, y], [x0, y0, x1, y1], ko) {
  const h = (x - x0) / Math.max(1, x1 - x0), v = (y - y0) / Math.max(1, y1 - y0);
  const side = h < 0.12 ? ['왼쪽 끝', 'far left'] : h < 0.38 ? ['왼쪽', 'left side'] : h > 0.88 ? ['오른쪽 끝', 'far right'] : h > 0.62 ? ['오른쪽', 'right side'] : ['가운데', 'middle'];
  const floor = v < 0.25 ? ['맨 위층', 'top floor'] : v > 0.75 ? ['맨 아래층', 'bottom floor'] : ['중간 층', 'middle floor'];
  return ko ? `${floor[0]} ${side[0]}` : `${floor[1]}, ${side[1]}`;
}

export function mapRoutes(portalMaps, nameOf) {
  const links = new Map();
  const add = (a, b, p) => { const m = links.get(a) || links.set(a, new Map()).get(a); if (!m.has(b) || (p && !m.get(b))) m.set(b, p); };
  for (const [id, m] of Object.entries(portalMaps)) for (const [x, y, to, type] of m.portals) if (portalMaps[to]) {
    add(id, String(to), { at: [x, y], hidden: type === 1 });
    // The client data drops a few portals; the one leading back proves the link, but not where it stands.
    add(String(to), id, null);
  }
  for (const [a, b, at, hidden] of Object.entries(portalMaps).flatMap(([id, m]) => (m.arrive || []).map(([to, x, y, type]) => [id, String(to), [x, y], type === 1]))) if (links.get(a)?.has(b) && !links.get(a).get(b)) links.get(a).set(b, { at, hidden });
  const from = new Map(), queue = Object.keys(TOWNS).filter((t) => portalMaps[t]);
  for (const t of queue) from.set(t, null);
  for (let i = 0; i < queue.length; i++) for (const b of [...(links.get(queue[i]) || new Map()).keys()]) if (!from.has(b)) { from.set(b, queue[i]); queue.push(b); }
  const out = new Map();
  for (const id of queue) {
    if (TOWNS[id]) continue;
    const path = [id];
    while (from.get(path[0])) path.unshift(from.get(path[0]));
    const names = path.map((k) => (TOWNS[k] ? { ko: TOWNS[k][0], en: TOWNS[k][1] } : BETWEEN[k] ? { ko: BETWEEN[k], en: portalMaps[k].name } : nameOf(Number(k)) || { ko: portalMaps[k].name, en: portalMaps[k].name }));
    // Entrances with no visible portal: say where to press up.
    const hidden = path.slice(0, -1).map((k, i) => ({ k, i, p: links.get(k).get(path[i + 1]) })).filter(({ p }) => p?.hidden).map(({ k, i, p }) => ({ in: names[i], to: names[i + 1], ko: portalSpot(p.at, portalMaps[k].box, true), en: portalSpot(p.at, portalMaps[k].box, false) }));
    out.set(Number(id), { ids: path.map(Number), names, hidden });
  }
  return out;
}
export const routeText = (r, lang) => {
  const ko = lang === 'ko';
  return r.names.map((n) => n[lang]).join(' → ') + (r.hidden.length ? (ko ? `\n🚪 포탈 표시가 없는 입구${r.hidden.map((h) => `\n- ${h.in.ko} ${h.ko}에서 ↑ → ${h.to.ko}`).join('')}` : `\n🚪 Unmarked entrances${r.hidden.map((h) => `\n- ${h.in.en}, ${h.en}: press ↑ → ${h.to.en}`).join('')}`) : '');
};
