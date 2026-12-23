// The option fields of a price alert and today's asking prices beside them, shared by the alerts page and the item panel.
import { WANT_STATS, askHints, isGear } from './alert-want.js';
const kmoney = (n, ko) => ko ? (n >= 1e8 ? `${+(n / 1e8).toFixed(2)}억` : n >= 1e4 ? `${+(n / 1e4).toFixed(1)}만` : Number(n).toLocaleString('ko-KR')) : n >= 1e6 ? `${+(n / 1e6).toFixed(2)}m` : n >= 1e4 ? `${+(n / 1e3).toFixed(1)}k` : Number(n).toLocaleString('en-US');
export function wantFields(item, want, ko) {
  const t = (a, b) => (ko ? a : b);
  if (!isGear(item)) return '';
  return `<div class="want-fields" data-want><span class="want-title">${t('옵션 조건 (선택)', 'Options (optional)')}</span><div class="want-row"><select name="wstat" aria-label="${t('옵션 종류', 'Option')}"><option value="">${t('옵션 상관없이', 'Any options')}</option>${Object.entries(WANT_STATS).map(([k, v]) => `<option value="${k}"${want?.stat === k ? ' selected' : ''}>${v[ko ? 0 : 1]}</option>`).join('')}</select><label><input name="wmin" type="text" inputmode="numeric" maxlength="4" value="${want?.min || ''}" aria-label="${t('옵션 최소값', 'Minimum value')}"${want?.stat ? '' : ' disabled'}><span>${t('이상', 'or more')}</span></label><label><span>${t('업횟', 'Slots left')}</span><input name="wslots" type="text" inputmode="numeric" maxlength="2" value="${want?.slots || ''}" placeholder="0" aria-label="${t('남은 업그레이드 횟수 최소값', 'Minimum upgrade slots left')}"><span>${t('이상', 'or more')}</span></label></div></div>`;
}
// → want object, null (no condition), or undefined when a stat is picked without a number.
export function readWant(form) {
  if (!form.elements.wstat) return null;
  const stat = form.elements.wstat.value, min = Number(form.elements.wmin.value.trim()), slotText = form.elements.wslots.value.trim(), slots = Number(slotText);
  if (stat && !(Number.isInteger(min) && min >= 1 && min <= 5000)) return undefined;
  if (slotText && !(Number.isInteger(slots) && slots >= 0 && slots <= 20)) return undefined;
  const w = { ...(stat ? { stat, min } : {}), ...(slots > 0 ? { slots } : {}) };
  return Object.keys(w).length ? w : null;
}
const memo = new Map();
export function loadHints(api, item) {
  if (!memo.has(item)) memo.set(item, (async () => {
    const get = (extra) => fetch(`${api}/market/listings?${new URLSearchParams({ item, state: 'open', days: '7', limit: '100', ...extra })}`).then((r) => (r.ok ? r.json() : { rows: [] })).then((d) => d.rows || []);
    const rows = await get({});
    if (!isGear(item)) {
      const p = rows.filter((r) => !r.sold && r.price > 0).map((r) => r.price).sort((a, b) => a - b);
      return p.length >= 3 ? { low: p[0], mid: p[Math.floor((p.length - 1) / 2)] } : null;
    }
    // The newest hundred of a busy item can miss its cheap untouched copies.
    const cheap = await get({ sort: 'price' }), seen = new Set(rows.map((r) => r.id));
    return askHints([...rows, ...cheap.filter((r) => !seen.has(r.id))]);
  })().catch(() => { memo.delete(item); return null; }));
  return memo.get(item);
}
// Chips a tap fills the form from, and one plain warning when the price would also catch untouched copies.
export async function mountHints(box, form, { api, item, ko, parse }) {
  const t = (a, b) => (ko ? a : b), sell = () => (form.elements.intent ? form.elements.intent.value !== 'buy' : true);
  const h = await loadHints(api, item);
  if (!h || !box.isConnected) return;
  const chip = (label, price, stat = '', v = '') => `<button type="button" class="want-chip" data-price="${price}" data-stat="${stat}" data-v="${v}">${label} <b>${kmoney(price, ko)}</b></button>`;
  const st = h.stat ? WANT_STATS[h.stat][ko ? 0 : 1] : '';
  const chips = h.mid ? [chip(t('최저가', 'Lowest'), h.low), chip(t('중간', 'Middle'), h.mid)]
    : [h.clean ? chip(t('노작', 'Clean'), h.clean) : '', ...(h.by.length > 5 ? h.by.slice(-5) : h.by).map((x) => chip(`${st} ${x.v}`, x.price, h.stat, x.v))].filter(Boolean);
  if (!chips.length) return;
  box.innerHTML = `<p class="want-now">${t('지금 파는 값 · 누르면 채워져요', 'Asking now · tap to fill in')}</p><div class="want-chips">${chips.join('')}</div><p class="want-warn" role="status" hidden></p>`;
  const warn = box.querySelector('.want-warn');
  const check = () => {
    const p = parse(form.elements.price.value);
    const on = sell() && h.clean && p > h.clean * 2 && form.elements.wstat && !form.elements.wstat.value;
    warn.hidden = !on;
    if (on) warn.textContent = t(`이 가격이면 ${kmoney(h.clean, ko)}짜리 노작에도 알림이 와요. 옵션 조건을 고르세요.`, `At this price clean copies (${kmoney(h.clean, ko)}) alert you too. Pick an option.`);
  };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('.want-chip');
    if (!b) return;
    form.elements.price.value = Number(b.dataset.price).toLocaleString('en-US');
    if (form.elements.wstat) { form.elements.wstat.value = b.dataset.stat; form.elements.wmin.disabled = !b.dataset.stat; form.elements.wmin.value = b.dataset.v; }
    check();
  });
  form.addEventListener('input', check);
  form.addEventListener('change', check);
  check();
}
document.addEventListener('change', (e) => {
  if (e.target.name !== 'wstat') return;
  const min = e.target.form.elements.wmin;
  min.disabled = !e.target.value;
  if (!e.target.value) min.value = ''; else min.focus();
});
