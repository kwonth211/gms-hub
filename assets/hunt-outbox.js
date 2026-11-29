import { fingerprint } from './account-sync.js';

// One request per run at a time. The log is the durable queue; timers only wake it up.
export function createHuntOutbox({ find, payload, persist, send, report = () => {}, redraw = () => {},
  enabled = () => true, online = () => true, later = setTimeout, cancel = clearTimeout }) {
  const states = new Map();
  const schedule = (id, state, delay) => {
    cancel(state.timer);
    state.timer = later(() => flush(id, state), delay);
  };
  function queue(row) {
    if (!enabled() || !row) return;
    row.autoPending = true;
    persist();
    let state = states.get(row.id);
    if (!state) { state = { failures: 0, running: false }; states.set(row.id, state); }
    if (!state.running) schedule(row.id, state, 1200);
  }
  async function flush(id, state) {
    state.timer = null;
    const row = find(id);
    if (!row?.autoPending || !enabled()) { states.delete(id); return; }
    if (!online()) { schedule(id, state, 30000); return; }
    const body = payload(row);
    if (!body) { states.delete(id); return; } // Missing conditions wait for an edit, not a retry loop.
    const signature = JSON.stringify(body), digest = fingerprint(signature);
    if (row.autoShared === digest) { row.autoPending = false; persist(); states.delete(id); return; }
    state.running = true;
    const controller = new AbortController();
    let timeout, outcome = 'network', status = 0, success = false;
    try {
      success = await Promise.race([
        (async () => {
          const response = await send(signature, controller.signal);
          status = response.status;
          outcome = response.ok ? 'ok' : status === 429 ? 'rate_limit' : status >= 500 ? 'http_5xx' : 'http_4xx';
          if (!response.ok) return false;
          const accepted = (await response.json()).ok === true;
          if (!accepted) outcome = 'bad_response';
          return accepted;
        })(),
        new Promise((_, reject) => { timeout = later(() => { outcome = 'timeout'; controller.abort(); reject(new Error('timeout')); }, 15000); })
      ]);
    } catch { if (outcome === 'ok') outcome = 'bad_response'; }
    finally { cancel(timeout); state.running = false; }
    try { report(outcome, { how: `${state.failures ? 'retry' : 'first'}-${status || 0}` }); } catch { /* telemetry never blocks the queue */ }
    const current = find(id);
    if (!current) { states.delete(id); return; }
    const unchanged = JSON.stringify(payload(current)) === signature;
    if (success && unchanged) {
      current.autoShared = digest; current.autoPending = false;
      persist(); redraw(); states.delete(id); return;
    }
    current.autoPending = true; persist();
    if (!unchanged) { state.failures = 0; schedule(id, state, 1200); return; }
    // Invalid input waits for an edit. Daily limits retry hourly; transient failures back off to five minutes.
    if (outcome === 'http_4xx' && status !== 408) { states.delete(id); return; }
    state.failures++;
    schedule(id, state, status === 429 ? 3600000 : Math.min(300000, 5000 * 2 ** Math.min(state.failures - 1, 6)));
  }
  return { queue };
}
