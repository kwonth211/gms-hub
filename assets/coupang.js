// Only loaded on Korean pages with Coupang slots. All frames come from build.mjs.
(() => {
  const root = document.documentElement;
  const enabled = () => root.lang === 'ko' && !root.hasAttribute('data-noads');
  const template = document.getElementById('cp-action');
  if (!enabled() || !template) return;

  // Both tools replace the results on each search. Watch only the replacement, not changes inside a row.
  const feed = document.getElementById('cp-feed');
  const list = feed && document.querySelector('#mb-results, #tr-result');
  if (list) {
    const insert = () => {
      if (!enabled() || list.querySelector('[data-cp-place]')) return;
      const table = list.querySelector('tbody');
      const rows = table ? table.rows : list.querySelectorAll('.tr-row');
      if (rows.length < 8) return;
      const banner = feed.content.cloneNode(true);
      if (table) {
        const row = table.insertRow(5);
        row.className = 'mb-ad-gap';
        row.setAttribute('data-ad-placement', '');
        const cell = row.insertCell();
        cell.colSpan = table.rows[0].cells.length;
        cell.append(banner);
      } else rows[4].after(banner);
    };
    new MutationObserver(insert).observe(list, { childList: true });
    insert();
  }

  // A query in a shared URL, a background refresh and a scan's periodic uploads aren't user actions.
  const market = document.getElementById('mk-q');
  let typed = '';
  market?.addEventListener('input', () => { typed = market.value.trim(); });
  const key = 'cp-action-at';
  const interval = 10 * 60 * 1000;
  let current;
  function show(name, result) {
    if (!enabled() || current || document.hidden || document.querySelector('dialog[open], .sp.is-open')) return;
    if (window.visualViewport && visualViewport.height < root.clientHeight - 10) return;
    const last = localStorage.getItem(key);
    if (last === null) { localStorage.setItem(key, '0'); return; }
    const now = Date.now();
    if (now - Number(last) < interval || Math.random() >= 1 / 3) return;

    // Measure the shell before loading the frame. Skip an occupied corner, including an open answer
    // or the requested results. Discard the card as soon as scrolling or a reflow puts them in its way.
    const card = template.content.firstElementChild.cloneNode(true);
    const frame = card.querySelector('iframe');
    const src = frame.getAttribute('src');
    frame.removeAttribute('src');
    card.dataset.cpPlace = 'action-' + name;
    card.style.visibility = 'hidden';
    const rail = document.querySelector('.ad-rail-right')?.getBoundingClientRect();
    if (rail?.width) card.style.right = (root.clientWidth - rail.left + 12) + 'px';
    document.body.append(card);
    const protectedAreas = [...document.querySelectorAll([
      '#mb-results, #mb-summary, #mk-detail, #mb-count, #mb-alert, .mb-search, .mb-tabs, .mb-categories, .mb-item-controls, #mb-list-controls',
      '#tr-result, .tr-result-head, #tr-form :is(input, button, select, a), .dl-btn',
      '.hub-links, #search-results, .ask-lab-out, .exp-board, .exp-control, .dm-out, .dm-me, #scan-results, #scan-totals, #scan-myshop',
      '.ad-rail, .cp-slot, .acct-nudge, .lang-hint'
    ].join(', ')), result, document.activeElement].filter(el => el && el !== document.body);
    const crowded = () => {
      const r = card.getBoundingClientRect();
      return !r.width || r.top < 120 || frame.clientWidth < 320 || protectedAreas.some(el => {
        const b = el.getBoundingClientRect();
        return b.width && b.height && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top;
      });
    };
    if (crowded()) { card.remove(); return; }
    try { localStorage.setItem(key, String(now)); } catch { card.remove(); return; }
    const events = new AbortController();
    const close = () => {
      events.abort();
      clearTimeout(timeout);
      card.remove();
      current = null;
    };
    const timeout = setTimeout(close, 15000);
    card.querySelector('button').addEventListener('click', close);
    addEventListener('keydown', e => { if (e.key === 'Escape') close(); }, { signal: events.signal });
    for (const type of ['scroll', 'resize', 'pagehide', 'input']) {
      addEventListener(type, close, { capture: true, passive: true, signal: events.signal });
    }
    current = card;
    card.style.visibility = '';
    frame.src = src;
    // Watch layout changes only for the lifetime of the card.
    const guard = new ResizeObserver(() => { if (!enabled() || crowded()) close(); });
    for (const area of [card, document.body, ...protectedAreas]) guard.observe(area);
    events.signal.addEventListener('abort', () => guard.disconnect());
  }

  // Observe completion signals, never the buttons' default actions. No storage means no card.
  window.gmsAfterAction = (name, data) => {
    let result;
    switch (name) {
      case 'market_search':
        if (!typed || typed !== market.value.trim() || !data.results || !list?.querySelector('tbody')) return;
        typed = '';
        break;
      case 'search':
        if (!data.results || document.getElementById('search-results')?.hidden !== false) return;
        break;
      case 'training_search': if (!data.results) return; break;
      case 'price_alert_result':
        if (!['ok', 'nodm'].includes(data.result)) return;
        result = document.getElementById('mb-alert');
        break;
      case 'ask_answer': if (data.out.hidden) return; result = data.out; break;
      case 'damage_read': if (data.result !== 'ok') return; break;
      case 'exp_stop': if (!data.read || data.samples < 2) return; break;
      case 'scan_stop': if (!data.uploaded) return; break;
      case 'excel_download': break;
      default: return;
    }
    requestAnimationFrame(() => {
      // Serialize the read and write across tabs where Web Locks are available.
      const attempt = () => { try { show(name, result); } catch {} };
      if (navigator.locks) navigator.locks.request(key, attempt).catch(() => {});
      else attempt();
    });
  };
})();
