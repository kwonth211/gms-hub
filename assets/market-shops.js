// "지금 열린 상점" above the market page's tabs (owner 2026-11-27): the Shop Scan shops drawn as the same booths as on
// /trade/, smaller, in a grid. One row first; "더 보기" adds two rows at a time (no sideways scrolling, owner's call).
// Each booth opens the shop's window right here (owner 2026-12-11: a modal, not a jump to /trade/); ctrl/cmd-click still
// opens /trade/?shop=<name> in a new tab. Hidden when no shop has anything left on sale.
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
    const m = Math.max(0, Math.round((Date.now() - Date.parse(`${String(at).replace(' ', 'T')}Z`)) / 60000));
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
  const priceOf = (s) => s.items.find((i) => i[0] === itemId && !i[3])?.[1] ?? Infinity;
  const isNew = (at) => Date.now() - Date.parse(`${String(at).replace(' ', 'T')}Z`) < 30 * 60000;
  const ctaBooth = () => `<a class="trd-shop mks-cta" href="${esc(scan)}" data-scan-cta="shops-${esc(place)}" data-discover="shops_scan" data-discover-place="${esc(place)}">
<span class="trd-booth"><span class="trd-booth-roof" aria-hidden="true"></span><span class="trd-booth-board">${tr('내 상점 자리', 'Your shop here')}</span>
<span class="trd-booth-bar"><span class="mks-cta-plus" aria-hidden="true">+</span></span>
<span class="trd-booth-body"><img class="trd-shop-face dflt" src="${FACE}" alt="" width="96" height="96"><span class="trd-booth-counter" aria-hidden="true"></span></span></span>
<span class="trd-booth-name">${tr('내 상점 올리기', 'Add my shop')}</span>
<span class="trd-shop-where">${tr('게임 화면 공유 1번', 'Share your game window')}</span>
<span class="trd-shop-foot">${tr('귓말로 손님이 와요', 'Buyers whisper you')}</span></a>`;
  let shops = [], shown = 0, names = new Map();
  // Ranked uploaders (owner 2026-12-13: "랭킹에 들어간 사람은 뱃지"): this week's top ten by in-game name, 1-3 as medals.
  const rank = new Map();
  const MEDAL = ['🥇', '🥈', '🥉'];
  const badge = (s) => { const r = rank.get(String(s.seller).toLowerCase()); return r ? `<span class="mks-rank${r <= 3 ? ` r${r}` : ''}" title="${esc(tr(`이번 주 기여자 ${r}위`, `#${r} contributor this week`))}">${r <= 3 ? MEDAL[r - 1] : ''}${tr(`기여 ${r}위`, `#${r} uploader`)}</span>` : ''; };
  const booth = (s) => {
    const open = s.items.filter((i) => !i[3]), items = open.length ? open : s.items, more = items.length - 3;
    const first = names.get(items[0]?.[0]) || '';
    const title = s.title || (!first ? tr(`${items.length}개 판매`, `${items.length} for sale`) : items.length > 1 ? tr(`${first} 외 ${items.length - 1}개`, `${first} +${items.length - 1} more`) : first);
    const face = s.face?.photo
      ? `<img class="trd-shop-face" src="${esc(s.face.photo)}" alt="" width="96" height="96" loading="lazy" referrerpolicy="no-referrer">`
      : `<img class="trd-shop-face dflt" src="${FACE}" alt="" width="96" height="96">`;
    return `<a class="trd-shop ${wood(s)}${isNew(s.at) ? ' mks-new' : ''}" href="${trade}?shop=${encodeURIComponent(s.seller)}" data-mks aria-label="${esc(open.length ? tr(`${s.seller}의 상점, ${open.length}개 판매 중`, `${s.seller}'s shop, ${open.length} on sale`) : tr(`${s.seller}의 상점, 다 팔림`, `${s.seller}'s shop, sold out`))}">
<span class="trd-booth"><span class="trd-booth-roof" aria-hidden="true"></span><span class="trd-booth-board"${s.title ? ' translate="no"' : ''}>${esc(title)}</span>
<span class="trd-booth-bar"><img class="trd-booth-coin" src="${COIN}" width="16" height="16" alt=""><span class="trd-shop-icons">${items.slice(0, 3).map((i) => icon(i[0])).join('')}${more > 0 ? `<em>+${more}</em>` : ''}</span></span>
<span class="trd-booth-body">${face}<span class="trd-booth-counter" aria-hidden="true"></span></span></span>
<span class="trd-booth-name" translate="no">${esc(s.seller)}</span>${badge(s)}
<span class="trd-shop-where">CH ${s.ch} · ${tr('자유시장', 'FM')} ${s.room}</span>
<span class="trd-shop-foot">${itemId && priceOf(s) < Infinity ? `<b class="mks-price">${nf.format(priceOf(s))}</b>` : open.length ? tr(`${open.length}개`, `${open.length} items`) : tr('다 팔림', 'Sold out')} · ${ago(s.at)}</span>${s.views ? `<span class="mks-views">${tr(`오늘 ${nf.format(s.views)}명 봄`, `${nf.format(s.views)} views today`)}</span>` : ''}</a>`;
  };
  // How many booths fit in one row of the grid right now (matches the CSS minmax width).
  const perRow = () => { const grid = box.querySelector('.mks-grid'); const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length : 0; return Math.max(2, cols || Math.floor(((grid?.clientWidth || 360) + 8) / 132)); };
  const draw = () => {
    const grid = box.querySelector('.mks-grid');
    grid.innerHTML = (scan ? ctaBooth() : '') + shops.slice(0, scan ? shown - 1 : shown).map(booth).join('');
    const rest = shops.length - (scan ? shown - 1 : shown), btn = box.querySelector('.mks-more');
    btn.hidden = rest <= 0;
    btn.textContent = tr(`상점 ${nf.format(rest)}곳 더 보기`, `Show ${nf.format(rest)} more`);
  };
  const load = async () => {
    const d = await fetch(`${box.dataset.api}/market/scan-shops`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    shops = (d?.shops || []).filter((s) => s.items.length).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    if (itemId) shops = shops.filter((s) => priceOf(s) < Infinity).sort((a, b) => priceOf(a) - priceOf(b));
    const top = (d?.top || []).filter((r) => r.name);
    (d?.top || []).forEach((r, i) => { if (r.name && !rank.has(r.name.toLowerCase())) rank.set(r.name.toLowerCase(), i + 1); });
    window.dispatchEvent(new CustomEvent('gms-scan-shops', { detail: shops.map((x) => `${String(x.seller).toLowerCase()}|${x.ch}|${x.room}`) }));
    if (itemId && !shops.length) {
      if (!scan) return;
      box.innerHTML = `<p class="mks-none">${tr('아직 이 아이템을 파는 스캔 상점이 없어요. 이 아이템을 팔고 있다면 상점을 올려 보세요. 이 칸에 내 상점이 떠요.', 'No scanned shop sells this item yet. Selling it? Upload your shop and it shows up here.')} <a class="btn small-btn" href="${esc(scan)}" data-scan-cta="shops-${esc(place)}" data-discover="shops_scan" data-discover-place="${esc(place)}">${tr('내 상점 올리기', 'Add my shop')}</a></p>`;
      box.hidden = false;
      return;
    }
    if (!shops.length && !scan) return;
    const fresh = shops.filter((s) => isNew(s.at)).length;
    const sub = shops.length ? tr(`${nf.format(shops.length)}곳 · 최근 24시간${fresh ? ` · 30분 안에 ${fresh}곳` : ''}`, `${nf.format(shops.length)} · last 24 hours${fresh ? ` · ${fresh} in 30 min` : ''}`) : tr('오늘은 아직 없어요. 첫 상점을 올려 보세요', 'None yet today. Be the first');
    const lead = scan ? `<p class="mks-lead">${tr('게임 화면을 한 번 공유하면 내 상점이 여기 올라가요. 보고 온 사람이 귓말로 찾아와요.', 'Share your game window once and your shop shows up here. Buyers whisper you from it.')}</p>` : '';
    // This week's top uploaders (home only): a small thank-you row that also says scanning is noticed.
    const medal = ['🥇', '🥈', '🥉'];
    const topRow = box.dataset.top && top.length ? `<p class="mks-top"><span>${tr('이번 주 많이 올린 사람', 'Top uploaders this week')}</span>${top.slice(0, 3).map((r, i) => `<b translate="no">${medal[i]} ${esc(r.name)}</b>`).join('')}<a href="${esc(box.dataset.top)}">${tr('순위 보기', 'Leaderboard')}</a></p>` : '';
    const h = itemId ? tr(`이 아이템 파는 상점 <small>${nf.format(shops.length)}곳 · 싼 순서</small>`, `Shops selling this <small>${nf.format(shops.length)} · cheapest first</small>`) : `${tr('지금 열린 상점', 'Open shops now')} <small>${sub}</small>`;
    box.innerHTML = `<div class="mks-head"><h2>${h}</h2><a href="${trade}#tb-shops" data-mks-all>${tr('팝니다·삽니다에서 보기', 'Open the trade board')}</a></div>${itemId ? '' : lead}${topRow}<div class="mks-grid"></div><button type="button" class="mks-more" hidden></button>`;
    box.hidden = false;
    shown = perRow();
    draw();
    // Item names for the sign boards (a shop without a title shows its first item) and the shop window.
    {
      const url = itemsUrl;
      if (url && shops.length) fetch(url).then((r) => r.json()).then((j) => { for (const r of j) names.set(r[0], (ko ? r[1] : r[2]) || r[2] || r[1]); draw(); }).catch(() => {});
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
        const w = e.target.closest('[data-whisper]');
        if (w) {
          try { await navigator.clipboard.writeText(`/w ${w.dataset.whisper} `); const old = w.textContent; w.textContent = tr('복사됨', 'Copied'); setTimeout(() => (w.textContent = old), 1200); } catch {}
          window.track?.('market_shop_whisper', { page_type: place });
        }
      });
    }
    const market = marketPath;
    const rows = s.items.map(([id, price, qty, sold, opts]) => {
      const extra = opts ? optionSummary(opts, ko) : '';
      return `<li class="trd-si${sold ? ' sold' : ''}"><span class="trd-si-icon"${itemAttrs(id, opts, 'listing')}>${icon(id).replace(/width="18" height="18"/, 'width="32" height="32"')}${qty > 1 ? `<b>${nf.format(qty)}</b>` : ''}</span>
<span class="trd-si-name"><a href="${market}?item=${id}"${itemAttrs(id, opts, 'listing')}>${esc(names.get(id) || `#${id}`)}</a>${extra ? `<small>${esc(extra)}</small>` : ''}</span>
<span class="trd-si-price">${sold ? `<em>${tr('판매 완료', 'Sold')}</em>` : `<b>${nf.format(price)}</b><small>${qty > 1 ? tr('개당', 'each') : tr('메소', 'mesos')}</small>`}</span><span class="trd-si-vs"></span></li>`;
    }).join('');
    const face = s.face?.photo ? `<img class="trd-shop-face" src="${esc(s.face.photo)}" alt="" width="56" height="56" referrerpolicy="no-referrer">` : `<img class="trd-shop-face dflt" src="${FACE}" alt="" width="56" height="56">`;
    dlg.className = `trd-shopdlg ${wood(s)}`;
    dlg.innerHTML = `<div class="trd-shopdlg-head">${face}<div><h2 id="mks-dlg-h">${esc(tr(`${s.seller}의 상점`, `${s.seller}'s shop`))} ${badge(s)}</h2>
${s.title ? `<p class="trd-shopdlg-sign" translate="no">“${esc(s.title)}”</p>` : ''}<p>CH ${s.ch} · ${tr('자유시장', 'FM')} ${s.room}${s.face?.level ? ` · Lv.${s.face.level}` : ''} · ${tr(`마지막 확인 ${ago(s.at)}`, `last seen ${ago(s.at)}`)}</p></div>
<button type="button" class="trd-shopdlg-x" data-close aria-label="${tr('닫기', 'Close')}">×</button></div>
<ul class="trd-silist">${rows}</ul>
<div class="trd-shopdlg-foot"><button type="button" class="btn small-btn" data-whisper="${esc(s.seller)}">${tr('귓말 복사', 'Copy whisper')}</button>
<span class="mks-dlg-views" data-views>${s.views ? tr(`오늘 ${nf.format(s.views)}명이 이 상점을 봤어요`, `${nf.format(s.views)} people viewed this shop today`) : ''}</span>
<span class="muted small">${tr('상점 스캔으로 주인이 직접 올린 상점이에요. 아이템을 누르면 그 아이템 시세가 나와요.', 'The owner uploaded this shop with Shop Scan. Tap an item for its market price.')}</span></div>`;
    if (!dlg.open) dlg.showModal();
    countView(box.dataset.api, s.seller).then((n) => {
      if (!n || !dlg.open) return;
      const el = dlg.querySelector('[data-views]');
      if (el) el.textContent = tr(`오늘 ${nf.format(n)}명이 이 상점을 봤어요`, `${nf.format(n)} people viewed this shop today`);
    });
    window.track?.('market_shop_open', { page_type: place, items: s.items.filter((i) => !i[3]).length });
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
