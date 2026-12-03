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

// The same 19 icons as a Retina / 125–150% share delivers them: blown up by 2, 1.88, 1.5 and 1.25 and shrunk back with
// smoothing (one 48-px column per scale). A number the icon art hides too much may stay unread (null, shown as a guess),
// but nothing may be read as another number.
test('pieces left are read from a scaled, smoothed share', async () => {
  const { readStock } = await import('../assets/shop-reader.js');
  const img = { width: 192, height: 760, data: gunzipSync(readFileSync(new URL('./fixtures/shop-stock-icons-scaled.rgba.gz', import.meta.url))) };
  const want = [45, 68, 86, 53, 100, 100, 140, 77, 173, 25, 1, null, 2, 49, 39, 100, 78, 23, 110];
  for (let s = 0; s < 4; s++) {
    const read = Array.from({ length: 19 }, (_, i) => readStock(img, { x0: s * 48 + 8, top: i * 40 }));
    read.forEach((n, i) => assert.ok(n === want[i] || n === null, `scale ${s} icon ${i}: ${n} for ${want[i]}`));
    assert.ok(read.filter((n, i) => n === want[i]).length >= 17, `scale ${s}: ${read}`);
  }
});

// The mesos box of your own shop window (the owner's shops, 2026-11/12): five strips, each with x0 at 5 and the item list
// starting 28 px down. A strip with no box would read null.
test('the mesos in your own shop window are read', async () => {
  const { readShopMeso } = await import('../assets/shop-reader.js');
  const img = { width: 230, height: 150, data: gunzipSync(readFileSync(new URL('./fixtures/shop-meso-box.rgba.gz', import.meta.url))) };
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => readShopMeso(img, i * 30 + 28, 5)), [272632, 15746, 102547, 48923, 0]);
  const blank = { width: 230, height: 40, data: new Uint8ClampedArray(230 * 40 * 4).fill(200) };
  assert.equal(readShopMeso(blank, 30, 5), null);
});

// The same five strips as a Retina or 125–150% Windows share delivers them: blown up by 2, 1.88, 1.5 and 1.25 and shrunk back
// with smoothing (one block of 150 rows per scale). Grey, wider strokes must still give the same numbers (owner 2026-12-03:
// the sales sheet showed no mesos on a real share).
test('the mesos are read from a scaled, smoothed share', async () => {
  const { readShopMeso } = await import('../assets/shop-reader.js');
  const img = { width: 230, height: 600, data: gunzipSync(readFileSync(new URL('./fixtures/shop-meso-box-scaled.rgba.gz', import.meta.url))) };
  for (const s of [0, 1, 2, 3]) assert.deepEqual([0, 1, 2, 3, 4].map((i) => readShopMeso(img, s * 150 + i * 30 + 28, 5)), [272632, 15746, 102547, 48923, 0], `block ${s}`);
});

// Your own shop with the SOLD ITEMS log open beside it, two lines sold and one clicked (orange): 780x430 crop of the owner's
// screen (2026-12-03). The log has the same panel colour and once won over the shop list, so nothing on the sheet showed.
test('your own shop list wins over the sold-items log and keeps the clicked line', async () => {
  const R = await import('../assets/shop-reader.js');
  const img = { width: 780, height: 430, data: gunzipSync(readFileSync(new URL('./fixtures/shop-own-sold-log.rgba.gz', import.meta.url))) };
  const rows = R.findShopRowsLoose(img);
  assert.equal(rows.length, 6);
  assert.equal(rows[0].x0, 24);
  assert.deepEqual(rows.map((r) => r.sold), [false, false, false, false, true, true]);
  assert.deepEqual(rows.slice(0, 4).map((r) => R.readStock(img, r)), [45, 68, 86, 53]);
  assert.equal(R.readShopMeso(img, Math.min(...rows.map((r) => r.top)), rows[0].x0), 291839);
});
