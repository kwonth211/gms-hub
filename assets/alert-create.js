import { indexEntry, searchEntries } from './search-index.js';
import { gearKeywords, gearTypes } from './item-sub.js';
import { wantFields, readWant, mountHints } from './alert-want-ui.js';
import { parseAlertPrice, escapeAlertHtml as esc } from './my-alerts-model.js';

export function setupAlertCreate({root, token, request, getAlerts, getLimit=()=>10, onCreated}) {
  const ko = document.documentElement.lang.startsWith('ko'), tr = (a,b) => ko ? a : b;
  const dialog = root.querySelector('[data-alert-dialog]'), form = dialog.querySelector('[data-create-form]');
  const input = form.querySelector('[type="search"]'), results = form.querySelector('[data-create-results]');
  const note = form.querySelector('[data-search-note]'), retry = form.querySelector('[data-search-retry]');
  const selectedBox = form.querySelector('[data-create-selected]'), fields = form.querySelector('[data-create-fields]');
  const message = form.querySelector('[data-create-status]'), submit = form.querySelector('[data-create-submit]');
  const loginBox = dialog.querySelector('[data-create-login]'), close = dialog.querySelector('[data-create-close]');
  let entries, loading, selected = null, sending = false, openedToken = '';
  const resume = new URLSearchParams(location.search).has('add');
  let waitingForLogin = resume && new URLSearchParams(location.hash.slice(1)).has('gmslogin');
  const login = new URL(root.dataset.login);
  login.searchParams.set('ret', `${location.pathname}?add=1`);
  dialog.querySelector('[data-create-login-link]').href = login.href;
  function renderSearch() {
    results.innerHTML = '';
    if (selected || !dialog.open || !entries) return;
    const q = input.value.trim();
    if (!q) { note.textContent = tr('한글·영문·초성으로 검색하세요.', 'Search by Korean or English name.'); return; }
    const hits = searchEntries(entries, q).slice(0, 7);
    note.textContent = hits.length ? tr('아이템을 선택하세요. 등록한 아이템은 목록에서 조건을 바꾸세요.', 'Choose an item. Edit existing alerts from your watchlist.') : tr('검색 결과가 없어요. 다른 이름으로 찾아보세요.', 'No matching items. Try another name.');
    results.innerHTML = hits.map((item) => {
      const exists = getAlerts().some(a => a.item === item.id);
      return `<li><button type="button" data-pick-alert="${item.id}" ${exists ? 'disabled' : ''}><img src="https://maplestory.io/api/MCW/1.2/item/${item.id}/icon" width="32" height="32" alt=""><span><b>${esc(item.title)}</b><small>${esc(item.sub)}</small></span>${exists ? `<em>${tr('등록됨','Added')}</em>` : ''}</button></li>`;
    }).join('');
  }
  async function loadItems() {
    if (entries) { renderSearch(); return; }
    retry.hidden = true; note.textContent = tr('아이템을 불러오는 중이에요…', 'Loading items…');
    try {
      loading ||= fetch(root.dataset.items).then(r => { if (!r.ok) throw Error('items'); return r.json(); });
      const rows = await loading;
      if (!Array.isArray(rows)) throw Error('items');
      entries = rows.map(([id, k, en, cat, sub]) => indexEntry({id, title:ko && k ? k : en, sub:ko && k ? en : k || '', names:[k,en,String(id)], keywords:gearKeywords(cat,sub), types:gearTypes(cat,sub)}));
      renderSearch();
    } catch {
      loading = null;
      note.textContent = tr('아이템을 불러오지 못했어요. 다시 눌러 주세요.', 'Could not load items. Please try again.'); retry.hidden = false;
    }
  }
  function pick(id) {
    selected = entries.find(e => e.id === id);
    if (!selected || getAlerts().some(a => a.item === id)) return;
    form.querySelector('.alert-create-search').hidden = true;
    selectedBox.innerHTML = `<div class="alert-item-icon"><img src="https://maplestory.io/api/MCW/1.2/item/${id}/icon" width="36" height="36" alt=""></div><span><b>${esc(selected.title)}</b><small>${esc(selected.sub)}</small></span><button type="button" class="alerts-button" data-change-item>${tr('변경','Change')}</button>`;
    selectedBox.hidden = fields.hidden = false;
    fields.querySelector('[data-create-want]').innerHTML = wantFields(id, null, ko);
    const hints = document.createElement('div'); hints.className = 'want-hints'; fields.querySelector('[data-create-hints]').replaceChildren(hints);
    mountHints(hints, form, { api: document.body.dataset.priceApi, item: id, ko, parse: parseAlertPrice });
    message.textContent = ''; submit.disabled = false; form.elements.price.focus();
  }
  function open() {
    if (sending || dialog.open) return;
    globalThis.gmsJourney?.event('alert_start');
    openedToken = token(); selected = null; form.reset(); results.innerHTML = ''; selectedBox.hidden = fields.hidden = true;
    form.querySelector('.alert-create-search').hidden = false; submit.disabled = true; message.textContent = '';
    form.hidden = !openedToken; loginBox.hidden = Boolean(openedToken); updatePriceLabel();
    const full=getLimit()!==null && getAlerts().length>=getLimit();
    dialog.querySelector('[data-alert-upgrade]').hidden=!full;
    if(full){message.textContent=tr(`알림 ${getLimit()}개를 모두 사용 중이에요. 기존 알림을 해제하거나 Plus 혜택을 확인하세요.`,`All ${getLimit()} alerts are in use. Remove an alert or see Plus benefits.`);globalThis.gmsPlus?.event('limit');}
    dialog.showModal();
    if (openedToken) { input.focus(); loadItems(); }
    else dialog.querySelector('[data-create-login-link]').focus();
  }
  function updatePriceLabel() { form.querySelector('[data-create-price-label]').textContent = form.elements.intent.value === 'buy' ? tr('최소 가격', 'Minimum price') : tr('최대 가격', 'Maximum price'); }
  root.addEventListener('click', e => { if (e.target.closest('[data-alert-create]')) open(); });
  close.addEventListener('click', () => { if (!sending) dialog.close(); });
  dialog.addEventListener('cancel', e => { if (sending) e.preventDefault(); });
  dialog.addEventListener('click', e => {
    if (e.target !== dialog || sending) return;
    const b=dialog.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) dialog.close();
  });
  input.addEventListener('input', renderSearch);
  input.addEventListener('keydown', e => {
    const first=results.querySelector('button:not(:disabled)');
    if (first && ['ArrowDown','Enter'].includes(e.key)) { e.preventDefault(); if (e.key==='Enter') pick(Number(first.dataset.pickAlert)); else first.focus(); }
  });
  results.addEventListener('click', e => { const b=e.target.closest('[data-pick-alert]'); if (b && !b.disabled) pick(Number(b.dataset.pickAlert)); });
  results.addEventListener('keydown', e => {
    if (!['ArrowDown','ArrowUp'].includes(e.key)) return;
    const buttons=[...results.querySelectorAll('button:not(:disabled)')], i=buttons.indexOf(document.activeElement);
    e.preventDefault(); buttons[(i+(e.key==='ArrowDown'?1:buttons.length-1))%buttons.length]?.focus();
  });
  selectedBox.addEventListener('click', e => { if (e.target.closest('[data-change-item]') && !sending) { selected=null; selectedBox.hidden=fields.hidden=true; form.querySelector('.alert-create-search').hidden=false; submit.disabled=true; renderSearch(); input.focus(); } });
  retry.addEventListener('click', loadItems);
  form.addEventListener('change', updatePriceLabel);
  form.addEventListener('input', () => { if (!sending) message.textContent=''; });
  form.addEventListener('submit', async e => {
    e.preventDefault(); if (sending) return;
    const price=parseAlertPrice(form.elements.price.value);
    if (!selected) { message.textContent=tr('아이템을 먼저 선택하세요.', 'Choose an item first.'); input.focus(); return; }
    if (price == null) { message.textContent=tr('1~100억 메소를 적으세요. 예: 300만, 3m', 'Enter 1–10,000,000,000 mesos, e.g. 3m.'); form.elements.price.focus(); return; }
    const want=readWant(form);
    if (want === undefined) { message.textContent=tr('옵션 숫자를 적으세요. 예: 공격력 5', 'Enter a number for the option, e.g. ATT 5.'); form.elements.wmin.focus(); return; }
    sending=true; close.disabled=true;
    form.querySelectorAll('input, button, select').forEach(el => el.disabled=true);
    message.textContent=tr('알림을 등록하는 중이에요…', 'Creating your alert…');
    try {
      const data=await request('POST',{item:selected.id, price, intent:form.elements.intent.value, want, lang:ko?'ko':'en', createOnly:true, journey:globalThis.gmsJourney?.id()});
      if (!data.ok || !Array.isArray(data.alerts)) throw Error('network');
      dialog.close(); onCreated(data, selected.id);
    } catch (error) {
      if(error.message==='full'){dialog.querySelector('[data-alert-upgrade]').hidden=false;globalThis.gmsPlus?.event('limit');}
      message.textContent=error.message==='full' ? tr('무료 알림 10개를 모두 사용 중이에요. 기존 알림을 해제하거나 Plus를 이용하세요.', 'All 10 free alerts are in use. Remove an alert or get Plus.') : error.message==='exists' ? tr('이미 등록한 아이템이에요. 목록에서 조건을 바꾸세요.', 'This item is already watched. Edit it in your watchlist.') : ['login','changed'].includes(error.message) ? tr('다시 로그인한 뒤 등록하세요.', 'Please log in again before creating an alert.') : tr('등록하지 못했어요. 입력한 내용은 그대로예요. 다시 눌러 주세요.', 'Could not create the alert. Your input is kept; try again.');
    } finally { sending=false; close.disabled=false; form.querySelectorAll('input, button, select').forEach(el => el.disabled=false); if(form.elements.wstat) form.elements.wmin.disabled=!form.elements.wstat.value; submit.disabled=!selected; }
  });
  const accountChanged=()=>{
    if (waitingForLogin) { waitingForLogin=false; open(); return; }
    if (dialog.open && token()!==openedToken) dialog.close();
  };
  window.addEventListener('gms-account-change', accountChanged);
  window.addEventListener('storage', accountChanged);
  if (resume) {
    const url=new URL(location.href); url.searchParams.delete('add'); history.replaceState(null,'',url);
    if (!waitingForLogin) open();
  }
}
