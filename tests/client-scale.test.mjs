import test from 'node:test';
import assert from 'node:assert/strict';
import { clientScale } from '../assets/shop-reader.js';

// 2026-12-11: shared game windows of a known size give the scale by size, so a screen's 125%/150% setting or the Change
// Channel grid can no longer make the scanner shrink a plain 1x window (room and shop then never read).
test('a game window of a known size gives its scale by size', () => {
  for (const [w, h, s] of [[1368, 800, 1], [1366, 796, 1], [1366, 768, 1], [1288, 754, 1], [1026, 800, 1], [1710, 1000, 1.25], [2052, 1200, 1.5], [2736, 1600, 2]]) assert.equal(clientScale(w, h), s, `${w}x${h}`);
});
test('full-screen and odd sizes are left to measurement', () => {
  for (const [w, h] of [[1920, 1080], [2560, 1440], [1219, 686], [3440, 1440]]) assert.equal(clientScale(w, h), null, `${w}x${h}`);
});
