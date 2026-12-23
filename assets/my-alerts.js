import { saleAlert } from './sale-alert.js';
import { setupAlertCreate } from './alert-create.js';
import { wantFields, readWant, mountHints } from './alert-want-ui.js';
import { wantText } from './alert-want.js';
import { parseAlertPrice, escapeAlertHtml as esc, alertIcon as icon } from './my-alerts-model.js';

const root = document.querySelector('[data-my-alerts]');
if (root) {
  const ko = document.documentElement.lang.startsWith('ko'), tr = (a, b) => ko ? a : b;
  const api = document.body.dataset.priceApi;
  const market = root.dataset.market, login = root.dataset.login;
  saleAlert(root.querySelector('[data-sale-alerts]'), api, { form: true });
  const body = root.querySelector('[data-alert-list]'), status = root.querySelector('[data-alert-status]');
  const count = root.querySelector('[data-alert-count]'), refresh = root.querySelector('[data-alert-refresh]');
  const token = () => { try { return JSON.parse(localStorage.getItem('gms-account') || 'null')?.token || ''; } catch { return ''; } };
  let alerts = [], limit = 10, generation = 0, busy = false, loadedToken = '';
  const money = (n) => Number(n).toLocaleString(ko ? 'ko-KR' : 'en-US');
  const itemLink = (id) => `${market}?item=${encodeURIComponent(id)}`;
  const date = (v) => { const d = new Date(`${v.replace(' ', 'T')}Z`); return Number.isNaN(d.valueOf()) ? '' : d.toLocaleString(ko ? 'ko-KR' : 'en-US'); };
  function plusLink(active=false) {
    root.querySelector('[data-alert-plus-kicker]').textContent=active?tr('내 Plus 대시보드','Your Plus dashboard'):tr('알림 기다리는 동안, 좋은 가격 먼저','Find a good price while you wait');
    root.querySelector('[data-alert-plus-title]').textContent=active?tr('지금 올라온 급매를 확인하세요','See the latest deals'):tr('시세보다 20% 저렴한 매물도 찾아보세요','Find listings priced at least 20% lower');
    root.querySelector('[data-alert-plus-description]').textContent=active?tr('관심 아이템으로 걸러 보고, 할인율과 상점 위치까지 바로 확인하세요.','Filter to your watched items and see discounts and shop locations.'):tr('아이템을 고르지 않아도, 저렴한 매물과 상점 위치를 Plus가 모아 줘요.','Plus brings lower-priced listings and shop locations together, even beyond your watchlist.');
    root.querySelector('[data-alert-plus-open]').textContent=active?tr('내 급매 대시보드 열기','Open my deal dashboard'):tr('급매 미리보기','Preview deals');
    root.querySelector('[data-alert-plus-price]').hidden=active;
  }
  async function loadPlusLink(current,run) {
    try {
      const response=await fetch(api+'/billing/status',{headers:{Authorization:`Bearer ${current}`}});
      if(!response.ok)return;
      const data=await response.json();
      if(current===token()&&run===generation)plusLink(data.access?.active===true);
    }catch{} // The watchlist remains usable when membership status is unavailable.
  }
  function signedOut(expired = false) {
    plusLink();
    generation++; alerts = []; limit = 10; count.textContent = ''; refresh.hidden = true; busy = false; updateAllowance(false);
    status.textContent = '';
    body.innerHTML = `<div class="alerts-empty"><div class="alerts-empty-icon">${icon('bell')}</div><h2>${tr('디스코드로 내 알림을 불러오세요', 'Log in with Discord to see your alerts')}</h2><p>${expired ? tr('로그인이 만료됐어요. 다시 로그인해 주세요.', 'Your session expired. Please log in again.') : tr('사이트와 디스코드에서 켠 알림을 함께 관리해요.', 'Manage alerts set on the site and in Discord together.')}</p><a class="alerts-button alerts-primary" href="${esc(login)}">${tr('디스코드로 로그인', 'Log in with Discord')}</a><p class="muted">${tr('로그인하면 GMS Hub 디스코드 서버에도 함께 들어가요.', 'Logging in also adds you to the GMS Hub Discord server.')}</p></div>`;
  }
  function updateAllowance(known = true) {
    root.querySelector('[data-alert-used]').textContent = known ? alerts.length : '—';
    const unlimited = limit === null;
    root.querySelector('[data-alert-limit]').textContent = unlimited ? tr('무제한','Unlimited') : limit;
    root.querySelector('[data-alert-limit-unit]').hidden = unlimited;
    root.querySelector('[data-alert-plan]').textContent = unlimited?'PLUS':'FREE';
    root.querySelector('[data-alert-tier]').textContent = unlimited?'Plus':tr('무료','Free');
    root.querySelector('[data-alert-allowance]').textContent = unlimited?tr('Plus · 아이템을 개수 제한 없이 등록하세요.','Plus · watch as many items as you like.'):tr('무료 10개 · Plus는 무제한으로 등록해요.','10 free alerts · unlimited with Plus.');
    root.querySelector('[data-create-allowance]').textContent = unlimited ? tr('Plus · 아이템 무제한','Plus · unlimited items') : tr(`무료 · 아이템 ${limit}개까지`,`Free · up to ${limit} items`);
    root.querySelector('.alerts-slots').hidden = unlimited;
    root.querySelector('.alerts-slots').innerHTML = unlimited ? '' : '<i></i>'.repeat(limit);
    root.querySelectorAll('.alerts-slots i').forEach((slot, i) => slot.classList.toggle('filled', known && i < Math.min(alerts.length,limit)));
  }
  function render() {
    count.textContent = tr(`${alerts.length}개 아이템을 지켜보고 있어요.`, `Watching ${alerts.length} ${alerts.length === 1 ? 'item' : 'items'}.`);
    updateAllowance();
    if (!alerts.length) {
      body.innerHTML = `<div class="alerts-empty"><div class="alerts-empty-icon">${icon('bell')}</div><h2>${tr('첫 알림을 등록해 보세요', 'Start your watchlist')}</h2><p>${tr('찾고 있는 아이템과 원하는 가격을 정하세요.<br>새 매물이 들어오면 디스코드로 알려 드려요.', 'Choose an item and your target price.<br>We’ll send a Discord DM when a matching listing arrives.')}</p><button type="button" class="alerts-button alerts-primary" data-alert-create>${icon('plus')}${tr('새 알림 추가', 'Add an alert')}</button></div>`;
      return;
    }
    body.innerHTML = alerts.map((a) => `<article class="alert-card ${a.paused?'alert-paused':''}" data-alert-item="${a.item}" aria-labelledby="alert-title-${a.item}">
      <div class="alert-card-head"><div class="alert-item"><div class="alert-item-icon"><img src="https://maplestory.io/api/MCW/1.2/item/${a.item}/icon" width="36" height="36" alt="" loading="lazy"></div><div><h3 id="alert-title-${a.item}"><a href="${esc(itemLink(a.item))}">${esc(a.name)}</a></h3><span class="alert-type ${a.intent === 'buy' ? 'buy' : a.intent === 'sell' ? 'sell' : 'any'}">${a.intent === 'buy' ? tr('삽니다 알림', 'Buy offers') : a.intent === 'sell' ? tr('팝니다 알림', 'Sale listings') : tr('전체 확성기', 'All megaphones')}</span></div></div><span class="alert-delivery-state ${a.dm_ready === false ? 'needs-setup' : ''}">${icon(a.dm_ready === false ? 'info' : 'check')}${a.paused ? tr('이용권 만료 · 일시정지','Paused · plan ended') : a.dm_ready === false ? tr('연결 필요', 'Setup needed') : tr('DM 연결됨', 'DM connected')}</span></div>
      <div class="alert-price-block"><span class="alert-price-label">${a.price === null ? tr('알림 조건', 'Alert condition') : a.intent === 'buy' ? tr('이 가격 이상으로 삽니다', 'Buy offers at or above') : tr('이 가격 이하로 팝니다', 'Sale listings at or below')}</span><p class="alert-condition">${a.price === null ? `<strong class="alert-any-price">${tr('가격 상관없이', 'Any price')}</strong><span>${tr('확성기에 나오면', 'when mentioned')}</span>` : `<strong>${money(a.price)}</strong><span>${tr('메소', 'mesos')}</span>`}</p>${a.want ? `<p class="alert-want">${esc(wantText(a.want, ko))}</p>` : ''}</div>
      <p class="alert-last-sent">${icon('clock')}${a.paused ? tr('설정은 보관돼요. Plus를 다시 이용하면 알림이 켜져요.','Settings are saved. This alert resumes with Plus.') : a.dm_ready === false ? tr('아래 수신 안내에서 디스코드를 연결하세요.', 'Connect Discord using the delivery guide below.') : a.sent_at ? tr(`최근 발송 · ${date(a.sent_at)}`, `Last sent · ${date(a.sent_at)}`) : tr('조건에 맞는 새 매물을 기다리고 있어요.', 'Waiting for a matching new listing.')}</p>
      <div class="alert-card-actions"><button class="alerts-button alert-edit-toggle" type="button" data-toggle-edit="${a.item}" aria-expanded="false" aria-controls="alert-edit-${a.item}">${icon('edit')}${tr('조건 바꾸기', 'Edit')}</button><a class="alert-market-link" href="${esc(itemLink(a.item))}">${tr('시세 보기', 'View prices')}</a><button class="alert-remove-button" type="button" data-remove="${a.item}">${tr('알림 해제', 'Turn off')}</button></div>
      <form class="alert-edit" id="alert-edit-${a.item}" data-alert-edit="${a.item}" hidden><label for="alert-price-${a.item}">${a.intent === 'buy' ? tr('최소 가격 · 메소', 'Minimum price · mesos') : tr('최대 가격 · 메소', 'Maximum price · mesos')}</label>
      <div class="alert-edit-controls"><input id="alert-price-${a.item}" name="price" type="text" value="${a.price === null ? '' : esc(money(a.price))}" placeholder="${tr('예: 300만 또는 3m', 'e.g. 3m or 3,000,000')}" aria-describedby="alert-hint-${a.item}"><button class="alerts-button alerts-primary" type="submit">${tr('저장', 'Save')}</button></div>
      ${wantFields(a.item, a.want, ko)}<div class="want-hints" data-edit-hints></div><small id="alert-hint-${a.item}">${tr('비워 두면 가격 상관없이 확성기 알림을 받아요.', 'Leave blank for megaphone alerts at any price.')}</small></form>
      <p class="alert-row-status" role="status" aria-live="polite"></p>
      <div class="alert-remove-confirm" hidden><p>${tr('이 아이템 알림을 해제할까요?', 'Turn off this item’s alert?')}</p><div class="alert-edit-controls"><button class="alerts-button alerts-danger" type="button" data-confirm-remove="${a.item}">${tr('해제', 'Turn off')}</button><button class="alerts-button" type="button" data-keep>${tr('유지', 'Keep alert')}</button></div></div></article>`).join('');
  }
  async function request(method, data, item) {
    const current = token();
    const response = await fetch(`${api}/account/alerts?${new URLSearchParams({ lang: ko ? 'ko' : 'en', ...(item ? { item } : {}) })}`, {
      method, headers: { Authorization: `Bearer ${current}`, ...(data ? { 'Content-Type': 'application/json' } : {}) }, body: data ? JSON.stringify(data) : undefined,
    });
    if (current !== token()) throw Error('changed');
    if (response.status === 401) { signedOut(true); throw Error('login'); }
    if (!response.ok) { const error = await response.json().catch(() => ({})); throw Error(response.status === 409 ? error.error : response.status === 404 ? 'missing' : 'network'); }
    return response.json();
  }
  async function load() {
    if (busy) return;
    loadedToken = token();
    if (!loadedToken) { signedOut(); return; }
    const run = ++generation;
    plusLink();void loadPlusLink(loadedToken,run);
    refresh.hidden = false; refresh.disabled = true;
    status.textContent = tr('알림을 불러오는 중이에요…', 'Loading your alerts…');
    try {
      const data = await request('GET');
      if (run !== generation) return;
      if (!Array.isArray(data.alerts)) throw Error('network');
      alerts = data.alerts; limit = data.limit === null ? null : data.limit || 10; render(); status.textContent = '';
    } catch (e) {
      if (run !== generation || ['login', 'changed'].includes(e.message)) return;
      status.textContent = tr('알림을 불러오지 못했어요. 새로고침을 눌러 주세요.', 'Could not load your alerts. Press Refresh to try again.');
    } finally { if (run === generation) refresh.disabled = false; }
  }
  function lock(on) { busy = on; refresh.disabled = on; body.querySelectorAll('button, input, select').forEach((el) => el.disabled = on); if (!on) body.querySelectorAll('[name=wstat]').forEach((el) => { el.form.elements.wmin.disabled = !el.value; }); }
  async function mutate(method, item, price, want) {
    if (busy) return;
    const card = body.querySelector(`[data-alert-item="${item}"]`), message = card.querySelector('.alert-row-status');
    const drafts = [...body.querySelectorAll('[data-alert-edit]')].filter((f) => Number(f.dataset.alertEdit) !== item).map((f) => [f.dataset.alertEdit, f.elements.price.value, !f.hidden]);
    let completed = false;
    message.textContent = tr('저장 중…', 'Saving…'); lock(true);
    try {
      const data = await request(method, method === 'PATCH' ? { item, price, want } : null, method === 'DELETE' ? item : null);
      if (!data.ok) throw Error('missing');
      limit=data.limit === null ? null : data.limit || limit;
      alerts = data.alerts;
      render(); status.textContent = method === 'DELETE' ? tr('알림을 해제했어요.', 'Alert turned off.') : tr('알림 조건을 저장했어요.', 'Alert saved.');
      for (const [id, value, open] of drafts) { const input = body.querySelector(`#alert-price-${id}`); if (input) { input.value = value; input.form.hidden = !open; body.querySelector(`[data-toggle-edit="${id}"]`).setAttribute('aria-expanded', String(open)); } }
      completed = true;
      globalThis.track?.(method === 'DELETE' ? 'my_alert_remove' : 'my_alert_edit', { item_id: item });
    } catch (e) {
      if (!['login', 'changed'].includes(e.message)) message.textContent = e.message === 'missing' ? tr('이 알림은 다른 곳에서 해제됐어요. 새로고침해 주세요.', 'This alert was removed elsewhere. Refresh the list.') : tr('저장하지 못했어요. 입력한 값은 그대로예요. 다시 눌러 주세요.', 'Could not save. Your input is kept; please try again.');
    } finally { lock(false); if (completed) refresh.focus(); }
  }
  body.addEventListener('submit', (e) => {
    const form = e.target.closest('[data-alert-edit]'); if (!form) return; e.preventDefault();
    const price = parseAlertPrice(form.elements.price.value);
    if (price === undefined) { form.closest('[data-alert-item]').querySelector('.alert-row-status').textContent = tr('1~100억 메소를 적으세요. 예: 300만, 3m', 'Enter 1–10,000,000,000 mesos, e.g. 3m.'); form.elements.price.focus(); return; }
    const want = readWant(form);
    if (want === undefined) { form.closest('[data-alert-item]').querySelector('.alert-row-status').textContent = tr('옵션 숫자를 적으세요. 예: 공격력 5', 'Enter a number for the option, e.g. ATT 5.'); form.elements.wmin.focus(); return; }
    mutate('PATCH', Number(form.dataset.alertEdit), price, want);
  });
  body.addEventListener('click', (e) => {
    const edit = e.target.closest('[data-toggle-edit]'), remove = e.target.closest('[data-remove]'), keep = e.target.closest('[data-keep]'), confirm = e.target.closest('[data-confirm-remove]');
    const card = e.target.closest('[data-alert-item]'); if (!card || busy) return;
    if (edit) { const form = card.querySelector('[data-alert-edit]'); form.hidden = !form.hidden; edit.setAttribute('aria-expanded', String(!form.hidden)); if (!form.hidden) { form.elements.price.focus(); const box = form.querySelector('[data-edit-hints]'); if (!box.dataset.on) { box.dataset.on = 1; mountHints(box, form, { api, item: Number(card.dataset.alertItem), ko, parse: parseAlertPrice }); } } }
    if (remove || keep) { card.querySelector('.alert-remove-confirm').hidden = Boolean(keep); (keep ? card.querySelector('[data-remove]') : card.querySelector('[data-keep]')).focus(); }
    if (confirm) mutate('DELETE', Number(confirm.dataset.confirmRemove));
  });
  refresh.addEventListener('click', load);
  const accountChanged = () => { if (token() !== loadedToken) { generation++; busy = false; body.innerHTML = ''; updateAllowance(false); load(); } };
  window.addEventListener('storage', (e) => { if (e.key === 'gms-account' || e.key === null) accountChanged(); });
  window.addEventListener('gms-account-change', accountChanged);
  setupAlertCreate({root, token, request, getAlerts:()=>alerts, getLimit:()=>limit, onCreated:(data, item)=>{
    const drafts=[...body.querySelectorAll('[data-alert-edit]')].map(f=>[f.dataset.alertEdit,f.elements.price.value,!f.hidden]);
    alerts=data.alerts; limit=data.limit === null ? null : data.limit || 10; render();
    for (const [id,value,open] of drafts) { const input=body.querySelector(`#alert-price-${id}`); if(input){input.value=value;input.form.hidden=!open;body.querySelector(`[data-toggle-edit="${id}"]`).setAttribute('aria-expanded',String(open));} }
    status.textContent=data.dm ? tr('알림을 등록했어요. 디스코드 DM을 확인하세요.', 'Alert created. Check your Discord DMs.') : tr('알림을 등록했어요. DM을 받으려면 디스코드 수신 설정을 확인하세요.', 'Alert saved. Check your Discord settings to receive DMs.');
    body.querySelector(`[data-toggle-edit="${item}"]`)?.focus();
    globalThis.track?.('my_alert_create',{item_id:item});
  }});
  load();
}
