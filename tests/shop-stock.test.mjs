import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { readStock } from '../assets/shop-reader.js';

// Item icons cut from real shop windows (the owner's own shop, 2026-12-03, and saved scans), stacked 40 px apart with the
// row's x0 at 8: the number at the bottom left is how many pieces are left in that line. Icon art covers part of some
// digits (Horny Mushroom Cap 140, Charm of the Undead 77, Adamantium Ore 25); a sold line (Gold Ore) shows no number.
test('the pieces-left number on each shop icon is read', () => {
  const img = { width: 48, height: 760, data: gunzipSync(readFileSync(new URL('./fixtures/shop-stock-icons.rgba.gz', import.meta.url))) };
  const read = Array.from({ length: 19 }, (_, i) => readStock(img, { x0: 8, top: i * 40 }));
  assert.deepEqual(read, [45, 68, 86, 53, 100, 100, 140, 77, 173, 25, 1, null, 2, 49, 39, 100, 78, 23, 110]);
});
