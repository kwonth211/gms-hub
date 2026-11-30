import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../assets/market.js', import.meta.url), 'utf8');
function ui(lang) {
  const box = { tr: (ko,en) => lang === 'ko' ? ko : en, nf: new Intl.NumberFormat(lang) };
  vm.runInNewContext(source.slice(source.indexOf('function listingTotal('), source.indexOf('// Channel and Free Market')) + '\nthis.api = { pager, listingTotal };', box);
  return box.api;
}
test('large counts say at least in both languages, in the list and item detail', () => {
  for (const lang of ['ko','en']) for (const matching of [false,true]) {
    const { listingTotal } = ui(lang), data = { total: 10000, totalExact: false };
    assert.match(listingTotal(data,matching), lang === 'ko' ? /10,000건 이상/ : /At least 10,000/);
    assert.doesNotMatch(listingTotal({...data,totalExact:true},matching), /이상|At least/);
  }
});
test('next stays enabled beyond the lower-bound page count and stops at the real end', () => {
  for (const lang of ['ko','en']) {
    const { pager } = ui(lang), data = { page: 200, pages: 200, hasMore: true, totalExact: false };
    const html = pager(data,'main');
    assert.doesNotMatch(html, /200 \/ 200/);
    assert.match(html, /data-page="201"[^>]*>(다음|Next)/);
    assert.match(pager({...data,page:201,pages:201,hasMore:false,totalExact:true},'main'), /data-page="202"[^>]*disabled/);
    assert.equal(pager({page:1,pages:1,hasMore:false},'main'),'');
    assert.match(pager({page:1,pages:2},'main'), /data-page="2"[^>]*>(다음|Next)/);
  }
});
