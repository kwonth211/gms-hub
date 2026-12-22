// Scanned booths show the last inventory for seven days. Item pages keep the 24-hour price window.
import { checkedAt, recentShop, searchShops, visibleShop, scanAge } from './shop-directory.js';
import { optionSummary } from './mega-option-text.js';
import { itemAttrs } from './item-attrs.js';
import { countView } from './shop-view.js';

const box = document.getElementById('mk-shops-item') || document.getElementById('mk-shops');
if (box) {
  const ko = document.documentElement.lang === 'ko', tr = (k, e) => (ko ? k : e);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const nf = new Intl.NumberFormat(ko ? 'ko-KR' : 'en-US');
  const icon = (id) => `<img src="https://maplestory.io/api/MCW/1.2/item/${id}/icon" alt="" width="18" height="18" loading="lazy">`;
  const FACE = new URL('nav/mushroom.webp?v=n1', import.meta.url).href;
  const COIN = new URL('nav/coin.webp?v=n1', import.meta.url).href;
  const ago = (at) => {
    const m = Math.max(0, Math.floor(scanAge({ at }) / 60000));
    return m < 1 ? tr('방금', 'just now') : m < 60 ? tr(`${m}분 전`, `${m} min ago`) : m < 1440 ? tr(`${Math.floor(m / 60)}시간 전`, `${Math.floor(m / 60)} h ago`) : tr(`${Math.floor(m / 1440)}일 전`, `${Math.floor(m / 1440)} d ago`);
  };
  // Same booth colour per seller as /trade/ (trade-board.js wood()).
  const WOODS = ['wood-gold', 'wood-pink', 'wood-sky', 'wood-mint'];
  const wood = (s) => WOODS[[...String(s.seller)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % WOODS.length];
  const trade = box.dataset.trade;
  // Other pages (home, Shop Scan, sell) reuse the grid (owner 2026-12-13: show the shops so more people scan theirs):
  // data-scan puts a "내 상점도 여기에" booth first, data-place names the page for tracking, data-items/data-market stand in
  // for the market page's own item list and link.
  const scan = box.dataset.scan || '', place = box.dataset.place || 'market', marketPath = box.dataset.market || location.pathname;
  const itemsUrl = box.dataset.items || (document.getElementById('mk-data') && JSON.parse(document.getElementById('mk-data').textContent).itemsUrl);
  // Item pages (data-item): only the shops selling that item, cheapest first, each booth showing its price for it.
  const itemId = Number(box.dataset.item) || 0;
  const directory = place === 'market' && !itemId;
  const linkFor = s => `${trade}?shop=${encodeURIComponent(s.seller)}`;
  const priceOf = (s) => s.items.find((i) => i[0] === itemId && !i[3])?.[1] ?? Infinity;
  const isNew = at => scanAge({ at }) < 30 * 60000;
  const ctaBooth = () => `<a class="trd-shop mks-cta" href="${esc(scan)}" data-scan-cta="shops-${esc(place)}" data-discover="shops_scan" data-discover-place="${esc(place)}">
<span class="trd-booth"><span class="trd-booth-roof" aria-hidden="true"></span><span class="trd-booth-board">${tr('내 상점 자리', 'Your shop here')}</span>
<span class="trd-booth-bar"><span class="mks-cta-plus" aria-hidden="true">+</span></span>
<span class="trd-booth-body"><img class="trd-shop-face dflt" src="${FACE}" alt="" width="96" height="96"><span class="trd-booth-counter" aria-hidden="true"></span></span></span>
<span class="trd-booth-name">${tr('내 상점 스캔', 'Scan my shop')}</span>
<span class="trd-shop-where">${tr('게임 화면 공유 1번', 'Share your game window')}</span>
<span class="trd-shop-foot">${tr('7일간 노출', 'Listed for 7 days')}</span></a>`;
  let shops = [], shown = 0, query = '', recent = false;
  // Market page: the section sits closed above the prices. Links to #mk-shops open it.
  const fold = box.closest('.mks-fold');
  let resetPage = () => {};
  if (fold) {
    const reveal = () => { if (location.hash === '#' + box.id) fold.open = true; };
    reveal();
    addEventListener('hashchange', reveal);
    document.addEventListener('click', (e) => { if (e.target.closest?.(`a[href="#${box.id}"]`)) fold.open = true; });
    // A closed box has no width, so count the booths per row once it is open.
    fold.addEventListener('toggle', () => { if (!fold.open) return; resetPage(); window.track?.('market_shops_fold', { page_type: place }); });
  }
  const names = new Map(), labels = new Map();
  // Ranked uploaders (owner 2026-12-13: "랭킹에 들어간 사람은 뱃지"): this week's top ten by in-game name, 1-3 as medals.
  const rank = new Map();
  const MEDAL = ['🥇', '🥈', '🥉'];
  const badge = (s) => { const r = rank.get(String(s.seller).toLowerCase()); return r ? `<span class="mks-rank${r <= 3 ? ` r${r}` : ''}" title="${esc(tr(`이번 주 기여자 ${r}위`, `#${r} contributor this week`))}">${r <= 3 ? MEDAL[r - 1] : ''}${tr(`기여 ${r}위`, `#${r} uploader`)}</span>` : ''; };
  const booth = (s) => {
    const open = s.items.filter((i) => !i[3]), items = open.length ? open : s.items, more = items.length - 3;
    const old = !recentShop(s);
    const first = names.get(items[0]?.[0]) || '';
    const title = s.title || (!first ? tr(`물건 ${items.length}개`, `${items.length} items`) : items.length > 1 ? tr(`${first} 외 ${items.length - 1}개`, `${first} +${items.length - 1} more`) : first);
    const face = s.face?.photo
      ? `<img class="trd-shop-face" src="${esc(s.face.photo)}" alt="" width="96" height="96" loading="lazy" referrerpolicy="no-referrer">`
      : `<img class="trd-shop-face dflt" src="${FACE}" alt="" width="96" height="96">`;
    return `<a class="trd-shop ${wood(s)}${isNew(checkedAt(s)) ? ' mks-new' : ''}" href="${esc(linkFor(s))}" data-mks aria-label="${esc(old ? tr(`${s.seller}의 상점, ${ago(checkedAt(s))} 스캔, 재고 확인 필요`, `${s.seller}'s shop, scanned ${ago(checkedAt(s))}, check stock`) : open.length ? tr(`${s.seller}의 상점, ${open.length}개 판매 중`, `${s.seller}'s shop, ${open.length} on sale`) : tr(`${s.seller}의 상점, 다 팔림`, `${s.seller}'s shop, sold out`))}">
<span class="trd-booth"><span class="trd-booth-roof" aria-hidden="true"></span><span class="trd-booth-board"${s.title ? ' translate="no"' : ''}>${esc(title)}</span>
<span class="trd-booth-bar"><img class="trd-booth-coin" src="${COIN}" width="16" height="16" alt=""><span class="trd-shop-icons">${items.slice(0, 3).map((i) => icon(i[0])).join('')}${more > 0 ? `<em>+${more}</em>` : ''}</span></span>
<span class="trd-booth-body">${face}<span class="trd-booth-counter" aria-hidden="true"></span></span></span>
<span class="trd-booth-name" translate="no">${esc(s.seller)}</span>${badge(s)}
<span class="trd-shop-where">CH ${s.ch} · ${tr('자유시장', 'FM')} ${s.room}</span>
<span class="trd-shop-foot">${old ? `<b class="mks-old">${open.length ? tr('재고 확인', 'Check stock') : tr('다 팔림','Sold out')}</b>` : itemId && priceOf(s) < Infinity ? `<b class="mks-price">${nf.format(priceOf(s))}</b>` : open.length ? tr(`${open.length}개`, `${open.length} ${open.length === 1 ? 'item' : 'items'}`) : tr('다 팔림', 'Sold out')} · ${ago(checkedAt(s))}</span></a>`;
  };
  // How many booths fit in one row of the grid right now (matches the CSS minmax width).
  const perRow = () => { const grid = box.querySelector('.mks-grid'); const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length : 0; return Math.max(2, cols || Math.floor(((grid?.clientWidth || 360) + 8) / 132)); };
  const draw = () => {
    const grid = box.querySelector('.mks-grid');
    const filtered = searchShops(shops, query, recent, labels);
    const cta = scan && !directory && !itemId;
    const count = Math.max(1, shown - (cta ? 1 : 0));
    grid.innerHTML = (cta ? ctaBooth() : '') + filtered.slice(0, count).map(booth).join('');
    const rest = Math.max(0, filtered.length - count), btn = box.querySelector('.mks-more');
    btn.hidden = rest === 0;
    btn.textContent = tr(`상점 더 보기 · ${nf.format(rest)}곳 남음`, `Show more · ${nf.format(rest)} left`);
    if (directory && shops.length) {
      box.querySelector('.mks-result').textContent = filtered.length ? tr(`${filtered.length}곳`, `${filtered.length} ${filtered.length === 1 ? 'shop' : 'shops'}`) : tr('일치하는 상점이 없어요', 'No shops found');
      box.querySelector('.mks-reset').hidden = !query && !recent;
    }
  };
  // The price table above this anchor can change height after the booths appear.
  // Follow it only on initial navigation and stop as soon as the reader interacts.
  const direct = location.hash === '#' + box.id && scrollY < 10;
  const events = new AbortController();
  if (direct) {
    for (const type of ['pointerdown','wheel','touchstart','keydown','hashchange'])
      window.addEventListener(type, () => events.abort(), { once:true, passive:true, signal:events.signal });
    setTimeout(() => events.abort(), 7000);
  }
  function alignLink() {
    if (!direct || events.signal.aborted) return;
    const align = () => box.scrollIntoView({ block:'start', behavior:'instant' });
    align();
    const workspace = document.getElementById('mb-workspace');
    if (!workspace || !window.ResizeObserver) return;
    const observer = new ResizeObserver(align);
    observer.observe(workspace);
    events.signal.addEventListener('abort', () => observer.disconnect(), { once:true });
  }
  const load = async () => {
    const d = await fetch(`${box.dataset.api}/market/scan-shops${itemId ? '' : '?days=7'}`).then(r => r.ok ? r.json() : null).catch(() => null);
    if (!d && !directory) return;
    shops = (d?.shops || []).filter(s => visibleShop(s)).sort((a,b) => b.at.localeCompare(a.at));
    if (itemId) shops = shops.filter(s => recentShop(s) && priceOf(s) < Infinity).sort((a, b) => priceOf(a) - priceOf(b));
    const top = (d?.top || []).filter((r) => r.name);
    (d?.top || []).forEach((r, i) => { if (r.name && !rank.has(r.name.toLowerCase())) rank.set(r.name.toLowerCase(), i + 1); });
    window.dispatchEvent(new CustomEvent('gms-scan-shops', { detail: shops.filter(s => recentShop(s)).map((x) => `${String(x.seller).toLowerCase()}|${x.ch}|${x.room}`) }));
    if (itemId && !shops.length) {
      if (!scan) return;
      box.innerHTML = `<p class="mks-none">${tr('아직 이 아이템을 파는 스캔 상점이 없어요. 이 아이템을 팔고 있다면 상점을 올려 보세요. 이 칸에 내 상점이 떠요.', 'No scanned shop sells this item yet. Selling it? Upload your shop and it shows up here.')} <a class="btn small-btn" href="${esc(scan)}" data-scan-cta="shops-${esc(place)}" data-discover="shops_scan" data-discover-place="${esc(place)}">${tr('내 상점 스캔', 'Scan my shop')}</a></p>`;
      box.hidden = false;
      return;
    }
    if (!shops.length && !scan && !directory) return;
    const dayCount = shops.filter(s => recentShop(s)).length;
    if (fold) {
      // "Open now" means scanned within a day, the same rule as Discord's open-shops channel.
      recent = dayCount > 0;
      const list = recent ? shops.filter(s => recentShop(s)) : shops;
      const label = fold.querySelector('[data-mks-count]');
      if (!recent) fold.querySelector('[data-mks-title]').textContent = tr('스캔 상점', 'Scanned shops');
      if (list.length) label.textContent = recent ? tr(`${nf.format(list.length)}곳`, nf.format(list.length)) : tr(`최근 7일 ${nf.format(list.length)}곳`, `${nf.format(list.length)} in 7 days`);
      fold.querySelector('[data-mks-names]').textContent = list.slice(0, 5).map(s => s.seller).join(' · ');
    }
    const sub = shops.length ? tr(`최근 7일 ${shops.length}곳 · 24시간 이내 ${dayCount}곳`, `${shops.length} in 7 days · ${dayCount} in 24h`) : tr('아직 등록된 상점이 없어요', 'No shops yet');
    const lead = scan ? `<p class="mks-lead">${tr('내 상점을 스캔하면 7일간 보여요. 다시 스캔하면 목록 맨 위로 올라와요.', 'Scan your shop to list it for 7 days. Scan again to move it to the top.')}</p>` : '';
    const register = directory && scan ? `<a class="btn small-btn mks-add" href="${esc(scan)}" data-scan-cta="shops-market" data-discover="shops_scan" data-discover-place="market">${tr('내 상점 스캔','Scan my shop')}</a>` : '';
    if (!d) {
      box.innerHTML = `<div class="mks-failed">${tr('상점을 불러오지 못했어요.', 'Could not load shops.')} <button type="button" class="btn ghost">${tr('다시 불러오기','Retry')}</button>${register}</div>`;
      box.hidden = false;
      alignLink();
      box.querySelector('button').onclick = e => { e.currentTarget.disabled = true; load(); };
      return;
    }
    const filters = directory && shops.length ? `<div class="mks-tools">
      <input type="search" autocomplete="off" aria-label="${tr('상점 검색','Search shops')}" placeholder="${tr('아이템, 판매자, 간판 검색','Search items, sellers or signs')}">
      <button type="button" aria-pressed="${recent}" class="mks-day">${tr('24시간 이내', 'Last 24h')}</button>
      <button type="button" class="mks-reset" hidden>${tr('초기화','Reset')}</button>
      <span class="mks-result" role="status"></span></div>` : '';
    // This week's top uploaders (home only): a small thank-you row that also says scanning is noticed.
    const medal = ['🥇', '🥈', '🥉'];
    const topRow = box.dataset.top && top.length ? `<p class="mks-top"><span>${tr('이번 주 많이 올린 사람', 'Top uploaders this week')}</span>${top.slice(0, 3).map((r, i) => `<b translate="no">${medal[i]} ${esc(r.name)}</b>`).join('')}<a href="${esc(box.dataset.top)}">${tr('순위 보기', 'Leaderboard')}</a></p>` : '';
    const board = `<a href="${trade}#tb-shops" data-mks-all>${tr('팝니다·삽니다에서 보기', 'Open the trade board')}</a>`;
    const h = itemId ? tr(`이 아이템 파는 상점 <small>${nf.format(shops.length)}곳 · 싼 순서</small>`, `Shops selling this <small>${nf.format(shops.length)} · cheapest first</small>`) : `${tr('스캔 상점', 'Scanned shops')} <small>${sub}</small>`;
    box.innerHTML = `<div class="mks-head"><h2>${h}</h2>${register || board}</div>${itemId ? '' : lead}${topRow}${filters}<div class="mks-grid"></div><button type="button" class="mks-more" hidden></button>${register ? `<div class="mks-board">${board}</div>` : ''}`;
    box.hidden = false;
    resetPage = () => { shown = perRow() * (fold ? 2 : 1); draw(); };
    resetPage();
    if (filters) {
      const input = box.querySelector('.mks-tools input'), day = box.querySelector('.mks-day');
      input.oninput = () => { query = input.value; resetPage(); };
      day.onclick = () => {
        recent = !recent;
        day.setAttribute('aria-pressed', String(recent));
        window.track?.('market_shop_filter', { period: recent ? '24h' : '7d' });
        resetPage();
      };
      box.querySelector('.mks-reset').onclick = () => {
        query = input.value = ''; recent = false;
        day.setAttribute('aria-pressed', 'false'); resetPage(); input.focus();
      };
    }
    alignLink();
    // Item names for the sign boards (a shop without a title shows its first item) and the shop window.
    {
      const url = itemsUrl;
      if (url && shops.length) fetch(url).then((r) => r.json()).then((j) => { for (const r of j) { names.set(r[0], (ko ? r[1] : r[2]) || r[2] || r[1]); labels.set(r[0], [r[1],r[2]].join('|')); } draw(); }).catch(() => {});
    }
  };
  // The shop window, drawn like the one on /trade/ (same classes, so the same booth colours).
  let dlg = null;
  const openShop = (s) => {
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.setAttribute('aria-labelledby', 'mks-dlg-h');
      document.body.append(dlg);
      dlg.addEventListener('click', async (e) => {
        if (e.target === dlg || e.target.closest('[data-close]')) return dlg.close();
        const share = e.target.closest('[data-shop-link]');
        if (share) {
          const url = new URL(share.dataset.shopLink, location.href).href;
          try {
            await navigator.clipboard.writeText(url);
            share.textContent = tr('복사됨', 'Copied');
            window.track?.('market_shop_share', { page_type: place });
          } catch { window.prompt(tr('상점 링크를 복사하세요', 'Copy shop link'), url); }
          return;
        }
        const w = e.target.closest('[data-whisper]');
        if (w) {
          try { await navigator.clipboard.writeText(`/w ${w.dataset.whisper} `); const old = w.textContent; w.textContent = tr('복사됨', 'Copied'); setTimeout(() => (w.textContent = old), 1200); } catch {}
          window.track?.('market_shop_whisper', { page_type: place });
        }
      });
    }
    const market = marketPath;
    const old = !recentShop(s);
    const rows = s.items.map(([id, price, qty, sold, opts]) => {
      const extra = opts ? optionSummary(opts, ko) : '';
      return `<li class="trd-si${sold ? ' sold' : ''}"><span class="trd-si-icon"${itemAttrs(id, opts, 'listing')}>${icon(id).replace(/width="18" height="18"/, 'width="32" height="32"')}${qty > 1 ? `<b>${nf.format(qty)}</b>` : ''}</span>
<span class="trd-si-name"><a href="${market}?item=${id}"${itemAttrs(id, opts, 'listing')}>${esc(names.get(id) || `#${id}`)}</a>${extra ? `<small>${esc(extra)}</small>` : ''}</span>
<span class="trd-si-price">${sold ? `<em>${tr('판매 완료', 'Sold')}</em>` : `<b>${nf.format(price)}</b><small>${qty > 1 ? tr('개당', 'each') : tr('메소', 'mesos')}</small>`}</span><span class="trd-si-vs"></span></li>`;
    }).join('');
    const face = s.face?.photo ? `<img class="trd-shop-face" src="${esc(s.face.photo)}" alt="" width="56" height="56" referrerpolicy="no-referrer">` : `<img class="trd-shop-face dflt" src="${FACE}" alt="" width="56" height="56">`;
    dlg.className = `trd-shopdlg ${wood(s)}`;
    dlg.innerHTML = `<div class="trd-shopdlg-head">${face}<div><h2 id="mks-dlg-h">${esc(tr(`${s.seller}의 상점`, `${s.seller}'s shop`))} ${badge(s)}</h2>
${s.title ? `<p class="trd-shopdlg-sign" translate="no">“${esc(s.title)}”</p>` : ''}<p>CH ${s.ch} · ${tr('자유시장', 'FM')} ${s.room}${s.face?.level ? ` · Lv.${s.face.level}` : ''} · ${tr(`마지막 확인 ${ago(checkedAt(s))}`, `last seen ${ago(checkedAt(s))}`)}</p></div>
<button type="button" class="trd-shopdlg-x" data-close aria-label="${tr('닫기', 'Close')}">×</button></div>
${old ? `<p class="mks-warning">${tr('마지막 스캔 뒤 하루가 지났어요. 이동하기 전에 귓말로 재고와 위치를 물어보세요.', 'Scanned over a day ago. Whisper the seller to check stock and location before you travel.')}</p>` : ''}
<ul class="trd-silist">${rows}</ul>
<div class="trd-shopdlg-foot"><button type="button" class="btn small-btn" data-whisper="${esc(s.seller)}">${tr('귓말 복사', 'Copy whisper')}</button>
<button type="button" class="btn ghost small-btn" data-shop-link="${esc(linkFor(s))}">${tr('상점 링크 복사', 'Copy shop link')}</button>
<span class="mks-dlg-views" data-views>${s.views ? tr(`오늘 이 상점을 ${nf.format(s.views)}번 봤어요`, `Viewed ${nf.format(s.views)} times today`) : ''}</span>
<span class="muted small">${tr('아이템을 누르면 시세가 나와요.', 'Tap an item for its market price.')}</span></div>`;
    if (!dlg.open) dlg.showModal();
    dlg.dataset.shop = s.seller;
    countView(box.dataset.api, s.seller).then((n) => {
      if (!n || !dlg.open || dlg.dataset.shop !== s.seller) return;
      const el = dlg.querySelector('[data-views]');
      if (el) el.textContent = tr(`오늘 이 상점을 ${nf.format(n)}번 봤어요`, `Viewed ${nf.format(n)} times today`);
    });
    window.track?.('market_shop_open', { page_type: place, period: old ? 'older' : '24h', filtered: !!query, items: s.items.filter((i) => !i[3]).length });
  };
  box.addEventListener('click', (e) => {
    if (e.target.closest('.mks-more')) { shown += perRow() * 2; draw(); window.track?.('market_shops_more', { page_type: place, shown }); return; }
    const a = e.target.closest('[data-mks],[data-mks-all]');
    if (a) window.track?.('market_shops_click', { page_type: place, target: a.hasAttribute('data-mks-all') ? 'all' : 'shop' });
    if (a?.hasAttribute('data-mks') && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
      const s = shops.find((x) => a.getAttribute('href').endsWith(`?shop=${encodeURIComponent(x.seller)}`));
      if (s) { e.preventDefault(); openShop(s); }
    }
  });
  box.addEventListener('error', (e) => { const t = e.target; if (t instanceof HTMLImageElement && t.classList.contains('trd-shop-face') && !t.classList.contains('dflt')) { t.classList.add('dflt'); t.src = FACE; } }, true);
  load();
}
