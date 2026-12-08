import test from 'node:test';
import assert from 'node:assert/strict';
import { mergePopulation, refreshPopulation } from '../worker/src/population.js';
import { populationFacts, populationView, fullMegaDays } from '../assets/population-view.js';

const now = Date.parse('2026-12-08T06:20:00Z');
const rank = { stats: { characters: 450304, highest_level: 94, by_world: { windia: { characters: 434431 }, zenith: { characters: 15873 } } }, rows: [{ level: 94 }, { level: 91 }, { level: 85 }] };

test('population: merges daily rollups, today\'s ranking, whole hours and the shop count', () => {
  const d = mergePopulation(null, { now, rank, shops: 14424,
    megaStats: { today: { n: 6550, nicks: 3094 }, hourly: [{ h: '2026-12-08T04', n: 368, nicks: 200 }, { h: '2026-12-08T06', n: 7, nicks: 5 }] },
    megaDays: [{ day: '2026-12-06', n: 6861, nicks: 3060 }], rankDays: [{ day: '2026-12-06', characters: 443476, levels: { 85: 565, 90: 435 } }] });
  assert.deepEqual(d.days.map((x) => x.day), ['2026-12-06', '2026-12-08']);
  assert.deepEqual(d.days[0], { day: '2026-12-06', msgs: 6861, senders: 3060, chars: 443476, top90: 435, top85: 1000, cutBand: 85 });
  assert.equal(d.days[1].windia, 434431); assert.equal(d.days[1].top90, 2); assert.equal(d.days[1].cut, 85); assert.equal(d.days[1].shops, 14424);
  // The current hour is still filling and stays out; the shop count goes on the hour that just closed.
  assert.deepEqual(d.hours, [{ h: '2026-12-08T04', msgs: 368, senders: 200 }, { h: '2026-12-08T05', shops: 14424 }]);
  assert.equal(d.now.senders24, 3094);
  // A later run keeps what the first stored.
  const e = mergePopulation(d, { now: now + 3600000 });
  assert.equal(e.days.length, 2); assert.equal(e.now.chars, 450304);
});

test('population: the cron job reads snapshot rows only and stores one', async () => {
  const sqls = [];
  const env = { DB: { prepare: (sql) => ({ bind: (...a) => ({
    first: async () => { sqls.push(sql); return a[0] === 'rank' ? { json: JSON.stringify(rank) } : null; },
    all: async () => { sqls.push(sql); return { results: [] }; },
    run: async () => { sqls.push(sql); } }) }) } };
  await refreshPopulation(env, now);
  assert.ok(sqls.every((s) => /snapshots/.test(s)), sqls.join('\n'));
  assert.ok(sqls.some((s) => s.startsWith('INSERT OR REPLACE') && s.includes("'population'")));
});

test('population view: partial megaphone days stay out, the answer follows the week', () => {
  const days = Array.from({ length: 15 }, (_, i) => ({ day: `2026-11-${String(10 + i).padStart(2, '0')}`, senders: i === 0 ? 900 : i < 8 ? 3000 : 2000, chars: 1000 + i * 100 }));
  assert.equal(fullMegaDays(days).length, 14);
  const f = populationFacts({ days });
  assert.equal(f.trend, 'down'); assert.equal(f.newPerDay, 100);
  assert.match(populationView({ days, hours: [], now: {}, at: '2026-11-24T00:00:00Z' }, 'ko'), /줄고 있어요/);
  const up = days.map((d, i) => ({ ...d, senders: i < 8 ? 2000 : 3000 }));
  assert.match(populationView({ days: up, hours: [], now: {} }, 'en'), /not dying/);
});
