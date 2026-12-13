// /tools/owl/ 글클메 부엉이 (owner 2026-12-13): pick an item, see every shop selling it now, cheapest first, with channel,
// Free Market room, seller, how far each price is from the market, and a whisper to copy. Reads /market/listings
// (open listings of the last day) and the market catalog for the market price.
import { makeMarketIndex } from './market-catalog.js';
import { optionSummary } from './mega-option-text.js';
import { itemAttrs } from './item-attrs.js';
import { ko, tr, esc, nf, icon, money, mesos, track, getJson, picker, versus, ago } from './trade-ui.js';

const root = document.getElementById('owl-page');
const $ = (id) => document.getElementById(id);
const api = root.dataset.api;
const RECENT = 'gms-owl-recent';
let byId = new Map(), summary = new Map(), item = null, rows = [], total = 0;

const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT) || '[]').filter((id) => byId.has(id)); } catch { return []; } };
function drawRecent() {
  const ids = recent();
  $('owl-recent').hidden = !ids.length;
  $('owl-recent').innerHTML = ids.length ? `<span class="trd-quick-label">${tr('최근 찾은 아이템', 'Recently searched')}</span>${ids.map((id) => `<button type="button" class="trd-chip" data-id="${id}">${icon(id, 22)}<span>${esc(byId.get(id).name)}</span></button>`).join('')}` : '';
}
function remember(id) {
  try { localStorage.setItem(RECENT, JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 8))); } catch {}
  drawRecent();
}

function draw() {
  const ch = Number($('owl-ch').value) || 0, fresh = $('owl-fresh').checked;
  const hour = Date.now() - 3600000;
  const list = rows.filter((r) => (!ch || r.channel === ch) && (!fresh || Date.parse(`${r.seen.replace(' ', 'T')}Z`) >= hour));
  const ref = summary.get(item.id)?.median || null;
  $('owl-list').removeAttribute('aria-busy');
  $('owl-list').innerHTML = list.length ? list.map((r, i) => {
    const v = versus(r.price, ref), extra = r.opts ? optionSummary(r.opts, ko) : '';
    const tag = v && v.side === 'cheap' && v.diff <= -5 ? `<span class="owl-deal">${esc(v.text)}</span>` : v && v.side === 'dear' && v.diff >= 20 ? `<span class="owl-dear">${esc(v.text)}</span>` : '';
    return `<li class="owl-row${i === 0 ? ' owl-best' : ''}">
<span class="owl-rank">${i === 0 ? tr('최저', 'Best') : i + 1}</span>
<span class="owl-price"><b>${money(r.price)}</b><small>${r.qty > 1 ? tr(`개당 · ${nf.format(r.qty)}개`, `each · ${nf.format(r.qty)}`) : mesos(r.price)}</small>${tag}${extra ? `<small class="owl-opts"${itemAttrs(r.item, r.opts, 'listing')}>${esc(extra)}</small>` : ''}</span>
<span class="owl-where"><b>CH ${r.channel}</b><small>${tr('자유시장', 'FM')} ${r.room}</small></span>
<span class="owl-seller"><a href="${esc(root.dataset.trade)}?shop=${encodeURIComponent(r.seller)}" translate="no">${esc(r.seller)}</a><small>${ago(r.seen)}</small></span>
<button type="button" class="btn ghost small-btn" data-whisper="${esc(r.seller)}">${tr('귓말 복사', 'Copy whisper')}</button></li>`;
  }).join('') : `<li class="owl-none">${rows.length ? tr('이 조건에 맞는 상점이 없어요. 채널을 전체로 바꿔 보세요.', 'No shop matches. Try all channels.') : tr('지금 이 아이템을 파는 상점을 못 찾았어요. 가격 알림을 걸어 두면 올라올 때 알려 드려요.', 'No shop sells this right now. Set a price alert to hear when one is listed.')}</li>`;
  $('owl-note').innerHTML = rows.length ? tr(`최근 24시간 안에 본 판매 중 매물${total > rows.length ? ` ${nf.format(total)}개 중 싼 ${nf.format(rows.length)}개` : ` ${nf.format(rows.length)}개`}에서 ${nf.format(list.length)}개를 보여 줘요. 상점에 가기 전에 귓말로 남아 있는지 물어보세요.`, `Showing ${nf.format(list.length)} of the ${total > rows.length ? `${nf.format(rows.length)} cheapest of ${nf.format(total)}` : nf.format(rows.length)} listings on sale seen in the last 24 hours. Whisper the seller before you go.`)
    : `<a href="${esc(root.dataset.market)}?item=${item.id}">${tr('이 아이템 시세와 가격 알림 →', 'Prices and price alerts for this item →')}</a>`;
}

async function choose(it) {
  item = it;
  remember(it.id);
  history.replaceState(null, '', `${location.pathname}?item=${it.id}`);
  $('owl-start').hidden = true;
  $('owl-result').hidden = false;
  const s = summary.get(it.id);
  $('owl-item').innerHTML = `${icon(it.id, 40)}<div><h2>${esc(it.name)}</h2><p class="muted small">${s?.median ? tr(`시세 ${money(s.median)} 메소`, `Market ${money(s.median)} mesos`) : tr('최근 시세 없음', 'No recent price')} · <a href="${esc(root.dataset.market)}?item=${it.id}">${tr('시세·추이 보기', 'Prices and trend')}</a></p></div>`;
  $('owl-list').setAttribute('aria-busy', 'true');
  $('owl-list').innerHTML = '';
  try {
    const d = await fetch(`${api}/market/listings?${new URLSearchParams({ item: it.id, state: 'open', sort: 'price', limit: 100 })}`, { headers: globalThis.gmsPlusAuth?.() || {} }).then((r) => (r.ok ? r.json() : null));
    // One row per shop and price: a shop seen twice at the same price is the same listing.
    const seen = new Set();
    total = d?.total || 0;
    rows = (d?.rows || []).filter((r) => !r.sold).filter((r) => { const k = `${r.seller}|${r.price}|${r.channel}|${r.room}`; if (seen.has(k)) return false; seen.add(k); return true; });
  } catch { rows = []; total = 0; }
  if (item !== it) return;
  draw();
  track('owl_search', { page_type: 'owl', found: rows.length });
}

root.addEventListener('click', async (e) => {
  const w = e.target.closest('[data-whisper]');
  if (w) {
    try { await navigator.clipboard.writeText(`/w ${w.dataset.whisper} `); const old = w.textContent; w.textContent = tr('복사됨', 'Copied'); setTimeout(() => (w.textContent = old), 1200); } catch {}
    track('owl_whisper', { page_type: 'owl' });
    return;
  }
  const c = e.target.closest('#owl-recent [data-id]');
  if (c) { const it = byId.get(Number(c.dataset.id)); $('trd-q').value = it.name; choose(it); }
});
$('owl-ch').addEventListener('change', () => item && draw());
$('owl-fresh').addEventListener('change', () => item && draw());

async function boot() {
  let items, catalog;
  try { [items, catalog] = await Promise.all([getJson(root.dataset.items), getJson(`${api}/market/catalog`)]); } catch {
    $('trd-quick').removeAttribute('aria-busy');
    $('trd-quick').innerHTML = `<span class="muted small">${tr('아이템 목록을 불러오지 못했어요. 새로고침해 주세요.', 'Could not load the item list. Please reload.')}</span>`;
    return;
  }
  summary = new Map(catalog.items.map((r) => [r.item, r]));
  const index = makeMarketIndex(items, ko ? 'ko' : 'en').filter((it) => it.cat !== 'Cash' || summary.has(it.id));
  byId = new Map(index.map((it) => [it.id, it]));
  picker({ input: $('trd-q'), list: $('trd-opts'), index, allow: () => true, onPick: choose, first: (it) => summary.has(it.id),
    note: (it) => { const s = summary.get(it.id); return s ? (s.median ? money(s.median) : '') : tr('매물 없음', 'no listings'); } });
  const hot = [...summary.values()].filter((r) => byId.has(r.item)).sort((a, b) => (b.open || b.n || 0) - (a.open || a.n || 0)).slice(0, 8);
  $('trd-quick').removeAttribute('aria-busy');
  $('trd-quick').innerHTML = hot.map((r) => `<button type="button" class="trd-chip" data-id="${r.item}">${icon(r.item, 22)}<span>${esc(byId.get(r.item).name)}</span></button>`).join('');
  $('trd-quick').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) { const it = byId.get(Number(b.dataset.id)); $('trd-q').value = it.name; choose(it); } });
  drawRecent();
  const first = byId.get(Number(new URLSearchParams(location.search).get('item')));
  if (first) { $('trd-q').value = first.name; choose(first); }
}
boot();
