import test from 'node:test';
import assert from 'node:assert/strict';
import { minutesListed, goneSummary } from '../worker/src/plus-deals.js';
test('vanished deals: minutes listed and the 24 h summary', () => {
  assert.equal(minutesListed('2026-12-08 10:00:00', '2026-12-08 10:07:30'), 8);
  assert.equal(minutesListed('2026-12-08 10:00:00', '2026-12-08 09:00:00'), null);
  assert.equal(minutesListed(null, '2026-12-08 09:00:00'), null);
  assert.deepEqual(goneSummary([{ min: 3 }, { min: 9 }, { min: 40 }]), { n: 3, medianMin: 9, within30: 2 });
  assert.deepEqual(goneSummary([{ min: null }, { min: 5 }]), { n: 2, medianMin: null, within30: 1 });
  assert.equal(goneSummary([]), null);
});
