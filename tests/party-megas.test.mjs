import test from 'node:test';
import assert from 'node:assert/strict';
import { partyMegaCategory as c } from '../assets/party-megas.js';

// Real megaphones from 2026-11-29..12-01 (Windia).
test('real party recruiting megaphones are picked up with their kind', () => {
  for (const [t, k] of [['R> lce/Lightning Mage for Grinding Party', 'hunt'], ['LF Haste or IL/FP Mage to duo at Skeledogs', 'hunt'], ['J dtomb party', 'hunt'],
    ['R CC37 dilipidated tomb party still going', 'hunt'], ['LF Spot in BL3 pls thank you xx', 'hunt'], ['[White Label Ring] LF> PD3 spot', 'hunt'],
    ['ch 31 looking for members to grind icies', 'hunt'], ['LF KPQ lvl 25 thief ch 3', 'kpq'], ['LFM zakum need bishop', 'boss'], ['파퀘 파티 구함 30렙 도적', 'kpq']]) assert.equal(c(t), k, t);
});

test('trades, defame calls, social parties and OCR "if" are not party recruiting', () => {
  for (const t of ['B> Mushmom Spore', 'B> defame 30k ea, come Roten mushmom CH39', 'can we have a watch party somewhere? ch33 mayas house?',
    'PARTY @ KERNING PHARMACY', "lf you hate scammers, come to C-39, Someone's Grave, 25kea ch", '[Blue Sauna Robe] LF OFFER> 15 LUK SAUNA ROBE',
    'LF Generous Friends Rich Simps <3', 'LF mushmomspore cat soul', 'full party at dilapdated town cc37 lets help coolfly log off',
    'AUSSIE PARTY IN MAYA HOUSE', 'LF>Nice rare IGN perfer as mage', '[Steel Avarice] S> 40at Avarice j LF>PD3/DT Spot',
    'inkwell pls make clerics steal hp from party to heal.']) assert.equal(c(t), '', t);
});

test('each line says whether the writer wants members or a spot', async () => {
  const { partyMegaDirection: d } = await import('../assets/party-megas.js');
  for (const t of ['R> lce/Lightning Mage for Grinding Party', 'ch 31 looking for members to grind icies', 'LF 1 more party member at Another Path', 'LFM zakum need bishop']) assert.equal(d(t), 'members', t);
  for (const t of ['LF Spot in BL3 pls', 'J dtomb party', 'Looking for a pt lv 53 taking janitor positions', 'LF> PD3 spot']) assert.equal(d(t), 'join', t);
});
