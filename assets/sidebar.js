// Sidebar favorites (owner, 2026-12-08: "노션처럼 즐겨찾는 메뉴만 모아서"): a ☆ beside every page adds it; pages are dragged
// in from the menu and reordered by dragging. Kept in localStorage 'gms-sb-fav' (follows a logged-in visitor's account).
// Sidebar actions go to GA as one event 'sidebar' (owner 2026-12-09: count what people do per menu).
// ui_value = action, ui_area = menu group (or fav / top / header), ui_label = row label, link_url = page.
const sbLog = (action, area = '', label = '', href = '') => {
  try { window.track?.('sidebar', { ui_value: action, ui_area: area, ui_label: String(label).replace(/\s+/g, ' ').trim().slice(0, 60), link_url: href, page_type: document.body?.dataset.page || location.pathname.split('/').filter(Boolean).slice(1, 3).join('/') || 'home' }); } catch {}
};
(() => {
  // Open / close (wide screens). Remembered in gms-sb-closed; a logged-in visitor's account carries it to other devices.
  // Phones and tablets (<1280px, owner 2026-12-11): the same ☰ opens the sidebar as a drawer over the page instead.
  const narrow = matchMedia('(max-width: 1279px)'), sbEl = document.querySelector('.sb'), html = document.documentElement;
  let opener = null;
  const drawer = (open, how = '') => {
    if (!sbEl || open === html.hasAttribute('data-sb-drawer')) return;
    html.toggleAttribute('data-sb-drawer', open);
    if (open) { opener = document.activeElement; sbEl.querySelector('.sb-dclose')?.focus({ preventScroll: true }); (sbEl.querySelector('[aria-current="page"]') || sbEl.querySelector('.sb-home'))?.scrollIntoView({ block: 'center' }); }
    else opener?.focus?.({ preventScroll: true });
    sbLog(open ? 'drawer_open' : 'drawer_close', how || 'header');
  };
  if (sbEl) {
    const ko = html.lang === 'ko', home = sbEl.querySelector('.sb-home');
    const head = document.createElement('div');
    head.className = 'sb-dhead';
    head.innerHTML = `<a href="${home ? home.getAttribute('href') : '/'}"><img src="/assets/logo-256.webp?v=b1" width="30" height="30" alt="">GMS Hub</a><button type="button" class="sb-dclose" aria-label="${ko ? '메뉴 닫기' : 'Close menu'}">×</button>`;
    sbEl.prepend(head);
    head.querySelector('.sb-dclose').addEventListener('click', () => drawer(false, 'close'));
    const scrim = document.createElement('div');
    scrim.className = 'sb-scrim'; scrim.addEventListener('click', () => drawer(false, 'scrim'));
    sbEl.after(scrim);
    sbEl.addEventListener('click', (e) => { const a = e.target.closest('a[href]'); if (a && narrow.matches && !e.target.closest('.sb-star')) html.removeAttribute('data-sb-drawer'); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && html.hasAttribute('data-sb-drawer')) drawer(false, 'esc'); }, true);
    narrow.addEventListener?.('change', () => { if (!narrow.matches) html.removeAttribute('data-sb-drawer'); });
    addEventListener('pageshow', (e) => { if (e.persisted) html.removeAttribute('data-sb-drawer'); });
  }
  for (const b of document.querySelectorAll('[data-sb-toggle]')) b.addEventListener('click', () => {
    if (narrow.matches) { drawer(!html.hasAttribute('data-sb-drawer')); return; }
    const closed = !document.documentElement.hasAttribute('data-sb-closed');
    document.documentElement.toggleAttribute('data-sb-closed', closed);
    try { localStorage.setItem('gms-sb-closed', closed ? '1' : '0'); } catch {} sbLog(closed ? 'sidebar_close' : 'sidebar_open', 'header');
  });
  // Width: drag the handle on the right edge (180–360px), saved on release; double-click goes back to 232px.
  const grip = document.querySelector('[data-sb-resize]'), root = document.documentElement;
  if (grip) {
    const setW = (w) => root.style.setProperty('--sb-w', Math.round(Math.min(360, Math.max(180, w))) + 'px');
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); grip.setPointerCapture(e.pointerId); root.setAttribute('data-sb-resizing', '');
      const move = (ev) => setW(ev.clientX);
      const up = () => { grip.removeEventListener('pointermove', move); root.removeAttribute('data-sb-resizing'); const w = parseInt(getComputedStyle(root).getPropertyValue('--sb-w')) || 232; try { localStorage.setItem('gms-sb-w', String(w)); } catch {} sbLog('resize', 'top', String(w)); };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up, { once: true }); grip.addEventListener('pointercancel', up, { once: true });
    });
    grip.addEventListener('dblclick', () => { root.style.removeProperty('--sb-w'); try { localStorage.removeItem('gms-sb-w'); } catch {} sbLog('resize_reset', 'top'); });
  }
  addEventListener('storage', (e) => { if (e.key === 'gms-sb-w') { const w = +e.newValue; if (w >= 180 && w <= 360) root.style.setProperty('--sb-w', w + 'px'); else root.style.removeProperty('--sb-w'); }
    if (e.key === 'gms-sb-closed') document.documentElement.toggleAttribute('data-sb-closed', e.newValue === '1'); });
})();
(() => {
  const sb = document.querySelector('.sb'), box = sb && sb.querySelector('[data-sb-fav]');
  if (!box) return;
  const KEY = 'gms-sb-fav', list = box.querySelector('[data-fav-list]'), ko = document.documentElement.lang === 'ko';
  const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => x && x.h && x.l) : []; } catch { return []; } };
  let favs = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(favs)); } catch {} render(); };
  const norm = (h) => String(h).replace(/^\/(ko|en)\//, '/');
  const has = (h) => favs.some((f) => norm(f.h) === norm(h));
  const pathOf = (a) => new URL(a.href, location.href).pathname + new URL(a.href, location.href).search;
  const add = (h, l, at = favs.length) => { if (has(h)) return; favs.splice(at, 0, { h, l }); save(); };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const tree = [...sb.querySelectorAll('.sb-group:not(.sb-fav) a[href]')];
  // The build marks pages by path only; a menu entry with a query (모든 매물 = ?view=listings) is marked here.
  const exact = location.search && tree.find((a) => { const u = new URL(a.href, location.href); return u.search && u.pathname === location.pathname && u.search === location.search; });
  if (exact) {
    sb.querySelectorAll('.sb-group a[aria-current]').forEach((a) => a.removeAttribute('aria-current'));
    exact.setAttribute('aria-current', 'page');
    for (let d = exact.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  }
  for (const a of tree) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'sb-star'; b.dataset.h = pathOf(a);
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); const h = b.dataset.h; if (has(h)) { favs = favs.filter((f) => norm(f.h) !== norm(h)); save(); } else add(h, a.title || a.textContent.trim()); });
    a.after(b);
    a.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-sb', JSON.stringify({ h: pathOf(a), l: a.title || a.textContent.trim() })); e.dataTransfer.effectAllowed = 'copyMove'; box.classList.add('is-target'); });
    a.addEventListener('dragend', () => box.classList.remove('is-target', 'is-over'));
  }
  const here = location.pathname + location.search;
  function render() {
    box.toggleAttribute('data-empty', !favs.length);
    // A favourite saved on the other language opens and reads in this page's language when the menu has that page.
    const lang = location.pathname.split('/')[1], view = (f) => { const h = f.h.replace(/^\/(ko|en)\//, `/${lang}/`), a = tree.find((x) => pathOf(x) === h); return { h: a ? h : f.h, l: a ? (a.title || a.textContent.trim()) : f.l }; };
    list.innerHTML = favs.map(view).map((f, i) => `<li draggable="true" data-i="${i}"><span class="sb-grip" aria-hidden="true">⋮⋮</span><a href="${esc(f.h)}"${f.h === here || f.h === location.pathname ? ' aria-current="page"' : ''} draggable="false" title="${esc(f.l)}">${esc(f.l)}</a><button type="button" class="sb-x" data-i="${i}" aria-label="${ko ? '빼기' : 'Remove'}">×</button></li>`).join('');
    for (const b of sb.querySelectorAll('.sb-star')) { const on = has(b.dataset.h); b.classList.toggle('on', on); b.textContent = on ? '★' : '☆'; b.setAttribute('aria-label', on ? (ko ? '즐겨찾기에서 빼기' : 'Remove from favorites') : (ko ? '즐겨찾기에 추가' : 'Add to favorites')); }
  }
  list.addEventListener('click', (e) => { const x = e.target.closest('.sb-x'); if (x) { favs.splice(+x.dataset.i, 1); save(); } });
  // Reorder inside the list, or drop a menu page at a position.
  let from = null;
  list.addEventListener('dragstart', (e) => { const li = e.target.closest('li'); if (!li) return; from = +li.dataset.i; li.classList.add('is-drag'); e.dataTransfer.setData('text/x-sb-move', String(from)); e.dataTransfer.effectAllowed = 'move'; });
  list.addEventListener('dragend', () => { from = null; list.querySelectorAll('.is-drag,.drop-before,.drop-after').forEach((n) => n.classList.remove('is-drag', 'drop-before', 'drop-after')); });
  const slot = (e) => { const lis = [...list.children]; for (let i = 0; i < lis.length; i++) { const r = lis[i].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) return i; } return lis.length; };
  box.addEventListener('dragover', (e) => {
    const types = [...e.dataTransfer.types]; if (!types.includes('text/x-sb') && !types.includes('text/x-sb-move')) return;
    e.preventDefault(); box.classList.add('is-over');
    list.querySelectorAll('.drop-before,.drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
    const i = slot(e), lis = list.children; if (lis[i]) lis[i].classList.add('drop-before'); else if (lis.length) lis[lis.length - 1].classList.add('drop-after');
  });
  box.addEventListener('dragleave', (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove('is-over'); });
  box.addEventListener('drop', (e) => {
    e.preventDefault(); box.classList.remove('is-over', 'is-target'); const i = slot(e);
    const mv = e.dataTransfer.getData('text/x-sb-move');
    if (mv !== '') { const f = +mv, [it] = favs.splice(f, 1); favs.splice(i > f ? i - 1 : i, 0, it); save(); sbLog('fav_reorder', 'fav', it?.l, it?.h); return; }
    try { const d = JSON.parse(e.dataTransfer.getData('text/x-sb')); if (d && d.h) { add(d.h, d.l, i); sbLog('fav_add_drag', 'fav', d.l, d.h); } } catch {}
  });
  addEventListener('storage', (e) => { if (e.key === KEY) { favs = load(); render(); } });
  render();
})();
// Labels cut with "…" show in full on hover, in a small card right beside the row (owner, 2026-12-08).
(() => {
  const sb = document.querySelector('.sb');
  if (!sb) return;
  const tip = document.createElement('div');
  tip.className = 'sb-tip'; tip.setAttribute('role', 'tooltip'); tip.hidden = true;
  document.body.appendChild(tip);
  let cur = null;
  const hide = () => { tip.hidden = true; if (cur && cur.dataset.sbTitle) { cur.title = cur.dataset.sbTitle; } cur = null; };
  sb.addEventListener('mouseover', (e) => {
    const a = e.target.closest('a');
    if (!a || a === cur || !sb.contains(a)) return;
    hide();
    if (a.scrollWidth <= a.clientWidth + 1) return;
    cur = a;
    if (a.title) { a.dataset.sbTitle = a.title; a.removeAttribute('title'); }
    tip.textContent = a.dataset.sbTitle || a.textContent.trim();
    const r = a.getBoundingClientRect();
    tip.hidden = false;
    tip.style.left = Math.round(r.left) + 'px';
    tip.style.top = Math.round(r.top + r.height / 2) + 'px';
    tip.style.minWidth = Math.round(r.width) + 'px';
  });
  sb.addEventListener('mouseout', (e) => { if (cur && !cur.contains(e.relatedTarget)) hide(); });
  sb.addEventListener('scroll', hide, { passive: true });
  addEventListener('blur', hide);
})();

// Clicks inside the sidebar: open a page, open/close a group, star/unstar, remove a favourite. Runs in the capture
// phase so the state before the click (open group, lit star) is read before the other handlers change it.
(() => {
  const sb = document.querySelector('aside.sb');
  if (!sb) return;
  sb.addEventListener('click', (e) => {
    const t = e.target, group = t.closest('.sb-group'), area = group?.classList.contains('sb-fav') ? 'fav' : (group?.dataset.sbKey || 'top');
    const star = t.closest('.sb-star');
    if (star) { const a = star.parentElement.querySelector('a') || star.closest('summary')?.querySelector('a'); return sbLog(star.classList.contains('on') ? 'star_remove' : 'star_add', area, a?.title || a?.textContent, star.dataset.h); }
    const x = t.closest('.sb-x');
    if (x) { const a = x.closest('li')?.querySelector('a'); return sbLog('fav_remove', 'fav', a?.textContent, a?.getAttribute('href')); }
    const a = t.closest('a');
    if (a) return sbLog(area === 'fav' ? 'open_fav' : (a.closest('.sb-sub ul') ? 'open_sub' : 'open'), area, a.title || a.textContent, a.getAttribute('href'));
    const s = t.closest('summary');
    if (s) { const d = s.parentElement, sub = d.parentElement?.classList.contains('sb-sub'); return sbLog((sub ? 'sub_' : 'group_') + (d.open ? 'close' : 'open'), area, (s.querySelector(':scope > a, :scope > .sb-label, :scope > span') || s).textContent); }
  }, true);
})();
