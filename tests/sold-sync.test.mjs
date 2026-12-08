import test from 'node:test';
import assert from 'node:assert/strict';
import { validSales } from '../worker/src/sold-sync.js';

test('sold sync keeps only well-formed recent sales of known items', () => {
  const now = Date.parse('2026-12-08T00:00:00Z');
  const known = new Set([1082056]);
  const out = validSales({ sales: [
    { seller: 'Thgil', item: 1082056, price: 19999, time: '2026-12-07T23:27:00Z' },
    { seller: 'Thgil', item: 9999999, price: 19999, time: '2026-12-07T23:27:00Z' },
    { seller: 'bad name!', item: 1082056, price: 1, time: '2026-12-07T23:27:00Z' },
    { seller: 'Old', item: 1082056, price: 5, time: '2026-12-01T00:00:00Z' },
  ] }, known, now);
  assert.deepEqual(out, [{ seller: 'Thgil', item: 1082056, price: 19999, seen: '2026-12-07 23:27:00' }]);
  assert.equal(validSales({ sales: [] }, known, now), null);
});
