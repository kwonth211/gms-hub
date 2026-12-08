// The cron handler runs end to end with a fake database: a missing import or typo inside any job (12/08: refreshDeals
// was not imported and every heavy job stopped) must fail here, not in production.
import test from 'node:test';
import assert from 'node:assert/strict';

test('scheduled() runs every job without a ReferenceError or TypeError', async () => {
  const { default: worker } = await import('../worker/src/index.js');
  const stmt = { bind() { return stmt; }, first: async () => null, all: async () => ({ results: [] }), run: async () => ({}), raw: async () => [] };
  const env = { DB: { prepare: () => stmt, batch: async () => [] } };
  const realFetch = globalThis.fetch, realTimeout = globalThis.setTimeout;
  globalThis.fetch = async () => new Response('{}');
  globalThis.setTimeout = (f) => realTimeout(f, 0);
  const errors = [];
  const origLog = console.log;
  console.log = (...a) => { const s = a.join(' '); if (/ReferenceError|TypeError: \w+ is not a function|is not defined/.test(s)) errors.push(s); };
  try {
    for (const hour of [1, 12, 16]) for (const minute of [0, 30]) {
      const jobs = [];
      const realNow = Date.now; Date.now = () => Date.UTC(2026, 11, 8, hour, minute, 5);
      try {
        await worker.scheduled({ scheduledTime: Date.now() }, env, { waitUntil: (p) => jobs.push(p) });
        for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected' && /ReferenceError|is not defined|is not a function/.test(String(r.reason))) errors.push(String(r.reason));
      } finally { Date.now = realNow; }
    }
  } finally { globalThis.fetch = realFetch; globalThis.setTimeout = realTimeout; console.log = origLog; }
  assert.deepEqual(errors, []);
});
