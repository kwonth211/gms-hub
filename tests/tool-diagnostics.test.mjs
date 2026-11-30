import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Exercise the real report timing with a failed reader, without opening a browser or sending telemetry.
test('the first EXP failure report includes the small-window diagnosis', async () => {
  const source = readFileSync(new URL('../assets/exp.js', import.meta.url), 'utf8');
  const code = source.slice(source.indexOf('let runStartedAt ='), source.indexOf('// A reading counts'));
  const reports = [];
  const box = { Date: { now: () => 42000 }, track() {}, check() {}, isBlack: () => false,
    stream: { getVideoTracks: () => [{ getSettings: () => ({ displaySurface: 'window' }) }] },
    toolReport: (...r) => reports.push(r), readExp: async () => ({ g: { pitch: 73, barH: 4 }, text: '', how: null }),
    learned: new Map(), t: { readSmall: 'small {k}', readFail: 'failed {text}' },
    fill: (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]) };
  vm.runInNewContext(code + '\nrunStartedAt = 1000; this.readOnce = readOnce;', box);
  await box.readOnce({ width: 1368, height: 800 });
  assert.equal(reports.length, 1);
  assert.equal(reports[0][1], 'read_fail');
  assert.equal(reports[0][2].how, 'smalllen0unread0');
  assert.equal(reports[0][2].pitch, 73);
});

const source = readFileSync(new URL('../assets/traffic-dash.js', import.meta.url), 'utf8');
const box = {};
vm.runInNewContext(source.slice(source.indexOf('const HOW ='), source.indexOf('// The status bar\'s gauges')) + '\nthis.howText = howText;', box);
test('old channel reports do not blame the minimap', () => {
  for (const how of ['nominimap', 'fmtitle', 'nochannel']) {
    assert.match(box.howText({ outcome: 'no_channel', how }), /채널 변경 창/);
    assert.doesNotMatch(box.howText({ outcome: 'no_channel', how }), /미니맵/);
  }
  assert.match(box.howText({ outcome: 'no_room', how: 'nominimap' }), /미니맵/);
});
test('incomplete EXP text is not described as having read every digit', () => {
  assert.match(box.howText({ how: 'len2unread0' }), /EXP·퍼센트 형식/);
  assert.match(box.howText({ how: 'smalllen0unread0' }), /게임 창이 작아/);
  assert.match(box.howText({ how: 'len12unread3' }), /12개 중 3개/);
});
