// Owner page for Plus bank transfers (/admin/bank/, worker /internal/bank). Same key as the traffic dashboard.
// The owner saves the receiving account here once, then confirms each deposit seen in the bank app.
const cfg = JSON.parse(document.getElementById('bank-admin-config').textContent);
const root = document.getElementById('bank-admin-root');
const KEY = 'gms-traffic-key';
const store = { get: () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } }, set: (v) => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch (e) {} } };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const when = (t) => t ? new Date(t).toLocaleString('ko', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
const STATUS = { pending: '입금 대기', paid: '확인 완료', cancelled: '취소', expired: '기간 지남' };
let orders = null, account = null, msg = '';
async function call(body) {
  const r = await fetch(`${cfg.api}/internal/bank`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: store.get(), ...body }) }).catch(() => null);
  const d = await r?.json().catch(() => null);
  if (r?.status === 403) { store.set(''); msg = '열쇠가 맞지 않아요.'; orders = null; }
  else if (!r?.ok) msg = `실패: ${d?.error || r?.status || '서버에 닿지 못했어요'}`;
  else { msg = ''; return d; }
  return null;
}
async function refresh() { const d = await call({ action: 'list' }); if (d) { orders = d.orders; account = d.account; } draw(); }
function draw() {
  if (!store.get()) { root.innerHTML = `<section class="panel sa-key"><h1>계좌이체 입금 확인</h1><p>트래픽 화면에서 쓰는 운영자 열쇠를 넣어 주세요.</p><form data-f="key"><input type="password" name="key" autocomplete="off" placeholder="운영자 열쇠"><button class="btn">열기</button></form>${msg ? `<p class="sa-err">${esc(msg)}</p>` : ''}</section>`; return; }
  const pending = (orders || []).filter((o) => o.status === 'pending');
  root.innerHTML = `<h1>계좌이체 입금 확인</h1><p class="sa-top"><button type="button" class="btn ghost" data-act="list">새로 고침</button></p>${msg ? `<p class="sa-err">${esc(msg)}</p>` : ''}
<section class="panel"><h2>입금 받을 계좌</h2>${account ? `<p>${esc(account.bank)} · ${esc(account.number)} · ${esc(account.holder)}</p>` : '<p class="sa-err">아직 없어요. 계좌를 넣기 전에는 결제 화면에 계좌이체가 "준비 중"으로 나와요.</p>'}
<form data-f="account" class="bk-form"><input name="bank" placeholder="은행 (예: 국민은행)" value="${esc(account?.bank || '')}" required><input name="number" inputmode="numeric" placeholder="계좌번호" value="${esc(account?.number || '')}" required><input name="holder" placeholder="예금주" value="${esc(account?.holder || '')}" required><button class="btn">저장</button></form></section>
<section class="panel"><h2>입금 대기 ${pending.length}건</h2><p class="muted">통장에 같은 입금자명으로 2,900원이 들어온 걸 보고 확인을 누르세요. 누르는 순간 그 사람의 Plus가 한 달 켜져요.</p>
${!orders ? '<div aria-busy="true"></div>' : orders.length ? `<table class="bk-table"><thead><tr><th>입금자명</th><th>디스코드</th><th>신청</th><th>상태</th><th></th></tr></thead><tbody>${orders.map((o) => `<tr><td><b>${esc(o.depositor)}</b></td><td>${esc(o.name || o.user_id)}</td><td>${when(o.created)}</td><td>${STATUS[o.status] || esc(o.status)}${o.status === 'paid' ? ` · ${when(o.period_end)}까지` : ''}</td><td>${o.status === 'pending' || o.status === 'expired' ? `<button type="button" class="btn" data-confirm="${esc(o.id)}">입금 확인</button> <button type="button" class="btn ghost" data-reject="${esc(o.id)}">취소</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">아직 신청이 없어요.</p>'}</section>`;
}
root.addEventListener('click', async (e) => {
  if (e.target.closest('[data-act="list"]')) return refresh();
  const c = e.target.closest('[data-confirm]'), x = e.target.closest('[data-reject]');
  if (c) { c.disabled = true; const d = await call({ action: 'confirm', id: c.dataset.confirm }); if (d) msg = d.dm ? '' : 'Plus는 켰어요. 디스코드 DM이 막혀 있어서 시작 안내는 못 보냈어요. 직접 알려 주세요.'; return refresh(); }
  if (x) { x.disabled = true; await call({ action: 'reject', id: x.dataset.reject }); return refresh(); }
});
root.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.dataset.f === 'key') { store.set(f.key.value.trim()); return refresh(); }
  if (f.dataset.f === 'account') { const d = await call({ action: 'account', bank: f.bank.value, number: f.number.value, holder: f.holder.value }); if (d) account = d.account; draw(); }
});
draw();
if (store.get()) refresh();
