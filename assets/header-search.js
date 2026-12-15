// Search from any page: the header button (or "/") opens a search sheet over items, monsters and the site's own pages.
// Items open their market panel, monsters their page. Uses the same matcher as the home search (initials, abbreviations
// like 장공, Korean or English names); the item and monster lists load the first time the sheet opens.
import { indexEntry, searchEntries } from './search-index.js';
import { gearKeywords, gearTypes } from './item-sub.js';
// Build-time market median from the item index (7th column), so an item shows its price as soon as it is listed.
const mesos = (n) => (document.documentElement.lang === 'ko'
  ? (n >= 1e8 ? `${+(n / 1e8).toFixed(2)}억` : n >= 1e4 ? `${+(n / 1e4).toFixed(n >= 1e6 ? 0 : 1)}만` : n.toLocaleString('ko'))
  : (n >= 1e9 ? `${+(n / 1e9).toFixed(2)}b` : n >= 1e6 ? `${+(n / 1e6).toFixed(2)}m` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(n)));

const btn = document.querySelector('[data-hs]');
if (btn) {
  const ko = document.documentElement.lang === 'ko';
  const tr = (k, e) => (ko ? k : (globalThis.tx || ((s) => s))(e));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const sheet = document.createElement('dialog');
  sheet.className = 'hs-sheet';
  sheet.setAttribute('aria-label', tr('사이트 검색', 'Search the site'));
  sheet.innerHTML = `<form class="hs-form" role="search"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M13 13l4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><input type="search" class="hs-input" autocomplete="off" maxlength="80" placeholder="${esc(tr('아이템, 몬스터, 페이지 (예: 장공, 머쉬맘, 사냥터)', 'Items, monsters, pages (e.g. gloves attack, Mushmom)'))}" aria-label="${esc(tr('검색어', 'Search'))}"><label class="ask-switch" title="${esc(tr('머쉬AI 켜기·끄기: 시세·아이템·몬스터·퀘스트·사냥터·스킬트리', 'Turn Mushie AI on or off: prices, items, monsters, quests, training, skills'))}"><input type="checkbox" role="switch" data-hs-ai><span class="ask-switch-track" aria-hidden="true"><i></i></span><span class="ask-switch-label">${esc(tr('머쉬AI', 'Mushie AI'))}</span><span class="ask-tip ask-tip-down" data-ask-tip aria-hidden="true"><b>NEW</b> ${esc(tr('머쉬AI에게 물어보기', 'Ask Mushie AI'))}</span></label><button type="submit" class="ask-send" hidden>${esc(tr('물어보기', 'Ask'))}</button><button type="button" class="hs-close" aria-label="${esc(tr('닫기', 'Close'))}">Esc</button></form><ul class="hs-results" role="listbox"></ul><div class="hs-ai" hidden><div class="ask-lab-out" data-hs-ai-out aria-live="polite" hidden></div><p class="ask-lab-left" data-hs-ai-left hidden></p></div><p class="hs-hint muted small">${tr('↑↓로 고르고 Enter로 열어요.', 'Use ↑↓ and Enter.')}</p>`;
  document.body.append(sheet);
  const input = sheet.querySelector('.hs-input');
  const list = sheet.querySelector('.hs-results');
  const send = sheet.querySelector('.ask-send');
  sheet.querySelector('.hs-close').addEventListener('click', () => sheet.close());
  // AI 시세 질문 (owner 2026-12-15 "글로벌 검색도 AI 되도록"): the switch turns the same box into a price question answered
  // by worker /ask-price (ask-box.js, loaded on first use); it shares its on/off with the home hero switch.
  const aiSwitch = sheet.querySelector('[data-hs-ai]'), aiBox = sheet.querySelector('.hs-ai'), aiOut = sheet.querySelector('[data-hs-ai-out]'), aiLeft = sheet.querySelector('[data-hs-ai-left]');
  const hint = sheet.querySelector('.hs-hint');
  let askMod = null;
  const ask = async () => (askMod ||= await import('./ask-box.js'));
  const PH = [tr('아이템, 몬스터, 페이지 (예: 장공, 머쉬맘, 사냥터)', 'Items, monsters, pages (e.g. gloves attack, Mushmom)'), tr('머쉬AI에게 물어보세요 (예: 노목 공5 얼마? 머쉬맘 어디 나와?)', 'Ask Mushie AI (e.g. Work Gloves 5 attack price? Where is Mushmom?)')];
  async function setAi(on, user) {
    aiSwitch.checked = on;
    sheet.classList.toggle('hs-ai-on', on);
    list.hidden = on; hint.hidden = on; aiBox.hidden = !on;
    input.placeholder = PH[on ? 1 : 0];
    send.hidden = !on;
    input.enterKeyHint = on ? 'send' : 'search';
    const m = await ask();
    if (user) { m.setAiOn(on); window.track?.('ask_switch', { ui_value: on ? 'ai' : 'search', place: 'header' }); }
    if (on) { m.tipSeen(); m.showAllowance(aiLeft); m.restoreChat(aiOut, input); }
    else render();
    input.focus();
  }
  aiSwitch.addEventListener('change', () => setAi(aiSwitch.checked, true));
  let entries = null, loading = null, hits = [], cursor = 0;

  const pageEntries = JSON.parse(btn.dataset.pages || '[]').map(([title, href]) => indexEntry({ type: 'page', id: href, title, href, names: [title] }));
  const load = () => (loading ||= Promise.all([
    // One download of the item index per page, shared with the home search and the trends panel.
    (window.__gmsItems ||= fetch(btn.dataset.items).then((r) => r.json())).catch(() => []),
    fetch(btn.dataset.mobs).then((r) => r.json()).catch(() => []),
  ]).then(([items, mobs]) => {
    entries = [
      ...pageEntries,
      ...mobs.map(([id, mko, men, lv, , , , , , , , , aliases]) => indexEntry({ type: 'mob', id: `m${id}`, title: ko && mko ? mko : men, sub: `Lv. ${lv}`, href: `${btn.dataset.monsters}${id}/`, icon: `/assets/monsters/${id}.gif`, names: [mko, men, ...String(aliases || '').split(' ')] })),
      ...items.map(([id, iko, ien, cat, isub, , price]) => indexEntry({ type: 'item', id, price: price || 0, title: ko && iko ? iko : ien, sub: ko && iko ? ien : '', href: `${btn.dataset.market}?item=${id}`, icon: `https://maplestory.io/api/MCW/1.2/item/${id}/icon`, names: [iko, ien, String(id)], keywords: gearKeywords(cat, isub), types: gearTypes(cat, isub) })),
    ];
    render();
  }));

  const TYPE = { item: () => tr('시세', 'Price'), mob: () => tr('몬스터', 'Monster'), page: () => tr('페이지', 'Page') };
  function render() {
    const q = input.value.trim();
    if (!q) { list.innerHTML = ''; hits = []; return; }
    if (!entries) { list.innerHTML = `<li class="hs-empty skel-wrap" aria-busy="true" aria-label="${tr('불러오는 중…', 'Loading…')}"><span class="skel" style="width:72%;height:12px" aria-hidden="true"></span><span class="skel" style="width:48%;height:12px" aria-hidden="true"></span><span class="skel" style="width:60%;height:12px" aria-hidden="true"></span></li>`; return; }
    // Pages first when they match, then a mix of items and monsters in match order.
    let found = searchEntries(entries, q);
    // "53레드바이퍼" / "slain 48": a number beside a gear name opens the market at that option value (opt=, market.js).
    const vm = !found.length && (/^(\d{1,3})\s*([^\d%].*)$/.exec(q) || /^(.*[^\d\s%+])\s*(\d{1,3})$/.exec(q));
    if (vm) {
      const [n, name] = /^\d/.test(vm[1]) ? [vm[1], vm[2]] : [vm[2], vm[1]];
      found = searchEntries(entries, name.trim()).map((e) => (e.type === 'item' && /[?&]item=/.test(e.href) ? { ...e, href: `${e.href}&opt=${n}`, sub: tr(`옵션 ${n} 매물`, `Listings at ${n}`) } : e));
    }
    hits = [...found.filter((e) => e.type === 'page').slice(0, 3), ...found.filter((e) => e.type !== 'page').slice(0, 9)];
    cursor = 0;
    list.innerHTML = hits.length
      ? hits.map((e, i) => `<li role="option" aria-selected="${i === cursor}"><a href="${esc(e.href)}" data-hs-type="${e.type}">${e.icon ? `<img src="${esc(e.icon)}" width="28" height="28" alt="" loading="lazy">` : '<span class="hs-ico" aria-hidden="true">›</span>'}<span class="hs-name">${esc(e.title)}${e.sub ? `<small>${esc(e.sub)}</small>` : ''}</span><span class="hs-type">${e.type === 'item' && e.price ? `<b class="hs-price">${esc(mesos(e.price))}</b>` : TYPE[e.type]()}</span></a></li>`).join('')
      : `<li class="hs-empty">${tr('찾는 결과가 없어요. 한글·영문·초성(ㅈㄱ)·줄임말(장공)로도 찾아져요.', 'No match. Korean, English, initials and short names work too.')}${document.body.dataset.discordUrl ? ` <a href="${esc(document.body.dataset.discordUrl)}" target="_blank" rel="noopener" data-discord="search-empty">${tr('디스코드에서 물어보기', 'Ask on Discord')}</a>` : ''}</li>`;
  }
  const move = (d) => {
    if (!hits.length) return;
    cursor = (cursor + d + hits.length) % hits.length;
    list.querySelectorAll('[role="option"]').forEach((li, i) => li.setAttribute('aria-selected', i === cursor));
    list.children[cursor]?.scrollIntoView({ block: 'nearest' });
  };
  function open() {
    if (!sheet.open) sheet.showModal();
    try { if (localStorage.getItem('gms-ask-tab') === 'ai' && !aiSwitch.checked) setAi(true); } catch {}
    input.focus();
    input.select();
    load();
    window.track?.('header_search_open', { page: document.body.dataset.page || '' });
  }
  // The 머쉬AI chip inside the header search bar (wide screens) opens the sheet with the AI switch on.
  btn.addEventListener('click', (e) => { open(); if (e.target.closest('[data-hs-ai-chip]') && !aiSwitch.checked) setAi(true, true); });
  // Header 머쉬AI button (owner 2026-12-15 "헤더에도 AI 표시"): opens the same sheet with the AI switch on.
  document.querySelector('[data-hs-ai-open]')?.addEventListener('click', () => { open(); if (!aiSwitch.checked) setAi(true, true); });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !sheet.open && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') && !document.activeElement?.isContentEditable) {
      e.preventDefault();
      open();
    }
  });
  input.addEventListener('input', () => { if (!aiSwitch.checked) render(); });
  input.addEventListener('keydown', (e) => {
    if (aiSwitch.checked || e.isComposing) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
  });
  // Phone keyboards can submit without firing a physical Enter key event.
  input.form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (aiSwitch.checked) {
      (await ask()).runAsk(input.value, aiOut, aiLeft, 'header', input);
    } else if (hits[cursor]) {
      window.track?.('header_search_go', { type: hits[cursor].type });
      location.href = hits[cursor].href;
    }
  });
  list.addEventListener('click', (e) => { const a = e.target.closest('a'); if (a) window.track?.('header_search_go', { type: a.dataset.hsType }); });
  // A click on the backdrop (outside the sheet's box) closes it.
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
}
