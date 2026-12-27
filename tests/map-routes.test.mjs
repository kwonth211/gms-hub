import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mapRoutes, routeText } from '../scripts/map-routes.mjs';
import { mapAnswer, kbAnswer, colourSiblings } from '../worker/src/ask-price.js';

const PORTALS = JSON.parse(fs.readFileSync('data/map-portals.json', 'utf8')).maps;
const MONSTERS = JSON.parse(fs.readFileSync('data/monsters.json', 'utf8')).monsters;
const NAMES = new Map(MONSTERS.flatMap((m) => (m.locations || []).map((l) => [l.id, { ko: l.ko || l.en, en: l.en.trim() }])));
const ways = mapRoutes(PORTALS, (id) => NAMES.get(id));

test('the walk to a hidden map goes through every map between it and the nearest town', () => {
  assert.deepEqual(ways.get(10003095).names.map((n) => n.ko), ['커닝시티', '절망의 늪 I', '절망의 늪 II', '절망의 늪 III', '위험한 크로코 I', '위험한 크로코 II', '원숭이 늪 I']);
  assert.deepEqual(ways.get(10003110).names.map((n) => n.ko), ['커닝시티', '커닝시티 병원', '어두컴컴한 늪 I']);
  assert.match(routeText(ways.get(10003095), 'ko'), /- 커닝시티 맨 아래층 왼쪽에서 ↑ → 절망의 늪 I\n/);
  assert.match(routeText(ways.get(10003095), 'ko'), /위험한 크로코 II /, 'the entrance missing from the data comes from where you walk back out');
  for (const [id, w] of ways) assert.equal(new Set(w.ids).size, w.ids.length, `${id} walks in a circle`);
});

const kb = { maps: [...ways].filter(([id]) => NAMES.has(id)).map(([id, w]) => ({ id, ...NAMES.get(id), r: ['빅토리아', 'Victoria'], lv: [1, 2], mobs: [], hint: null, way: { ko: routeText(w, 'ko'), en: routeText(w, 'en') } })),
  mobs: [{ id: 1, ko: '머쉬맘', en: 'Mushmom', aka: [], drops: [], locs: [] }], guides: [], pages: [],
  quests: [{ id: 1, ko: '젤리아의 지도', en: "Zelya's Map", area: ['', ''], lv: 1, bring: [], hunt: [], gets: [] }] };
const name = (q) => mapAnswer(kb, { q }, true)?.text.split('\n')[0] || null;

test('Mushie finds a map from a misspelled name and its number (12/27 log: "원수이늪1 어떻게가")', () => {
  assert.match(name('원수이늪1 어떻게가'), /원숭이 늪 I\*\*/);
  assert.match(name('원숭이늪3 가는법'), /원숭이 늪 III\*\*/);
  assert.match(name('원숭이의 늪지대 어떻게 가'), /원숭이 늪 I\*\*/);
  assert.match(name('how do i get to monkey swmp 2'), /원숭이 늪 II\*\*/);
  assert.match(mapAnswer(kb, { q: '원수이늪1 어떻게가' }, true).text, /가는 길: 커닝시티 → 절망의 늪 I/);
  assert.match(name('헤네시스에서 골렘의 사원 어떻게 가'), /골렘의 사원 I\*\*/);
  assert.match(mapAnswer(kb, { q: '원수이늪1 어떻게가', topic_en: 'The Swamp of Despair I' }, true).text, /원숭이 늪 I\*\*/, 'the typed name beats the guess');
  for (const q of ['머쉬맘 가는법', '커닝시티 어떻게 가', '2차 전직 하러 어떻게 가', 'how to get mesos fast']) assert.equal(name(q), null, q);
});

test('the word "map" never picks a quest', () => {
  assert.equal(kbAnswer(kb, { intent: 'quest', q: '여기 어떻게 가', topic: null, keywords: ['맵', 'map'] }, true), null);
});

test('a gear name without its colour brings the other colours', () => {
  const g = (id, ko) => ({ id, ko, en: ko, cat: 'Equip', sub: 'Overall' }), list = [g(1, '파란색 가운'), g(2, '빨간색 가운'), g(3, '파란색 가람')];
  assert.deepEqual(colourSiblings(list, list[1], '인트 16 가운').map((i) => i.id), [1]);
  for (const q of ['빨간색 가운 인트 16', '빨가운 인트 16', '파가운 인트16', 'red robe int 16']) assert.equal(colourSiblings(list, list[1], q).length, 0, q);
});
