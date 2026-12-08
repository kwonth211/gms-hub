// "Is Classic World dying?" (/population/): one small snapshot 'population' that keeps, past the 48-hour megaphone
// prune, the few numbers that show how many people play:
// - days: per UTC day, megaphones and the people who sent them (from the daily 'mega-day:*' rollups), characters on
//   both worlds and the level spread of the top 1,000 (from the 'rank' snapshot / 'rank-day:*' rollups), and the
//   number of shops open in the Free Market over the last day (the 'market-shops' value, already kept by the catalog).
// - hours: per UTC hour for the last 14 days, megaphones and people sending them (from 'mega-stats'), plus the shop count.
// Made by the hourly cron run only (index.js `heavy`, right after megaphone-stats): it reads a handful of snapshot rows,
// never the megaphones or listings tables. GET /population serves the stored copy.
const HOUR_KEEP = 14 * 24;
const DAY_KEEP = 400;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

// Level spread of a ranking's top 1,000: how many are 90+, 85+, and the lowest level that still makes it.
function topSpread(rows) {
  if (!rows?.length) return {};
  return { top90: rows.filter((r) => r.level >= 90).length, top85: rows.filter((r) => r.level >= 85).length, cut: rows.at(-1).level };
}
// The same from a rank-day rollup, which only kept 5-level bands.
function bandSpread(levels) {
  if (!levels) return {};
  const at = (min) => Object.entries(levels).reduce((s, [b, n]) => s + (Number(b) >= min ? n : 0), 0);
  const bands = Object.keys(levels).map(Number);
  return { top90: at(90), top85: at(85), cutBand: bands.length ? Math.min(...bands) : null };
}

// Pure merge, so tests run without a database. `kept` is the stored snapshot (or null), the rest what this run read.
export function mergePopulation(kept, { now = Date.now(), megaStats = null, shops = null, rank = null, megaDays = [], rankDays = [] } = {}) {
  const days = new Map((kept?.days || []).map((d) => [d.day, { ...d }]));
  const day = (d) => days.get(d) || days.set(d, { day: d }).get(d);
  // Daily megaphone rollups are final once written; a day already counted keeps its numbers.
  for (const m of megaDays) if (m?.day) Object.assign(day(m.day), { msgs: m.n, senders: m.nicks });
  for (const r of rankDays) {
    if (!r?.day) continue;
    const d = day(r.day);
    if (d.chars == null && r.characters != null) d.chars = r.characters;
    if (d.top90 == null) Object.assign(d, bandSpread(r.levels));
  }
  const today = dayOf(now);
  if (rank?.stats?.characters) {
    const w = rank.stats.by_world || {};
    Object.assign(day(today), {
      chars: rank.stats.characters,
      ...(w.windia?.characters ? { windia: w.windia.characters } : {}),
      ...(w.zenith?.characters ? { zenith: w.zenith.characters } : {}),
      highest: rank.stats.highest_level ?? null,
      ...topSpread(rank.rows),
    });
  }
  if (Number.isFinite(shops) && shops > 0) day(today).shops = shops;

  // Hours: whole hours only (the current one is still filling), newest values win.
  const hours = new Map((kept?.hours || []).map((h) => [h.h, { ...h }]));
  const thisHour = new Date(now).toISOString().slice(0, 13);
  for (const h of megaStats?.hourly || []) {
    if (h.h >= thisHour) continue;
    hours.set(h.h, { ...(hours.get(h.h) || {}), h: h.h, msgs: h.n, ...(h.nicks != null ? { senders: h.nicks } : {}) });
  }
  if (Number.isFinite(shops) && shops > 0) {
    const prev = new Date(now - 3600000).toISOString().slice(0, 13);
    hours.set(prev, { ...(hours.get(prev) || { h: prev }), shops });
  }
  const sortedDays = [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-DAY_KEEP);
  const sortedHours = [...hours.values()].sort((a, b) => (a.h < b.h ? -1 : 1)).slice(-HOUR_KEEP);
  return {
    at: new Date(now).toISOString(),
    days: sortedDays,
    hours: sortedHours,
    now: {
      chars: rank?.stats?.characters ?? kept?.now?.chars ?? null,
      windia: rank?.stats?.by_world?.windia?.characters ?? kept?.now?.windia ?? null,
      zenith: rank?.stats?.by_world?.zenith?.characters ?? kept?.now?.zenith ?? null,
      highest: rank?.stats?.highest_level ?? kept?.now?.highest ?? null,
      msgs24: megaStats?.today?.n ?? kept?.now?.msgs24 ?? null,
      senders24: megaStats?.today?.nicks ?? kept?.now?.senders24 ?? null,
      shops: Number.isFinite(shops) && shops > 0 ? shops : kept?.now?.shops ?? null,
    },
  };
}

const readJson = async (env, key) => {
  const row = await env.DB.prepare('SELECT json FROM snapshots WHERE key = ?').bind(key).first().catch(() => null);
  return row ? JSON.parse(row.json) : null;
};

// Hourly cron job. Daily rollups are read only for days the snapshot does not have yet (a few rows; the first run reads
// all of them once).
export async function refreshPopulation(env, now = Date.now()) {
  const kept = await readJson(env, 'population');
  const [megaStats, shops, rank] = [await readJson(env, 'mega-stats'), await readJson(env, 'market-shops'), await readJson(env, 'rank')];
  const lastMega = [...(kept?.days || [])].reverse().find((d) => d.msgs != null)?.day || '';
  const lastRank = [...(kept?.days || [])].reverse().find((d) => d.chars != null && d.day < dayOf(now))?.day || '';
  const newer = async (prefix, after) => {
    const { results } = await env.DB.prepare('SELECT json FROM snapshots WHERE key > ? AND key < ?').bind(`${prefix}:${after}`, `${prefix}:~`).all();
    return results.map((r) => JSON.parse(r.json));
  };
  const megaDays = await newer('mega-day', lastMega);
  const rankDays = await newer('rank-day', lastRank);
  const data = mergePopulation(kept, { now, megaStats, shops: Number(shops), rank, megaDays, rankDays });
  await env.DB.prepare("INSERT OR REPLACE INTO snapshots (key,json,at) VALUES ('population',?,datetime('now'))").bind(JSON.stringify(data)).run();
  return data;
}
