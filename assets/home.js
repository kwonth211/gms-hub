import { itemAttrs } from './item-attrs.js';
import './collection-status.js';
import { listingPriceBand, priceBadge } from './listing-price.js';
import { bindListingClicks } from './listing-clicks.js';
import { indexEntry, searchEntries } from './search-index.js';
import { gearKeywords, gearTypes } from './item-sub.js';
import { mountCharPanel } from './my-char.js';
import { newMark } from './market-data.js';
import { placeLabel } from './place.js';
import { optBadge, loadTips as loadOptTips } from './opt-grade.js';

const input = document.getElementById('site-search');
// The site directory moved to /sites/ (2026-11-15). The home keeps the site list as data so the search still finds sites,
// and old links into the directory (/ko/#community) are sent to the same section on the new page.
const siteData = JSON.parse(document.getElementById('home-sites')?.textContent || '{"ids":[],"sites":[]}');
const dirLink = document.querySelector('[data-dir-link]');
{
  const hash = decodeURIComponent(location.hash.slice(1));
  if (dirLink && (siteData.ids.includes(hash) || hash === 'favorites')) location.replace(`${dirLink.getAttribute('href')}#${hash}`);
}
dirLink?.addEventListener('click', () => track('home_directory_open', {}));

const korean = document.documentElement.lang === 'ko';
const smallScreen = matchMedia('(max-width: 1020px)');
const fullHint = input.placeholder;
const shortHint = {ko:'아이템, 몬스터 검색', ja:'アイテム検索', zh:'搜尋道具'}[document.documentElement.lang.split('-')[0]] || 'Search items';
const updateHint = () => { input.placeholder = smallScreen.matches ? shortHint : fullHint; };
smallScreen.addEventListener('change', updateHint);
updateHint();
const searchPanel = document.getElementById('search-results');
const searchShell = document.querySelector('.home-search-shell');
const searchSubmit = document.querySelector('.search-submit');
let searchOpen = false;
const searchGroups = document.getElementById('search-groups');
const searchStatus = document.getElementById('search-status');
const searchEmpty = document.getElementById('search-empty');
const itemState = document.getElementById('search-item-state');
const retryItems = document.getElementById('search-retry');
const clearSearch = document.getElementById('search-clear');
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const labels = korean
  ? { item: '아이템', mob: '몬스터', site: '사이트', tool: '도구·가이드', market: '시세 보기', mobAction: '상세 정보', mobStatus: { upcoming: '11/18 열리는 포가튼 할로우 몬스터', unavailable: '미개방 지역', unplaced: '아직 맵에 없음' }, mobInfo: (lv, hp) => `${lv}레벨 · HP ${hp.toLocaleString('ko')} · 드랍 아이템·출현 위치·능력치`, loading: '아이템을 불러오는 중…', error: '아이템을 불러오지 못했어요. 사이트와 도구는 계속 검색할 수 있어요.', partial: ' · 아이템 불러오는 중', failed: ' · 아이템 검색 일시 불가', external: '새 탭에서 열기' }
  : { item: tx('Items'), mob: tx('Monsters'), site: tx('Sites'), tool: tx('Tools & guides'), market: tx('View prices'), mobAction: tx('View details'), mobStatus: { upcoming: tx('Forgotten Hollow, opens Nov 18'), unavailable: tx('Unreleased area'), unplaced: tx('Not on any map yet') }, mobInfo: (lv, hp) => tx('Level {lv} · {hp} HP · drops, locations and combat stats', { lv, hp: hp.toLocaleString('en') }), loading: tx('Loading items…'), error: tx('Items could not be loaded. Sites and tools are still searchable.'), partial: tx(' · loading items'), failed: tx(' · items unavailable'), external: tx('Opens in a new tab') };
const siteAliases = { 'meso.watch': '메소워치 메소 와치', 'maplemarket.fyi': '메이플마켓', 'meowdb.com': '니아먀오 니아메오', 'henesys.gg': '헤네시스', 'discord.com': '디스코드 디코', 'discord.gg': '디스코드 디코', 'reddit.com': '레딧', 'metaroad.gg': '메타로드', 'dcinside.com': '디시 디씨 갤러리 갤' };
const toolKeywords = {
  training: '사냥터 레벨업 경험치 사냥 맵 training level exp map grind',
  scroll: '주문서 강화 작 공격력 업그레이드 슬롯 계산기 scroll upgrade slot calculator',
  'drop-rate': '확률 드랍 상자 박스 뽑기 계산기 drop rate box gacha chance calculator',
  market: '시세 가격 메소 아이템 거래 매물 경매장 경매 가격변동 그래프 차트 price market auction item mesos',
  price: '시세 가격 메소 아이템 거래 price market item mesos',
  scan: '상점 스캔 이미지 인식 화면 공유 shop scan scanner ocr',
  monsters: '몬스터 도감 드랍 아이템 체력 경험치 출현 위치 monster bestiary drops hp exp locations',
  damage: '몇방 몇 방 컷 데미지 대미지 딜 명중률 몬스터 계산기 damage hits kill accuracy calculator',
  // Guides, by slug: the words players use that the titles do not.
  'kerning-party-quest': '파티퀘스트 파티 퀘스트 파퀘 커파 커닝 파티퀘 KPQ party quest 라케리스 보너스',
  'best-early-quests': '퀘스트 피아 제인 알렉스 니오라 초반 퀘 quest',
  'citizenship-and-housing': '시민권 시민 등급 집 하우징 기여도 citizenship housing',
  'second-job': '2차 전직 이차 전직 시험 검은 구슬 second job advancement',
  'getting-started': '시작 처음 뉴비 초보 가이드 beginner start',
  'choose-your-job': '직업 추천 직업 선택 티어 job class tier',
  'leveling-1-30': '레벨업 육성 동선 초반 leveling',
  'leveling-30-70': '레벨업 육성 동선 중반 leveling',
  'scroll-odds': '주문서 확률 작 성공률 scroll odds',
  'trading-and-mesos': '거래 메소 시세 체결 trading mesos',
  'warrior-build': '전사 파이터 페이지 스피어맨 warrior fighter page spearman',
  'archer-build': '궁수 헌터 사수 archer bowman hunter crossbow',
  'mage-build': '법사 마법사 불독 썬콜 클레릭 mage magician cleric',
  'thief-build': '도적 표도 어쌔신 시프 단도 thief assassin bandit',
};
// Hunting routes: map and monster names lead straight to the matching route card on the training page.
const routeData = JSON.parse(document.getElementById('home-routes')?.textContent || '[]');
// Class pages: "썬콜 사냥터", "bandit training" open the class's own route list.
const classData = JSON.parse(document.getElementById('home-classes')?.textContent || '[]');
const charPanel = document.getElementById('my-char');
mountCharPanel(charPanel, { routes: routeData, classes: classData, finder: charPanel?.dataset.finder, korean });
const staticEntries = [
  indexEntry({ type: 'tool', id: 'my-character', title: korean ? '내 캐릭터 맞춤 홈' : tx('My character home'), href: '#my-char',
    description: korean ? '직업·레벨을 저장하고 사냥터·퀘스트·장비·스킬 순서를 한 번에' : tx('Save your class and level for routes, quests, gear and skills.'),
    keywords: '내 캐릭터 맞춤 저장 직업 레벨 my character profile save class level' }),
  indexEntry({ type: 'tool', id: 'my-wishlist', title: korean ? '저장한 관심 아이템' : tx('My saved items'), href: `${searchPanel.dataset.market}?fav=1`,
    description: korean ? '이 브라우저에 별표로 저장한 아이템의 시세 다시 보기' : tx('Check prices for the items starred in this browser.'),
    keywords: '관심 즐겨찾기 저장 아이템 wishlist favorite saved items' }),
  ...classData.map((c) => indexEntry({
    type: 'tool', id: `class-${c.slug}`, title: c.title, href: c.href,
    description: korean ? `레벨별 사냥 경로 ${c.n}곳` : tx('{n} training routes by level', { n: c.n }),
    names: [c.title], keywords: `${c.keywords} 사냥터 사냥 직업별 training routes class`,
  })),
  ...routeData.map((r) => indexEntry({
    type: 'tool', id: `route-${r.id}`, title: r.title, href: r.href,
    description: `Lv. ${r.min}–${r.max} · ${r.monsters}`,
    names: [r.title, ...r.mobs], keywords: `${r.monsters} ${r.mobs.join(' ')} 사냥터 사냥 training route`,
  })),
  ...siteData.sites.map((site) => {
    const host = new URL(site.url).hostname.replace(/^www\./, '');
    const aliases = Object.entries(siteAliases).filter(([domain]) => host === domain || host.endsWith(`.${domain}`)).map(([, words]) => words).join(' ');
    return indexEntry({ type: 'site', id: site.id, title: site.name, href: site.url, description: `${site.cat} · ${host}`, names: [site.name, host, aliases], keywords: `${site.search} ${site.cat}` });
  }),
  ...[...document.querySelectorAll('.tool-card')].map((a) => indexEntry({
    type: 'tool', id: a.getAttribute('href'), title: a.querySelector('strong').textContent.trim(), href: a.getAttribute('href'),
    description: a.querySelector('p').textContent.trim(),
    keywords: `${a.textContent} ${toolKeywords[new URL(a.href).pathname.split('/').filter(Boolean).at(-1)] || ''}`,
  })),
];
let items = null;
let itemEntries = [];
// Clicking a monster opens its static detail page; typing/Enter keeps the search panel open.
let mobEntries = [];
fetch(searchPanel.dataset.mobs)
  .then((r) => (r.ok ? r.json() : []))
  .then((rows) => {
    mobEntries = rows.map(([id, ko, en, lv, hp, , , , , , , , aliases, status]) => indexEntry({
      type: 'mob', id: `mob-${id}`, title: korean ? ko || en : en, names: [ko, en, ...String(aliases || '').split(' ')],
      description: labels.mobInfo(lv, hp) + (status ? ` · ${labels.mobStatus[status]}` : ''), href: `${searchPanel.dataset.monsters}${id}/`,
    }));
    if (searchOpen) renderSearch();
  })
  .catch(() => {});
let itemsPromise = null;
let itemError = false;
let searchType = 'all';
let searchMatches = [];
const expanded = new Map();
const INITIAL_ROWS = 4;
const PAGE_ROWS = 20;

// Search and the live market widget share one request. A failed request can be retried.
function loadItems() {
  if (items) return Promise.resolve(items);
  if (itemsPromise) return itemsPromise;
  itemError = false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  // The same download serves the header search and the trends panel (window.__gmsItems).
  itemsPromise = (window.__gmsItems ||= fetch(searchPanel.dataset.items, { signal: controller.signal })
    .then((r) => {
      if (!r.ok) throw new Error(`Item index: ${r.status}`);
      return r.json();
    }))
    .then((rows) => {
      if (!Array.isArray(rows) || !rows.length || rows.some((row) => !Array.isArray(row) || !Number.isInteger(row[0]) || typeof row[2] !== 'string')) throw new Error('Invalid item index');
      items = rows.map(([id, ko, en, cat, sub, , price]) => ({ id, ko, en, cat, sub, price: price || 0, name: korean ? ko || en : en }));
      items.forEach((it) => { if (it.price) builtPrice.set(it.id, it.price); });
      itemEntries = items.map((it) => indexEntry({
        type: 'item', id: it.id, title: it.name, names: [it.ko, it.en, String(it.id)],
        keywords: `아이템 item ${gearKeywords(it.cat, it.sub)}`, types: gearTypes(it.cat, it.sub), description: korean ? it.en : it.ko,
        href: `${searchPanel.dataset.market}?item=${it.id}`,
      }));
      return items;
    })
    .catch((error) => { itemError = true; throw error; })
    .finally(() => { clearTimeout(timeout); itemsPromise = null; renderSearch(); });
  return itemsPromise;
}

// Item rows carry the scanned market price, so a search answers "how much?" without opening the market page.
const priceApi = document.getElementById('live-market')?.dataset.api || '';
const prices = new Map();
// Prices baked into the item index at build time: shown at once, replaced by the live numbers when they arrive.
const builtPrice = new Map();
let priceTimer = null;
function queuePrices(ids) {
  const missing = ids.filter((id) => !prices.has(id)).slice(0, 60);
  if (!priceApi || !missing.length) return;
  clearTimeout(priceTimer);
  priceTimer = setTimeout(async () => {
    try {
      const r = await fetch(`${priceApi}/prices?ids=${missing.join(',')}`);
      if (!r.ok) return;
      const data = await r.json();
      missing.forEach((id) => prices.set(id, data[id] || null));
      // Re-rendering while a result has focus would drop it; the prices show on the next keystroke instead.
      if (!searchPanel.contains(document.activeElement)) renderSearch();
    } catch (e) {}
  }, 120);
}
const priceBasis = korean ? { sold: '거래가', selling: '판매가', buying: '구매가', typical: '대표 시세', mega: '고확 호가' } : { sold: tx('Sold'), selling: tx('Asking'), buying: tx('Buying'), typical: tx('Typical'), mega: tx('Megaphone ask') };
function priceTag(id) {
  const p = prices.get(id);
  if (!p?.median) return builtPrice.has(id) ? `<b>${mesos(builtPrice.get(id))}</b><small>${korean ? '시세' : tx('Price')}</small>` : labels.market;
  // A reference price has no records of our own behind it, so it shows no count.
  if (p.basis === 'typical') return `<b>${mesos(p.median)}</b><small>${priceBasis.typical}</small>`;
  if (p.basis === 'mega') return `<b>${mesos(p.median)}</b><small>${priceBasis.mega} · ${korean ? `${p.mega.n}건` : tx('{n} seen', { n: p.mega.n })}</small>`;
  return `<b>${mesos(p.median)}</b><small>${priceBasis[p.basis]} · ${korean ? `${p.n}건` : tx('{n} seen', { n: p.n })}</small>`;
}

function resultRow(entry) {
  const external = entry.type === 'site';
  const icon = entry.type === 'mob'
    ? `<img class="mob-sprite" src="${document.body.dataset.sprites}${String(entry.id).replace('mob-', '')}.gif" alt="" width="30" height="30" loading="lazy">`
    : entry.type === 'item'
    ? `<img src="https://maplestory.io/api/MCW/1.2/item/${entry.id}/icon" alt="" width="30" height="30" loading="lazy">`
    : `<span class="search-result-icon" aria-hidden="true">${external ? '↗' : '⌘'}</span>`;
  return `<a class="search-result" href="${escHtml(entry.href)}" data-result-type="${entry.type}" data-result-id="${escHtml(entry.id)}"${external ? ` target="_blank" rel="noopener" aria-label="${escHtml(entry.title)} · ${labels.external}"` : ''}>${icon}<span class="search-result-copy"><strong>${escHtml(entry.title)}</strong><small>${escHtml(entry.description || '')}</small></span><span class="search-result-action${entry.type === 'item' && (prices.get(entry.id)?.median || builtPrice.has(entry.id)) ? ' priced' : ''}">${entry.type === 'item' ? priceTag(entry.id) : entry.type === 'mob' ? `${labels.mobAction}` : external ? '↗' : '→'}</span></a>`;
}

function sizeSearchPanel() {
  const box = searchShell.getBoundingClientRect();
  const viewport = window.visualViewport;
  const top = (viewport?.offsetTop || 0) + 12;
  const bottom = top + (viewport?.height || window.innerHeight) - 24;
  const below = bottom - box.bottom - 8;
  const above = box.top - top - 8;
  const openAbove = below < 180 && above > below;
  searchPanel.classList.toggle('above', openAbove);
  searchPanel.style.maxHeight = `${Math.max(140, Math.min(480, openAbove ? above : below))}px`;
}

function renderSearch() {
  const query = input.value.trim();
  const active = !!query && searchOpen;
  searchPanel.hidden = !active;
  clearSearch.hidden = !input.value;
  searchSubmit.setAttribute('aria-expanded', String(active));
  if (!active) return;
  sizeSearchPanel();
  searchMatches = searchEntries([...staticEntries, ...mobEntries, ...itemEntries], query);
  const counts = { all: searchMatches.length, item: 0, mob: 0, site: 0, tool: 0 };
  searchMatches.forEach((entry) => counts[entry.type]++);
  document.querySelectorAll('[data-count]').forEach((el) => {
    el.textContent = el.dataset.count === 'item' && !items ? (itemError ? '!' : '…') : counts[el.dataset.count].toLocaleString();
  });
  document.querySelectorAll('[data-search-type]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.searchType === searchType)));
  const suffix = !items ? itemError ? labels.failed : labels.partial : '';
  searchStatus.textContent = `${korean ? `총 ${counts.all.toLocaleString()}개` : tx('{n} results', { n: counts.all.toLocaleString() })}${suffix}`;
  itemState.hidden = !!items || (searchType !== 'all' && searchType !== 'item');
  itemState.querySelector('span').textContent = itemError ? labels.error : labels.loading;
  retryItems.hidden = !itemError;
  let visible = 0;
  // The group holding the best match comes first, so "시세" or "사냥터" opens with our own tool and "레이스" with the monster.
  const best = (type) => Math.max(0, ...searchMatches.filter((entry) => entry.type === type).map((entry) => entry.score));
  const order = ['item', 'mob', 'tool', 'site'].sort((a, b) => best(b) - best(a));
  searchGroups.innerHTML = order.map((type) => {
    if (searchType !== 'all' && searchType !== type) return '';
    let matches = searchMatches.filter((entry) => entry.type === type);
    if (!matches.length) return '';
    if (type === 'item') {
      // Within equally good matches, items with recent listings go first; a priced item never jumps above a better match
      // (typing "meba" once showed King Slime Balloon, which merely contains those letters, above the Meba claw).
      queuePrices(matches.slice(0, 60).map((entry) => entry.id));
      const priced = (entry) => (prices.get(entry.id)?.median ? 1 : 0);
      matches = matches.map((entry, i) => ({ entry, i })).sort((a, b) => b.entry.score - a.entry.score || priced(b.entry) - priced(a.entry) || a.i - b.i).map(({ entry }) => entry);
    }
    visible += matches.length;
    const limit = expanded.get(type) || (searchType === 'all' ? INITIAL_ROWS : PAGE_ROWS);
    const shown = matches.slice(0, limit);
    const more = matches.length - shown.length;
    return `<section class="search-group" aria-labelledby="search-heading-${type}"><header><h3 id="search-heading-${type}">${labels[type]} <span>${matches.length.toLocaleString()}</span></h3>${type === 'item' ? `<small>${labels.market}</small>` : ''}</header><div class="search-result-list">${shown.map(resultRow).join('')}</div>${more ? `<button type="button" class="search-more" data-search-more="${type}">${korean ? `${labels[type]} ${Math.min(PAGE_ROWS, more)}개 더 보기 · ${more.toLocaleString()}개 남음` : tx('Show {n} more · {left} remaining', { n: Math.min(PAGE_ROWS, more), left: more.toLocaleString() })} ↓</button>` : ''}</section>`;
  }).join('');
  // Don't report an empty item result while its index is loading or unavailable.
  searchEmpty.hidden = !!visible || (!items && (searchType === 'all' || searchType === 'item'));
  applyCursor();
}

// Keyboard: like the header search sheet, the arrows move a highlight through the results while typing stays in the box,
// and Enter opens the highlighted result (or the first one). Focus never leaves the input unless the visitor tabs away.
let cursor = -1;
const resultLinks = () => [...searchGroups.querySelectorAll('.search-result')];
function applyCursor(scroll = false) {
  const links = resultLinks();
  if (cursor >= links.length) cursor = links.length - 1;
  links.forEach((a, i) => { a.classList.toggle('is-active', i === cursor); a.id ||= `search-opt-${i}`; a.setAttribute('aria-selected', String(i === cursor)); });
  const active = links[cursor];
  if (active) input.setAttribute('aria-activedescendant', active.id); else input.removeAttribute('aria-activedescendant');
  if (scroll && active) {
    const box = searchPanel.getBoundingClientRect();
    const row = active.getBoundingClientRect();
    if (row.bottom > box.bottom) searchPanel.scrollTop += row.bottom - box.bottom + 8;
    else if (row.top < box.top) searchPanel.scrollTop -= box.top - row.top + 8;
  }
}
function moveCursor(step) {
  const links = resultLinks();
  if (!links.length) return;
  cursor = Math.max(-1, Math.min(links.length - 1, cursor + step));
  applyCursor(true);
}

// The popup never changes the page URL, layout or scroll position.
function closeSearch(restoreFocus = false) {
  if (restoreFocus) input.focus({ preventScroll: true });
  searchOpen = false;
  renderSearch();
}
function focusResult(link) {
  if (!link) return;
  link.focus({ preventScroll: true });
  const box = searchPanel.getBoundingClientRect();
  const row = link.getBoundingClientRect();
  if (row.bottom > box.bottom) searchPanel.scrollTop += row.bottom - box.bottom + 8;
  else if (row.top < box.top) searchPanel.scrollTop -= box.top - row.top + 8;
}
function updateSearch() {
  cursor = -1;
  searchOpen = !!input.value.trim();
  expanded.clear();
  searchPanel.scrollTop = 0;
  renderSearch();
  if (input.value.trim() && !items && !itemsPromise && !itemError) loadItems().catch(() => {});
}
function resetSearch() {
  input.value = '';
  searchType = 'all';
  updateSearch();
  input.focus({ preventScroll: true });
}
clearSearch.addEventListener('click', resetSearch);
retryItems.addEventListener('click', () => { loadItems().catch(() => {}); renderSearch(); });
searchPanel.addEventListener('click', (e) => {
  const type = e.target.closest('[data-search-type]');
  if (type) { searchType = type.dataset.searchType; expanded.clear(); renderSearch(); }
  const more = e.target.closest('[data-search-more]');
  if (more) {
    const kind = more.dataset.searchMore;
    const previousCount = searchGroups.querySelectorAll(`[data-result-type="${kind}"]`).length;
    expanded.set(kind, previousCount + PAGE_ROWS);
    renderSearch();
    focusResult(searchGroups.querySelectorAll(`[data-result-type="${kind}"]`)[previousCount]);
  }
  const result = e.target.closest('[data-result-type]');
  if (result) {
    track('home_search_click', { result_type: result.dataset.resultType, result_id: result.dataset.resultId });
    if (result.getAttribute('href') === '#my-char') closeSearch();
  }
});
document.getElementById('home-search').addEventListener('submit', (e) => {
  e.preventDefault();
  input.focus({ preventScroll: true });
  updateSearch();
});
input.addEventListener('keydown', (e) => {
  if (e.isComposing || !input.value.trim()) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!searchOpen) { searchOpen = true; renderSearch(); }
    moveCursor(e.key === 'ArrowDown' ? 1 : -1);
  } else if (e.key === 'Enter') {
    const links = resultLinks();
    const target = links[cursor] || links[0];
    if (searchOpen && target) {
      e.preventDefault();
      track('home_search_click', { result_type: target.dataset.resultType, result_id: target.dataset.resultId, via: 'enter' });
      target.click();
    }
  }
});
// Arrow keys also work after tabbing into the results.
searchGroups.addEventListener('keydown', (e) => {
  const link = e.target.closest('.search-result');
  if (!link || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
  e.preventDefault();
  const links = resultLinks();
  const i = links.indexOf(link) + (e.key === 'ArrowDown' ? 1 : -1);
  if (i < 0) { cursor = -1; applyCursor(); input.focus({ preventScroll: true }); return; }
  cursor = Math.min(links.length - 1, i);
  applyCursor(true);
  links[cursor].focus({ preventScroll: true });
});
searchShell.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.isComposing) {
    e.preventDefault();
    closeSearch(true);
  }
});
for (const event of ['focus', 'click']) {
  input.addEventListener(event, () => {
    searchOpen = !!input.value.trim();
    renderSearch();
  });
}
window.addEventListener('resize', () => { if (searchOpen) sizeSearchPanel(); });
window.visualViewport?.addEventListener('resize', () => { if (searchOpen) sizeSearchPanel(); });
for (const event of ['pointerdown', 'focusin']) {
  document.addEventListener(event, (e) => {
    if (!searchShell.contains(e.target)) closeSearch();
  });
}
input.addEventListener('input', (e) => { if (!e.isComposing) updateSearch(); });
input.addEventListener('compositionend', updateSearch);
// Log the settled query with the count across every result type.
let searchTimer;
input.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    const term = input.value.trim();
    if (term) track('search', { search_term: term, results: searchMatches.length });
  }, 1200);
});
window.addEventListener('popstate', () => {
  input.value = new URLSearchParams(location.search).get('q') || '';
  searchType = 'all';
  updateSearch();
});

input.value = new URLSearchParams(location.search).get('q') || '';
updateSearch();

// Live Free Market section: realtime-search style top 10 (average price, change, 7-day sparkline) and the newest listings,
// refreshed every minute while the tab is visible.
const live = document.getElementById('live-market');
const LIVE_ROWS = 15;
const LIVE_REFRESH_MS = 60000;
const RECENT_REFRESH_MS = 20000;
// Plus gets its own undelayed feed (never edge-cached), read every 10 s; one indexed read of 30 rows.
// Plus header read straight from storage too: home.js can run before account.js defines gmsPlusAuth, and the first feed
// then came out five minutes late. no-store: the browser must not hand a Plus request the free list it cached (public, 20 s).
const plusInit = () => {
  let h = globalThis.gmsPlusAuth?.();
  if (!h) try { const a = JSON.parse(localStorage.getItem('gms-account') || 'null'); h = a?.token && Number(localStorage.getItem('gms-plus')) > Date.now() ? { Authorization: `Bearer ${a.token}` } : {}; } catch { h = {}; }
  return h.Authorization ? { headers: h, cache: 'no-store' } : {};
};
const refreshMs = () => (plusInit().headers ? 10000 : RECENT_REFRESH_MS);
const lang = document.documentElement.lang;
const liveRtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' });
const dayFmt = new Intl.DateTimeFormat(lang, { month: 'numeric', day: 'numeric' });
const hourFmt = new Intl.DateTimeFormat(lang, { month: 'numeric', day: 'numeric', hour: 'numeric' });
const liveText = live ? JSON.parse(live.dataset.text) : {};

// Korean players think in 만/억; elsewhere k/m/b.
function mesos(n) {
  if (korean) {
    if (n >= 1e8) return `${+(n / 1e8).toFixed(2)}억`;
    if (n >= 1e4) return `${+(n / 1e4).toFixed(n >= 1e6 ? 0 : 1)}만`;
    return n.toLocaleString('ko');
  }
  if (n >= 1e9) return `${+(n / 1e9).toFixed(2)}b`;
  if (n >= 1e6) return `${+(n / 1e6).toFixed(2)}m`;
  if (n >= 1e3) return `${+(n / 1e3).toFixed(1)}k`;
  return String(n);
}

// D1 timestamps are UTC without a zone marker.
function ago(utc) {
  // A megaphone-based price has no last sale time.
  if (!utc) return '';
  const s = Math.max(0, (Date.now() - Date.parse(`${utc.replace(' ', 'T')}Z`)) / 1000);
  if (s < 10) return liveRtf.format(0, 'second');
  if (s < 60) return liveRtf.format(-Math.floor(s), 'second');
  if (s < 3600) return liveRtf.format(-Math.floor(s / 60), 'minute');
  if (s < 86400) return liveRtf.format(-Math.floor(s / 3600), 'hour');
  return liveRtf.format(-Math.floor(s / 86400), 'day');
}

// The 24 hourly medians when the last day has at least two points, otherwise the 7 daily ones: oldest first on a fixed
// frame with a tick per day (or every six hours), an area under the line, and a dashed bridge across empty stretches.
// The line is red when the price went up over the period and blue when it went down, as in Korean price boards.
function sparkline(r, name) {
  const filled = (vs) => (vs || []).filter((v) => v != null).length;
  const unit = filled(r.hours) >= 2 ? 'hour' : 'day';
  const values = unit === 'hour' ? r.hours : r.spark;
  const W = 112;
  const H = 30;
  const n = values.length;
  const pts = values.map((v, i) => ({ v, i })).filter((p) => p.v != null);
  const x = (i) => 4 + (i / (n - 1)) * (W - 8);
  const base = H - 3;
  const ticks = values.map((_, i) => (unit === 'day' || i % 6 === 5 ? `<line class="tick" x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${base}" y2="${base + 3}"/>` : '')).join('');
  const frame = `<line class="base" x1="0" x2="${W}" y1="${base}" y2="${base}"/>${ticks}`;
  if (!pts.length) return `<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escHtml(liveText.noTrend)}">${frame}</svg>`;
  const lo = Math.min(...pts.map((p) => p.v));
  const hi = Math.max(...pts.map((p) => p.v));
  const y = (v) => (hi === lo ? H / 2 : 3 + (1 - (v - lo) / (hi - lo)) * (base - 7));
  const line = pts.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const area = pts.length > 1 ? `<path class="area" d="${line}L${x(pts.at(-1).i).toFixed(1)},${base}L${x(pts[0].i).toFixed(1)},${base}Z"/>` : '';
  const segs = pts.slice(1).map((p, k) => {
    const a = pts[k];
    return `<line class="${p.i - a.i > 1 ? 'gap' : 'seg'}" x1="${x(a.i).toFixed(1)}" y1="${y(a.v).toFixed(1)}" x2="${x(p.i).toFixed(1)}" y2="${y(p.v).toFixed(1)}"/>`;
  }).join('');
  const last = pts.at(-1);
  // Every point is a dot on the 7-day frame; on 24 hours only points with no neighbour, and the latest.
  const lone = (p) => values[p.i - 1] == null && values[p.i + 1] == null;
  const dots = pts.filter((p) => p === last || unit === 'day' || lone(p))
    .map((p) => `<circle class="${p === last ? 'last' : 'dot'}" cx="${x(p.i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="${p === last ? 3 : 2}"/>`).join('');
  const slot = W / n;
  const hits = values
    .map((v, i) => (v == null ? '' : `<rect x="${(x(i) - slot / 2).toFixed(1)}" y="0" width="${slot.toFixed(1)}" height="${H}" data-i="${i}" data-v="${v}"/>`))
    .join('');
  const trend = pts.length > 1 && last.v !== pts[0].v ? (last.v > pts[0].v ? ' up' : ' down') : '';
  const label = pts.length > 1
    ? liveText[unit === 'hour' ? 'sparkHours' : 'sparkLabel'].replace('{name}', name).replace('{from}', mesos(pts[0].v)).replace('{to}', mesos(last.v))
    : liveText.noTrend;
  return `<svg class="spark${trend}" data-unit="${unit}" data-n="${n}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escHtml(label)}">${frame}${area}${segs}${dots}${hits}</svg>`;
}

function moveCell(move) {
  if (move == null) return `<span class="move new">${liveText.isNew}</span>`;
  if (move > 0) return `<span class="move up" aria-label="+${move}">▲${move}</span>`;
  if (move < 0) return `<span class="move down" aria-label="${move}">▼${-move}</span>`;
  return '<span class="move">–</span>';
}

function changeCell(change) {
  if (change == null) return '<span class="chg">–</span>';
  const cls = change > 0 ? 'up' : change < 0 ? 'down' : '';
  return `<span class="chg ${cls}">${change > 0 ? '▲' : change < 0 ? '▼' : ''}${Math.abs(change)}%</span>`;
}

function rankRow(r, it) {
  return `<li data-item="${it.id}" data-rank="${r.rank}"><a href="${live.dataset.price}?item=${it.id}&src=home" data-live-item="${it.id}">
<span class="rank">${r.rank}</span>${moveCell(r.move)}
<img src="https://maplestory.io/api/MCW/1.2/item/${it.id}/icon" alt="" width="26" height="26" loading="lazy">
<span class="name" title="${escHtml(it.name)}">${escHtml(it.name)}</span>
<span class="avg"><small>${r.median != null ? escHtml(r.basis === 'sold' ? liveText.soldMedian : liveText.askMedian) : escHtml(liveText.avg)}</small>${mesos(r.median ?? r.avg)}</span>
${sparkline(r, it.name)}
${changeCell(r.change)}</a></li>`;
}

// Redraw the list and slide every row from where it was to where it is now (FLIP). Rows whose rank changed flip their
// number and flash red (up) or blue (down), like a live search ranking.
function flipRanks(list, html) {
  const before = new Map([...list.children].map((li) => [li.dataset.item, { top: li.getBoundingClientRect().top, rank: li.dataset.rank }]));
  list.innerHTML = html;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  [...list.children].forEach((li, i) => {
    const old = before.get(li.dataset.item);
    const dy = old ? old.top - li.getBoundingClientRect().top : 24;
    if (!old) li.style.opacity = '0';
    if (dy) {
      li.style.transform = `translateY(${dy}px)`;
      li.style.transition = 'none';
    }
    if (!old || old.rank !== li.dataset.rank) li.classList.add(old && Number(old.rank) < Number(li.dataset.rank) ? 'went-down' : 'went-up');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      li.style.transition = `transform 0.7s var(--ease-snap) ${i * 40}ms, opacity 0.4s ${i * 40}ms`;
      li.style.transform = '';
      li.style.opacity = '';
    }));
  });
}

// On the first draw the list starts in the order of an hour ago and then settles into the current ranks, so a visitor
// sees which items climbed. Later refreshes animate only real changes.
let ranksDrawn = false;
function renderTop(top, byId) {
  const rows = top.items.filter((r) => byId.has(r.item));
  document.getElementById('market-top').hidden = !rows.length;
  const list = document.getElementById('rank-list');
  const html = (rs) => rs.map((r) => rankRow(r, byId.get(r.item))).join('');
  if (!ranksDrawn && rows.some((r) => r.move)) {
    const prev = (r) => (r.move == null ? Infinity : r.rank + r.move);
    const hourAgo = rows.filter((r) => r.move != null).sort((a, b) => prev(a) - prev(b)).map((r, i) => ({ ...r, rank: i + 1, move: 0 }));
    list.innerHTML = html(hourAgo);
    setTimeout(() => flipRanks(list, html(rows)), 900);
  } else if (ranksDrawn) flipRanks(list, html(rows));
  else list.innerHTML = html(rows);
  ranksDrawn = true;
  return rows.length;
}

// The newest listings, kept long (LIVE_ROWS) and fed in like a live feed: listings that arrived since the last refresh
// (and on the first draw the newest few) drop in one at a time at the top, spread over the time until the next refresh,
// while the oldest row slides out. "12초 전" ticks every second, and a thin bar shows when the next refresh comes.
// One listing = item, seller, price. Not the seen time: a listing the collector sees again is not a new one (it used to
// re-enter the queue every pass and push real new listings minutes back, owner 2026-12-20 "실시간매물 올라오는 속도가 느리다").
const rowKey = (r) => `${r.item}|${r.seller}|${r.price}`;
let shownRows = null, pendingRows = [], dripTimer = 0, liveById = null, liveCatalog = null, liveCatalogLoaded = 0;
const FIRST_DRIP = 4;

// Listing options as one word: "+3", "정옵", "2상", "1하" (opt-grade.js); the hover card shows the full stats.
function optShort(r) {
  const b = optBadge(r.item, r.opts);
  return b ? `<span class="opt ${b.cls}">${escHtml(b.text)}</span>` : '';
}
function recentRow(r, it, fresh) {
  return `<li class="${r.sold ? 'sold' : ''}${fresh ? ' fresh' : ''}" data-key="${escHtml(rowKey(r))}" data-price-band="${listingPriceBand(r, liveCatalog)}" data-item-list="home_recent"${r.opts ? itemAttrs(it.id, r.opts, 'listing') : ''}><a href="${live.dataset.price}?item=${it.id}&src=home" data-live-item="${it.id}">
<img src="https://maplestory.io/api/MCW/1.2/item/${it.id}/icon" alt="" width="26" height="26" loading="lazy">
<span class="name">${newMark(r.seen)}<span class="nm">${escHtml(it.name)}</span>${r.sold ? `<span class="tag">${escHtml(liveText.sold)}</span>` : ''}${optShort(r)}</span>
<span class="price">${priceBadge(listingPriceBand(r, liveCatalog), korean)}${mesos(r.price)}${r.qty > 1 ? ` <small>×${r.qty}</small>` : ''}</span>
<span class="meta">${escHtml(r.seller)} · CH ${r.channel} · ${placeLabel(r.room, korean)}</span>
<span class="ago" data-seen="${escHtml(r.seen)}">${ago(r.seen)}</span></a></li>`;
}

// Put one waiting listing on top of the list: it slides in and glows, the last row leaves.
function dripOne() {
  const list = document.getElementById('live-rows');
  const r = pendingRows.pop();
  if (!r || !list) return;
  shownRows.unshift(r);
  list.querySelector('.market-empty')?.remove();
  list.insertAdjacentHTML('afterbegin', recentRow(r, liveById.get(r.item), true));
  const li = list.firstElementChild;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    li.animate([{ opacity: 0, transform: 'translateY(-14px)' }, { opacity: 1, transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  setTimeout(() => li.classList.remove('fresh'), 6000);
  while (shownRows.length > LIVE_ROWS) { shownRows.pop(); list.lastElementChild?.remove(); }
  const note = document.getElementById('live-fresh');
  if (note) { note.textContent = liveText.fresh.replace('{n}', 1); note.hidden = false; clearTimeout(dripOne.t); dripOne.t = setTimeout(() => (note.hidden = true), 4000); }
}
function scheduleDrip(span) {
  clearInterval(dripTimer);
  if (!pendingRows.length) return;
  const gap = Math.max(900, Math.min(8000, span / (pendingRows.length + 1)));
  dripOne();
  dripTimer = setInterval(() => { if (!pendingRows.length) return clearInterval(dripTimer); if (!document.hidden) dripOne(); }, gap);
}

function renderRecent(rows, byId) {
  liveById = byId;
  const all = rows.filter((r) => byId.has(r.item)).slice(0, LIVE_ROWS + 10);
  const list = document.getElementById('live-rows');
  if (!shownRows) {
    // First draw: everything but the newest few, which then arrive one by one in the next seconds.
    const drip = all.length > LIVE_ROWS / 2 ? Math.min(FIRST_DRIP, all.length - 1) : 0;
    shownRows = all.slice(drip, drip + LIVE_ROWS);
    pendingRows = all.slice(0, drip);
    list.innerHTML = shownRows.map((r) => recentRow(r, byId.get(r.item), false)).join('');
    if (pendingRows.length) setTimeout(() => scheduleDrip(6000), 700);
    return all.length;
  }
  // Refresh price labels in place without replacing focused item links.
  const latest = new Map(all.map(r => [rowKey(r), r]));
  shownRows = shownRows.map(r => latest.get(rowKey(r)) || r);
  const current = new Map(shownRows.map(r => [rowKey(r), r]));
  list.querySelectorAll('li[data-key]').forEach(el => {
    const r = current.get(el.dataset.key);
    if (!r) return;
    const band = listingPriceBand(r, liveCatalog);
    el.dataset.priceBand = band;
    el.querySelector('.listing-price-badge')?.remove();
    el.querySelector('.price')?.insertAdjacentHTML('afterbegin', priceBadge(band, korean));
  });
  // Later refreshes: only listings not yet on screen or waiting, oldest first at the end of the queue.
  const known = new Set([...shownRows, ...pendingRows].map(rowKey));
  const fresh = all.filter((r) => !known.has(rowKey(r)));
  // A few new ones slide in one by one; a whole shop's batch (or a backlog) goes on top at once, newest first, so the
  // top row is always the newest listing the server has.
  if (fresh.length > 3 || pendingRows.length + fresh.length > 3) {
    clearInterval(dripTimer);
    const keep = new Set(fresh.map(rowKey).concat(pendingRows.map(rowKey)));
    const top = all.filter((r) => keep.has(rowKey(r)));
    pendingRows = [];
    shownRows = [...top, ...shownRows.filter((r) => !keep.has(rowKey(r)))].slice(0, LIVE_ROWS);
    list.innerHTML = shownRows.map((r, i) => recentRow(r, byId.get(r.item), i < top.length)).join('');
    setTimeout(() => list.querySelectorAll('li.fresh').forEach((el) => el.classList.remove('fresh')), 6000);
    const note = document.getElementById('live-fresh');
    if (note) { note.textContent = liveText.fresh.replace('{n}', top.length); note.hidden = false; clearTimeout(dripOne.t); dripOne.t = setTimeout(() => (note.hidden = true), 4000); }
  } else if (fresh.length) {
    pendingRows = [...fresh, ...pendingRows];
    scheduleDrip(Math.min(6000, refreshMs() * 0.6));
  }
  return shownRows.length + pendingRows.length;
}

// "12초 전" ticks every second, and the bar under the title fills up until the next refresh.
let lastRefresh = Date.now();
setInterval(() => {
  if (document.hidden) return;
  document.querySelectorAll('#live-rows .ago[data-seen]').forEach((el) => (el.textContent = ago(el.dataset.seen)));
  const first = document.querySelector('#live-rows .ago[data-seen]');
  if (first) document.getElementById('live-updated').textContent = liveText.updated.replace('{t}', ago(first.dataset.seen));
  const checked = document.getElementById('recent-ago');
  if (checked) checked.textContent = liveText.checked.replace('{t}', ago(new Date(lastRefresh).toISOString().slice(0, 19).replace('T', ' ')));
  const bar = document.getElementById('live-next');
  if (bar) bar.style.setProperty('--p', Math.min(1, (Date.now() - lastRefresh) / refreshMs()).toFixed(3));
}, 1000);

// ?preview=market shows the section with made-up numbers (clearly labelled) so it can be reviewed before real scans exist.
const PREVIEW = new URLSearchParams(location.search).get('preview') === 'market';
const PREVIEW_ITEMS = [[1372002, 580000], [2000001, 25], [2040801, 250000], [2070001, 122000], [2040800, 1150000], [2070006, 433000], [1472001, 95000], [2000002, 40], [4010000, 78], [4020000, 70]];

function previewData() {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const stamp = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString().slice(0, 19).replace('T', ' ');
  const items = PREVIEW_ITEMS.map(([item, base], i) => {
    const spark = Array.from({ length: 7 }, (_, d) => Math.round(base * (1 + (rnd() - 0.5) * 0.16 + (i % 3 === 0 ? d * 0.012 : -d * 0.008))));
    const change = Math.round(((spark[6] - spark[5]) / spark[5]) * 1000) / 10;
    return { item, rank: i + 1, move: i === 2 ? null : Math.round((rnd() - 0.5) * 6), avg: spark[6], n: 20 - i, sold: 6 - (i % 4), change, spark };
  });
  const sellers = ['SampleShop1', 'SampleShop2', 'SampleShop3', 'SampleShop4', 'SampleShop5'];
  const recent = PREVIEW_ITEMS.slice(0, 5).map(([item, base], i) => ({
    item,
    price: Math.round(base * (0.95 + rnd() * 0.1)),
    sold: i % 3 === 1 ? 1 : 0,
    seller: sellers[i],
    channel: 1 + Math.floor(rnd() * 40),
    room: 1 + Math.floor(rnd() * 22),
    seen: stamp(i * 4 + 1)
  }));
  return [{ items }, recent];
}

async function refreshLive() {
  if (!live || !live.dataset.api || document.hidden) return;
  try {
    const get = (path) => fetch(`${live.dataset.api}${path}`, path === '/listings/recent' ? plusInit() : undefined).then((r) => (r.ok ? r.json() : null));
    const [top, recent, reference] = PREVIEW
      ? [...previewData(), null, await loadItems()]
      : await Promise.all([get('/market/top'), get('/listings/recent'), liveCatalog && Date.now() - liveCatalogLoaded < 300000 ? liveCatalog : fetch(`${live.dataset.api}/market/catalog`, { signal: AbortSignal.timeout(8000) }).then(r => r.ok ? r.json() : null).then(data => { liveCatalogLoaded = Date.now(); return data; }).catch(() => liveCatalog), loadItems()]);
    liveCatalog = reference;
    document.getElementById('market-preview').hidden = !PREVIEW;
    const byId = new Map(items.map((it) => [it.id, it]));
    const ranked = top ? renderTop(top, byId) : 0;
    if (top?.stats && !PREVIEW) document.querySelectorAll('[data-market-stat]').forEach((el) => {
      const n = top.stats[el.dataset.marketStat];
      el.querySelector('dd').textContent = Number(n || 0).toLocaleString(lang);
      el.hidden = !n;
    });
    // No answer from the market: the two live counts (a dash so far, so the hero keeps its height) step aside.
    else if (!PREVIEW) document.querySelectorAll('[data-market-stat]').forEach((el) => { if (el.querySelector('dd').textContent === '–') el.hidden = true; });
    lastRefresh = Date.now();
    if (recent?.some((r) => r.opts)) await loadOptTips();
    const listed = recent ? renderRecent(recent, byId) : 0;
    if (!listed) document.getElementById('live-rows').innerHTML = `<li class="market-empty">${escHtml(liveText.empty)}</li>`;
    if (recent?.length) document.getElementById('live-updated').textContent = liveText.updated.replace('{t}', ago(recent[0].seen));
  } catch (e) {}
}

// One tooltip for every sparkline: the day and its median, following the pointer.
const tip = document.getElementById('spark-tip');
if (live) {
  bindListingClicks(live, { selector: 'a[data-live-item]', idKey: 'liveItem', name: id => liveById?.get(Number(id))?.name || '', list: 'home_top' });
  live.addEventListener('pointermove', (e) => {
    const rect = e.target.closest('.spark rect');
    if (!rect) {
      tip.hidden = true;
      return;
    }
    const svg = rect.closest('svg');
    const back = Number(svg.dataset.n) - 1 - Number(rect.dataset.i);
    const when = svg.dataset.unit === 'hour' ? hourFmt.format(new Date(Date.now() - back * 3600000)) : dayFmt.format(new Date(Date.now() - back * 86400000));
    tip.innerHTML = `<b>${mesos(Number(rect.dataset.v))}</b>${when}`;
    tip.style.left = `${e.clientX + 12}px`;
    tip.style.top = `${e.clientY - 40}px`;
    tip.hidden = false;
  });
  live.addEventListener('pointerleave', () => (tip.hidden = true));
  live.addEventListener('click', (e) => {
    // TOP 10 and just-listed rows open the item's price panel (chart and price range) directly, not a search list.
    const a = e.target.closest('a[data-live-item]');
    if (a) track('live_market_click', { item_id: a.dataset.liveItem, list: a.closest('#rank-list') ? 'top' : 'recent' });
  });
  // The feed refreshes itself every RECENT_REFRESH_MS while the tab is visible; the button does the same at once.
  // /listings/recent is cached at the edge for 20 s and shared by every visitor, so neither adds database load as the
  // audience grows (at most ~3 small reads a minute per data centre). The button has a 10-second cooldown.
  // The feed refreshes itself every RECENT_REFRESH_MS while the tab is visible. /listings/recent is cached at the edge
  // for 20 s and shared by every visitor, so this adds no database load as the audience grows.
  const refreshRecent = async () => {
    if (!liveById || !live.dataset.api || PREVIEW || document.hidden) return;
    try {
      const rows = await fetch(`${live.dataset.api}/listings/recent`, plusInit()).then((r) => (r.ok ? r.json() : null));
      lastRefresh = Date.now();
      if (rows?.some((r) => r.opts)) await loadOptTips();
      if (rows) renderRecent(rows, liveById);
    } catch {}
  };
  const loopRecent = () => setTimeout(async () => { await refreshRecent(); loopRecent(); }, refreshMs());
  loopRecent();
  refreshLive();
  setInterval(refreshLive, LIVE_REFRESH_MS);
  document.addEventListener('visibilitychange', refreshLive);
}

// "Pick up where you left off": the market wishlist and recently opened items saved by this browser, with their current
// price summary from one request, so a returning visitor goes straight back to the item they were watching.
const mine = document.getElementById('live-mine');
async function renderMine() {
  if (!mine || !live?.dataset.api) return;
  let wish = [], recentIds = [];
  try {
    const list = (k) => { const v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v.filter((id) => Number.isInteger(id)) : []; };
    wish = list('gms-market-wishlist');
    recentIds = list('gms-market-recent').filter((id) => !wish.includes(id));
  } catch (e) {}
  if (!wish.length && !recentIds.length) { mine.hidden = true; return; }
  let index;
  try { index = new Map((await loadItems()).map((it) => [it.id, it])); } catch (e) { return; }
  wish = wish.filter((id) => index.has(id));
  recentIds = recentIds.filter((id) => index.has(id)).slice(0, 5);
  if (!wish.length && !recentIds.length) { mine.hidden = true; return; }
  let summary = {};
  try {
    const r = await fetch(`${live.dataset.api}/prices?ids=${[...wish, ...recentIds].slice(0, 60).join(',')}`);
    if (r.ok) summary = await r.json();
  } catch (e) {}
  const chip = (id, kind) => {
    const it = index.get(id), p = summary[id];
    return `<a class="mine-chip" href="${live.dataset.price}?item=${id}&src=home" data-kind="${kind}" data-item="${id}"><img src="https://maplestory.io/api/MCW/1.2/item/${id}/icon" alt="" width="22" height="22" loading="lazy"><span class="mine-name">${escHtml(it.name)}</span>${p?.median ? `<b>${mesos(p.median)}</b><small>${priceBasis[p.basis]}${p.last ? ` · ${ago(p.last)}` : ''}</small>` : `<small>${escHtml(liveText.noTrend)}</small>`}</a>`;
  };
  const group = (title, ids, kind) => ids.length ? `<div class="mine-group"><h4>${escHtml(title)} <span>${ids.length}</span></h4><div class="mine-row">${ids.map((id) => chip(id, kind)).join('')}</div></div>` : '';
  mine.innerHTML = `<div class="mine-head"><h3>${escHtml(liveText.mine)}</h3><a href="${live.dataset.price}?view=items">${escHtml(liveText.mineAll)}</a></div>${group(liveText.mineWish, wish, 'wishlist')}${group(liveText.mineRecent, recentIds, 'recent')}<p class="muted small">${escHtml(liveText.mineNote)}</p>`;
  mine.hidden = false;
}
mine?.addEventListener('click', (e) => {
  const a = e.target.closest('a.mine-chip');
  if (a) track('home_resume_click', { kind: a.dataset.kind, item_id: Number(a.dataset.item) });
});
renderMine();



// A shortcut fills the same input and uses the same matching, keyboard and analytics paths.
document.querySelectorAll('[data-hub-query]').forEach((button) => button.addEventListener('click', () => {
  input.value = button.dataset.hubQuery;
  input.focus({ preventScroll: true });
  input.dispatchEvent(new Event('input', { bubbles: true }));
}));
