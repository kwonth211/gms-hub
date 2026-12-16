import test from 'node:test';
import assert from 'node:assert/strict';
import { queryTokens, retrieve, ragAnswer, setDocsLoader } from '../worker/src/ask-rag.js';

const DOCS = [
  ['ko', '/ko/quests/#q10422', '퀘스트: 나무 심기 (Planting Trees)', '나무 심기는 페리온의 19레벨 퀘스트예요. 시작 NPC: 윈스턴. 모아 올 것: 묘목 50개. 보상: EXP 1,380, 메소 614.'],
  ['en', '/en/quests/#q10422', 'Quest: Planting Trees', 'Planting Trees is a level 19 quest in Perion. Start NPC: Winston. Bring: Sapling 50. Reward: EXP 1,380.'],
  ['ko', '/ko/guides/kerning-party-quest/', '글클메 커닝 파퀘 공략 · 1단계', '1단계 정답은 10·15·21·25·30 중 하나예요. 리게이터를 잡아 쿠폰을 모아요.'],
  ['ko', '/ko/guides/kerning-party-quest/', '글클메 커닝 파퀘 공략 · 보너스', '보너스 맵에서는 상자를 깨요.'],
  ['en', '/en/guides/kerning-party-quest/', 'Kerning PQ guide · Stage 1', 'Stage 1 answers are 10, 15, 21, 25 or 30. Hunt Ligators for coupons.'],
  ['en', '/en/guides/kerning-party-quest/', 'Kerning PQ guide · Bonus', 'Break boxes in the bonus map.'],
];
const prep = () => DOCS.map(([lang, url, title, text]) => {
  const sq = (s) => s.toLowerCase().replace(/[\s·:,./()\[\]'"!?~\-–]+/g, ''); const i = title.indexOf(' · ');
  return { lang, url, title, text, t: sq(i > 0 ? title.slice(i + 3) : title), pg: sq(i > 0 ? title.slice(0, i) : ''), x: sq(text) };
});

test('Korean words become 2-letter pieces, question words are dropped, "stage 1" stays one word', () => {
  assert.deepEqual(queryTokens('나무 심기 어떻게 해?'), ['나무', '심기']);
  assert.ok(queryTokens('how do I do stage 1').includes('stage1'));
  assert.ok(!queryTokens('how do I do stage 1').includes('how'));
});

test('the asked language is read first; the matching section of a guide beats its other sections', () => {
  const docs = prep();
  const ko = retrieve(docs, queryTokens('나무 심기'), 'ko', 4);
  assert.equal(ko[0].url, '/ko/quests/#q10422');
  const en = retrieve(docs, queryTokens('kerning party quest stage 1', '커닝 파퀘'), 'en', 4);
  assert.equal(en[0].title, 'Kerning PQ guide · Stage 1');
  assert.ok(en.every((d) => d.lang === 'en'));
});

test('answers pass only with the sources\' links and numbers; otherwise the rule answer stays', async () => {
  setDocsLoader(async () => DOCS);
  const reply = (text) => async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) });
  const p = { keywords: ['나무 심기'], topic: '나무 심기' };
  const good = await ragAnswer({ q: '나무 심기 몇 개 모아?', p, ko: true, models: ['m'], call: reply('묘목 50개를 모아요.\n자세히: <https://gms-hub.com/ko/quests/#q10422> <https://evil.example/x>') });
  assert.match(good.text, /묘목 50개/);
  assert.match(good.text, /<https:\/\/gms-hub\.com\/ko\/quests\/#q10422>/);
  assert.doesNotMatch(good.text, /evil/);
  // 9,999 is in no source: refused.
  assert.equal(await ragAnswer({ q: '나무 심기', p, ko: true, models: ['m'], call: reply('보상은 EXP 9,999예요.') }), null);
  // Nothing found, but a rule answer exists: the rule answer is kept (null).
  assert.equal(await ragAnswer({ q: '나무 심기', p, ko: true, models: ['m'], rule: '📜 나무 심기', call: reply('사이트 자료에는 아직 없어요.') }), null);
  // The model is down: null.
  assert.equal(await ragAnswer({ q: '나무 심기', p, ko: true, models: ['m'], call: async () => ({ ok: false }) }), null);
});
