// Build-time snapshots for pages whose live part is drawn by the browser, so the page a crawler or a no-JS reader gets
// still has real content: the rank page's top characters and class split, and the megaphone page's most-shouted items.
// The deploy workflow runs this before each build; a failed fetch keeps the committed files.
import { readFileSync, writeFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../site.config.json', import.meta.url), 'utf8'));
const get = async (path) => {
  const r = await fetch(`${config.voteApi}${path}`, { headers: process.env.GMS_READ_KEY ? { 'X-Gms-Key': process.env.GMS_READ_KEY } : {}, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
};
const save = (name, data) => writeFileSync(new URL(`../data/${name}`, import.meta.url), `${JSON.stringify(data)}\n`);

try {
  const rank = await get('/rank');
  const rows = rank.rows || [];
  const count = (key) => Object.entries(rows.reduce((o, r) => ((o[r[key]] = (o[r[key]] || 0) + 1), o), {})).sort((a, b) => b[1] - a[1]);
  save('rank-snapshot.json', {
    at: rank.at, stats: { characters: rank.stats?.characters, highest_level: rank.stats?.highest_level },
    top: rows.slice(0, 30).map((r) => ({ rank: r.rank, name: r.name, job: r.job, family: r.family, level: r.level, fame: r.fame })),
    jobs: count('job'), families: count('family'),
    levels: rows.length ? { min: rows.at(-1).level, max: rows[0].level, median: rows[Math.floor(rows.length / 2)].level } : null
  });
  console.log(`rank snapshot: ${rows.length} rows`);
} catch (e) { console.warn(`rank snapshot kept: ${e.message}`); }

try {
  const s = await get('/megaphones/stats');
  save('mega-snapshot.json', { at: s.at, today: s.today, items: (s.items || []).slice(0, 12) });
  console.log(`megaphone snapshot: ${(s.items || []).length} items`);
} catch (e) { console.warn(`megaphone snapshot kept: ${e.message}`); }

// Population page (/population/): the worker's 'population' snapshot when it is there; until then (or when it fails) the
// same numbers put together from the daily rollups, the ranking and the megaphone stats, merged over the committed file
// so days older than the 15 the rollup route returns are not lost.
try {
  const { mergePopulation } = await import('../worker/src/population.js');
  const file = new URL('../data/population-snapshot.json', import.meta.url);
  let kept = null;
  try { kept = JSON.parse(readFileSync(file, 'utf8')); } catch { /* first run */ }
  let data = await get('/population').catch(() => null);
  if (data?.days?.length) data = mergeKept(kept, data);
  else {
    const [raw, rank, megaStats, cat] = await Promise.all([get('/report/raw'), get('/rank'), get('/megaphones/stats'), get('/market/catalog').catch(() => null)]);
    data = mergePopulation(kept, { megaStats, rank, shops: Number(cat?.stats?.shops), megaDays: raw.mega || [], rankDays: (raw.rank || []).filter((r) => !r.live) });
  }
  save('population-snapshot.json', data);
  console.log(`population snapshot: ${data.days.length} days, ${data.hours.length} hours`);
} catch (e) { console.warn(`population snapshot kept: ${e.message}`); }

// The worker copy wins day by day; days only the committed file still has (older than the worker's) stay.
function mergeKept(kept, live) {
  const days = new Map((kept?.days || []).map((d) => [d.day, d]));
  for (const d of live.days) days.set(d.day, { ...(days.get(d.day) || {}), ...d });
  const hours = new Map((kept?.hours || []).map((h) => [h.h, h]));
  for (const h of live.hours) hours.set(h.h, { ...(hours.get(h.h) || {}), ...h });
  return { ...live, days: [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1)), hours: [...hours.values()].sort((a, b) => (a.h < b.h ? -1 : 1)).slice(-14 * 24) };
}
