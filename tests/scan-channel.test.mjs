// The Change Channel window and the minimap title, read from a real game window (Mac, 1366x796, 2026-12-15:
// owner opened the window on CH 12 in Free Market room 8). Before this capture the channel reader had never met a real frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { findChannel, findRoom } from '../assets/shop-reader.js';

const raw = zlib.gunzipSync(fs.readFileSync(new URL('./fixtures/scan-channel-window-ch12-fm8.rgba.gz', import.meta.url)));
const img = { width: 1366, height: 796, data: new Uint8ClampedArray(raw) };
const glyphs = JSON.parse(fs.readFileSync(new URL('../data/shop-glyphs.json', import.meta.url), 'utf8'));

test('real Change Channel window: the selected channel is read', () => {
  assert.equal(findChannel(img), 12);
});
test('real minimap title on the same frame: Free Market room 8', () => {
  assert.equal(findRoom(img, glyphs.map), 8);
});
