import { keywordRule } from './mega-match.js';

const box = document.getElementById('keywords');
if (box) setup(box);

function setup(box) {
  const lang = document.documentElement.lang, ko = lang === 'ko';
  const t = (k,e) => ko ? k : e;
  const api = document.body.dataset.priceApi;
  const el = selector => box.querySelector(selector);
  const form = el('form'), input = form.elements.keyword;
  const status = el('.kw-status'), list = el('.kw-list'), submit = el('.kw-submit');
  const search = document.getElementById('mg-search');
  const token = () => { try { return JSON.parse(localStorage.getItem('gms-account'))?.token || ''; } catch { return ''; } };
  const filters = key => document.querySelector('[data-mg-view="'+key+'"] [aria-pressed=true]')?.dataset.v || 'all';
  const draftKey = 'mega-alert-draft:' + location.pathname;
  let signed = '', generation = 0, busy = false, expired = false;
  const values = () => ({ keyword: input.value, source: form.elements.source.value, intent: form.elements.intent.value, lang });
  function prefill(keyword, source, intent) {
    input.value = keyword;
    form.elements.source.value = source;
    form.elements.intent.value = intent;
    status.textContent = '';
  }
  function open(keyword, source, intent) {
    prefill(keyword, source, intent);
    box.open = true;
    box.scrollIntoView({ block: 'center' });
    input.focus({ preventScroll: true });
    input.select();
  }
  const syncSearch = () => {
    if (!search) return;
    const q = search.value.trim();
    el('.kw-cta').textContent = q && !box.open ? t('이 검색어 알림','Watch search') : t('알림 설정','Set alert');
    if (q || !input.value) prefill(q, filters('src'), filters('intent'));
  };
  search?.addEventListener('input', syncSearch);
  document.querySelectorAll('[data-mg-view]').forEach(group => group.addEventListener('click', () => queueMicrotask(() => {
    form.elements.source.value = filters('src');
    form.elements.intent.value = filters('intent');
  })));
  document.getElementById('mg-feed')?.addEventListener('click', e => {
    const b = e.target.closest('[data-kw-pick]');
    if (b) open(b.dataset.kwPick, filters('src'), filters('intent'));
  });
  box.addEventListener('toggle', () => {
    if (box.open && search && !input.value) syncSearch();
    if (search) el('.kw-cta').textContent = box.open ? t('접기','Close') : search.value.trim() ? t('이 검색어 알림','Watch search') : t('알림 설정','Set alert');
  });
  function state() {
    const login = !signed || expired;
    el('.kw-login').hidden = !login;
    submit.textContent = login ? t('디스코드 로그인','Log in with Discord') : t('알림 켜기','Turn on');
    form.noValidate = login;
    for (const b of box.querySelectorAll('button, input, select')) b.disabled = busy;
    el('[data-kw-refresh]').hidden = login;
  }
  const label = (name, value) => [...form.elements[name].options].find(o => o.value === value)?.textContent || '';
  function render(data) {
    list.replaceChildren();
    el('.kw-count').textContent = data ? data.alerts.length + '/' + data.limit : '';
    for (const a of data?.alerts || []) {
      const row = document.createElement('li'), info = document.createElement('div');
      const name = document.createElement('strong'), meta = document.createElement('small');
      name.textContent = a.keyword;
      const last = a.last_sent ? new Date(a.last_sent).toLocaleString(ko ? 'ko-KR' : 'en-US', { month:'short',day:'numeric',hour:'2-digit',minute:'2-digit' }) : '';
      meta.textContent = [label('source', a.source), label('intent', a.intent), a.blocked
        ? t('DM 수신을 허용한 뒤 다시 켜세요','Allow DMs and reconnect')
        : last ? t('최근 발송 ','Last DM ') + last : t('새 글 대기 중','Watching')].join(' · ');
      info.append(name,meta);
      row.append(info);
      function action(text, fn) {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = text;
        b.setAttribute('aria-label', a.keyword + ' ' + text);
        b.addEventListener('click', fn); row.append(b);
      }
      if (a.blocked) action(t('다시 켜기','Reconnect'), () => request('POST', { ...a, lang }));
      action(t('해제','Remove'), () => request('DELETE', a));
      list.append(row);
    }
  }
  const errors = {
    invalid: t('두 글자 이상인 단어를 넣어 주세요. 최대 6단어, 총 40자까지예요.', 'Use a word with at least two letters or digits. Up to 6 words and 40 characters.'),
    exists: t('같은 키워드와 조건으로 이미 받고 있어요.', 'You already watch this keyword with these filters.'),
    full: t('키워드 10개를 모두 썼어요. 하나를 해제하고 추가하세요.', 'Remove one of your 10 keywords to add another.'),
    dm: t('GMS Hub 디스코드에 참여하고 서버 멤버의 DM을 허용한 뒤 다시 켜세요.', 'Join the GMS Hub Discord and allow DMs from server members, then try again.'),
    login: t('다시 로그인하세요.', 'Log in again.'),
    offline: t('알림 서버에 연결하지 못했어요. 다시 시도하세요.', 'Could not reach alerts. Try again.')
  };
  async function request(method, body) {
    if (!signed || busy || expired) return;
    const seq = ++generation, key = signed;
    busy = true; state();
    status.textContent = t('불러오는 중…','Loading…');
    try {
      const url = api + '/account/mega-alerts' + (method === 'DELETE' ? '?id=' + body.id : '');
      const response = await fetch(url, { method, headers: { Authorization: 'Bearer ' + key, 'Content-Type':'application/json' },
        body: method === 'POST' ? JSON.stringify(body) : undefined });
      const data = await response.json();
      if (seq !== generation || key !== token()) return;
      if (response.status === 401) { expired = true; render(null); }
      if (!response.ok) throw Error(data.error);
      render(data);
      status.textContent = method === 'DELETE' ? t('해제했어요.', 'Alert removed.') :
        method === 'POST' ? t('알림을 켰어요. 새 고확이 올라오면 디스코드로 보내요.', 'Alert on. New matches will arrive by Discord DM.') : '';
      if (method === 'POST') input.value = '';
    } catch (error) {
      if (seq === generation) status.textContent = Object.hasOwn(errors,error.message) ? errors[error.message] : errors.offline;
    } finally {
      if (seq === generation) { busy = false; state(); }
    }
  }
  function refresh() {
    ++generation; signed = token(); expired = false; busy = false;
    render(null); status.textContent = ''; state();
    if (signed) request('GET');
  }
  el('[data-kw-refresh]').addEventListener('click', refresh);
  el('.kw-samples').addEventListener('click', e => {
    if (e.target.dataset.example) { input.value = e.target.dataset.example; input.focus(); status.textContent = ''; }
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (busy) return;
    if (!signed || expired) {
      try { sessionStorage.setItem(draftKey, JSON.stringify({ ...values(), at:Date.now() })); } catch {}
      location.href = api + '/discord/oauth/start?' + new URLSearchParams({ intent:'login', lang, ret:location.pathname + location.search });
      return;
    }
    if (!keywordRule(values())) { status.textContent = errors.invalid; input.focus(); return; }
    try { sessionStorage.removeItem(draftKey); } catch {}
    request('POST', values());
  });
  window.addEventListener('gms-account-change', refresh);
  window.addEventListener('storage', e => { if (e.key === 'gms-account' || !e.key) refresh(); });
  window.addEventListener('pageshow', () => { if (token() !== signed) refresh(); });
  function restoreDraft() {
    try {
      const draft = JSON.parse(sessionStorage.getItem(draftKey));
      if (draft && Date.now() - draft.at < 600000) open(draft.keyword, draft.source, draft.intent);
      if (!location.hash.includes('gmslogin=') && performance.getEntriesByType('navigation')[0]?.type !== 'navigate') sessionStorage.removeItem(draftKey);
    } catch {}
  }
  if (location.hash === '#keywords') box.open = true;
  restoreDraft();
  refresh();
}
