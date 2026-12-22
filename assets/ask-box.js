// 옵션 시세 물어보기 (owner 2026-12-15): worker /ask-price reads the question with Gemini and answers from our listings.
// Guests get 2 a day (counted on the server by IP); log in with Discord for 5 a day, Plus 50. Shared by the help widget and the home test page (/lab/ask/).
const ko = document.documentElement.lang === 'ko', tr = (k, e) => (ko ? k : (globalThis.tx || ((s) => s))(e));
// The NEW bubble on the AI switches stays until the visitor turns AI on once.
export const tipSeen = () => { try { localStorage.setItem('gms-ask-tried', '1'); } catch {} document.querySelectorAll('[data-ask-tip]').forEach((x) => x.remove()); };
try { if (localStorage.getItem('gms-ask-tried')) document.querySelectorAll('[data-ask-tip]').forEach((x) => x.remove()); } catch {}
const api = document.body.dataset.priceApi || '';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// On the local test server (scripts/ask-local.mjs) the server stands in for the login.
const token = () => { if (location.hostname === 'localhost') return 'local'; try { return JSON.parse(localStorage.getItem('gms-account') || 'null')?.token || ''; } catch { return ''; } };
export const loginUrl = () => `${api}/discord/oauth/start?${new URLSearchParams({ intent: 'login', lang: ko ? 'ko' : 'en', ret: location.pathname })}`;
export const askHtml = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/&lt;(https:\/\/gms-hub\.com\/[^&\s]+)&gt;/g, '<a href="$1">$1</a>')
  .replace(/^- (.*)$/gm, '<span class="ask-row">$1</span>').replace(/<\/span>\n/g, '</span>').replace(/\n/g, '<br>');
const leftText = (a) => (a?.guest ? tr(`비로그인 오늘 남은 질문 ${a.left}/${a.limit} · 디스코드 로그인하면 하루 5번`, `Questions left today without login: ${a.left}/${a.limit} · log in for 5 a day`) : a?.unlimited ? tr(`오늘 ${a.used}번 물어봄 · 무제한`, `${a.used} asked today · unlimited`) : a ? tr(`오늘 남은 질문 ${a.left}/${a.limit}${a.plus ? ' · Plus' : ''}`, `Questions left today: ${a.left}/${a.limit}${a.plus ? ' · Plus' : ''}`) : '');
export const loginHtml = () => `${tr('디스코드로 로그인하면 하루 5번 물어볼 수 있어요. Plus는 하루 50번이에요.', 'Log in with Discord to ask 5 times a day. Plus gets 50.')} <a class="ask-login" href="${esc(loginUrl())}">${tr('디스코드로 로그인', 'Log in with Discord')}</a>`;

// 화면 시안용 가짜 데이터 (owner 2026-12-15 "UI만 내가 볼 수 있게, 모킹하면 되니까"): ?mock=guest|login|plus|quota.
const MOCK = new URLSearchParams(location.search).get('mock');
const MOCK_TEXT = {
  ok: tr('🔎 **노가다 목장갑** · 공 5\n같은 옵션 매물 4개를 찾았어요.\n💰 팔린 가격: **265만** (265만~265만, 1건)\n🏷️ 판매 중: **260만** (250만~260만, 3건)\n- 2,499,999 판매 중 · 공5 2작 업횟0\n- 2,600,000 판매 중 · 공5 3작 업횟0\n- 2,600,000 판매 중 · 공5 4작 업횟0\n전체 매물: <https://gms-hub.com/ko/market/?item=1082000>',
    '🔎 **Work Gloves** · PAD 5\n4 listings with the same options.\n💰 Sold: **2,650,000** (2,650,000–2,650,000, 1)\n🏷️ Asking: **2,600,000** (2,499,999–2,600,000, 3)\n- 2,499,999 listed · PAD5 2 passes 0 slots\n- 2,600,000 listed · PAD5 3 passes 0 slots\n- 2,600,000 listed · PAD5 4 passes 0 slots\nAll listings: <https://gms-hub.com/en/market/?item=1082000>'),
  group: tr('🔎 **노가다 목장갑** · 공 주문서 · 4작\n같은 옵션 매물 7개를 찾았어요.\n🏷️ 판매 중: **1,432만** (249만~2,189만, 7건)\n공 값별: 공5 254만 · 공6 730만 · 공8 1,525만 · 공9 2,189만\n- 2,488,888 판매 중 · 공5 4작 업횟0\n- 2,600,000 판매 중 · 공5 4작 업횟0\n- 7,300,000 판매 중 · 공6 4작 업횟0\n전체 매물: <https://gms-hub.com/ko/market/?item=1082000>', 'mock'),
  item: tr('아이템 이름을 못 찾았어요 (메이플 바스타드). 게임 속 정식 이름으로 다시 물어봐 주세요. 예: 노가다 목장갑 공5 얼마?', 'Could not find that item. Ask with the in-game name.'),
};
let mockUsed = 3;
const mockAllow = () => { const limit = MOCK === 'plus' ? 50 : 5, used = MOCK === 'quota' ? limit : mockUsed; return { plus: MOCK === 'plus', limit, used, left: limit - used }; };
async function mockAsk(q) {
  await new Promise((r) => setTimeout(r, 900));
  if (MOCK === 'guest') return { status: 401, d: { error: 'login' } };
  if (MOCK === 'quota') return { status: 429, d: { error: 'quota', allowance: mockAllow(), text: tr('오늘 무료 질문 5번을 다 썼어요. Plus는 하루 50번까지 물어볼 수 있어요: <https://gms-hub.com/ko/plus/>', 'You used your 5 free questions today. Plus gets 50 a day: <https://gms-hub.com/en/plus/>') } };
  mockUsed++;
  const text = /메바|바스타드|maple/i.test(q) ? MOCK_TEXT.item : /\d\s*작|passes/.test(q) && !/공\s*\d|attack/i.test(q) ? MOCK_TEXT.group : MOCK_TEXT.ok;
  return { status: 200, d: { ok: true, allowance: mockAllow(), text } };
}

export async function allowance() {
  if (MOCK) return MOCK === 'guest' ? null : mockAllow();
  const r = await fetch(`${api}/ask-price`, { headers: token() ? { Authorization: `Bearer ${token()}` } : {} }).catch(() => null);
  return r?.ok ? (await r.json()).allowance : null;
}

// AI-style reveal (owner 2026-12-15: "다른 AI 사이트처럼 타자 치듯 결과가 오면서"): a few thinking steps while the answer is
// on its way, then the answer types itself out. Markup (**bold**, <links>) is skipped whole so it never shows half-typed.
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
function thinking(out) {
  const steps = [tr('머쉬AI가 질문을 읽는 중', 'Mushie AI is reading your question'), tr('머쉬AI가 시세·공략 데이터를 찾는 중', 'Mushie AI is searching prices and guides'), tr('머쉬AI가 답을 정리하는 중', 'Mushie AI is writing the answer')];
  let i = 0;
  const draw = () => { out.innerHTML = `<span class="ask-think"><i></i><i></i><i></i> ${esc(steps[Math.min(i, steps.length - 1)])}</span>`; i++; };
  draw();
  const t = setInterval(draw, 700);
  return () => clearInterval(t);
}
async function typeOut(out, text) {
  if (reduce) { out.innerHTML = askHtml(text); return; }
  const TOKEN = /^(\*\*|<https:\/\/[^>]+>)/;
  let n = 0;
  out.classList.add('ask-typing');
  while (n < text.length) {
    const m = text.slice(n).match(TOKEN);
    n += m ? m[0].length : 1;
    if (n % 2 === 0 || n >= text.length) {
      const part = text.slice(0, n), open = (part.match(/\*\*/g) || []).length % 2;
      out.innerHTML = askHtml(open ? part + '**' : part) + '<span class="ask-caret"></span>';
      await new Promise((r) => setTimeout(r, 14));
    }
  }
  out.innerHTML = askHtml(text);
  out.classList.remove('ask-typing');
}

// Example chips fill the box and wait (owner 2026-12-15 "칩 누르면 바로 보내지 말고 입력창에"); Enter sends.
// form: has input[name=q]; out: answer box; left: optional element for the remaining count.
// One question into an answer box (home hero, header search sheet, help widget). place: for the analytics event.
export const isLoggedIn = () => !!(MOCK ? MOCK !== 'guest' : token());
let busy = false;
// Follow-up chat (owner 2026-12-15 "이어서 채팅할 수 있게"): each answer box keeps its turns and the query the last answer
// was based on, so "공6은?" or "업횟 2개면?" changes only that part. "새로 묻기" starts over.
// The conversation is saved in this browser (owner 2026-12-15 "내가 대화한 내역까지 나와야지"): it comes back after a reload and
// on every page with an answer box, for 7 days or until "새로 묻기". Only the answers' text is kept, no account data.
const chats = new WeakMap();
// One saved chat per language, so a Korean chat does not show on the English pages.
const SAVE = ko ? 'gms-ask-chat' : `gms-ask-chat-${document.documentElement.lang || 'en'}`, KEEP = 20;
const loadSaved = () => { try { const s = JSON.parse(localStorage.getItem(SAVE) || 'null'); return s && Date.now() - s.at < 7 * 864e5 && Array.isArray(s.turns) ? s : null; } catch { return null; } };
const saveChat = (chat) => { try { localStorage.setItem(SAVE, JSON.stringify({ at: Date.now(), prev: chat.prev, turns: chat.turns.filter((x) => x.text).slice(-KEEP).map((x) => ({ q: x.q, text: x.text })) })); } catch {} };
function chatFor(out, input) {
  let chat = chats.get(out);
  if (!chat) {
    const s = loadSaved();
    chat = { turns: s ? s.turns.map((x) => ({ q: x.q, text: x.text, html: askHtml(x.text) })) : [], prev: s?.prev || null, ph: input?.placeholder || '' };
    chats.set(out, chat);
  }
  if (!out.dataset.askChat) {
    out.dataset.askChat = '1';
    out.addEventListener('click', (e) => {
      // Close (owner 2026-12-15 "채팅창 닫기 버튼"): hides the box, keeps the conversation; the next question opens it again.
      if (e.target.closest('[data-ask-close]')) { out.hidden = true; try { localStorage.setItem(SAVE + '-closed', '1'); } catch {} return; }
      if (!e.target.closest('[data-ask-new]')) return;
      chats.delete(out); out.innerHTML = ''; out.hidden = true;
      try { localStorage.removeItem(SAVE); } catch {}
      if (input) { input.placeholder = chat.ph; input.focus(); }
    });
  }
  return chat;
}
// Shows the saved conversation in an answer box (logged-in visitors only).
export function restoreChat(out, input = null) {
  if (!out || busy) return;
  const chat = chatFor(out, input);
  if (!chat.turns.length) return;
  drawChat(out, chat, false);
  try { if (localStorage.getItem(SAVE + '-closed')) return; } catch {}
  out.hidden = false;
  if (input && chat.prev) input.placeholder = FOLLOW_PH;
}
const FOLLOW_PH = tr('머쉬AI에게 이어서 물어보세요 (예: 공6은? 업횟 2개면?)', 'Ask Mushie AI a follow-up (e.g. "and 6 attack?")');
// Mushie AI, the site's AI helper (owner 2026-12-15 "머쉬 좋다 이걸로 브랜딩"): the site's mushroom logo is its face.
const MUSHIE_IMG = new URL('logo-256.webp', import.meta.url).href;
const who = () => `<span class="ask-who"><img src="${MUSHIE_IMG}" width="22" height="22" alt="">${tr('머쉬AI', 'Mushie AI')}</span>`;
function drawChat(out, chat, live) {
  out.innerHTML = `<button type="button" class="ask-close" data-ask-close aria-label="${tr('대화창 닫기', 'Close chat')}" title="${tr('닫기 (대화는 남아요)', 'Close (the chat is kept)')}">✕</button><div class="ask-chat">${chat.turns.map((x, i) => `<p class="ask-q">${esc(x.q)}</p><div class="ask-a">${who()}<div${i === chat.turns.length - 1 && live ? ' data-live' : ''}>${x.html || ''}</div></div>`).join('')}</div>`
    + (chat.turns.length && !live ? `<button type="button" class="ask-new" data-ask-new>${tr('↺ 새로 묻기', '↺ New question')}</button>` : '');
  out.scrollTop = out.scrollHeight;
  return out.querySelector('[data-live]');
}
export async function runAsk(q, out, left, place = 'home', input = null) {
  const show = (a) => { if (left) { left.textContent = leftText(a); left.hidden = !a; } };
  q = String(q || '').trim();
  if (q.length < 2) {
    if (input) {
      input.setCustomValidity(tr('질문을 두 글자 이상 입력하세요.', 'Enter at least two characters.'));
      input.reportValidity();
      input.setCustomValidity('');
    }
    return;
  }
  if (busy) return;
  // Keep the answer visible instead of bringing the on-screen keyboard back after the response.
  const mobile = matchMedia('(pointer: coarse), (max-width: 760px)').matches;
  if (mobile) input?.blur();
  out.hidden = false;
  try { localStorage.removeItem(SAVE + '-closed'); } catch {}
  const chat = chatFor(out, input);
  chat.turns.push({ q, html: '' });
  if (chat.turns.length > KEEP) chat.turns.shift();
  busy = true; out.setAttribute('aria-busy', 'true');
  if (input) input.value = '';
  const slot = drawChat(out, chat, true);
  const stop = thinking(slot);
  window.track?.('ask_price', { page_type: place, ui_value: chat.prev ? 'follow' : 'new' });
  let text = '', answered = false;
  try {
    let r, d;
    if (MOCK) ({ status: r, d } = await mockAsk(q)), (r = { status: r });
    else { r = await fetch(`${api}/ask-price`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token() ? { Authorization: `Bearer ${token()}` } : {}) }, body: JSON.stringify({ q, lang: ko ? 'ko' : 'en', prev: chat.prev }) }); d = await r.json().catch(() => ({})); }
    stop();
    if (r.status === 401) { out.innerHTML = loginHtml(); busy = false; out.removeAttribute('aria-busy'); return; }
    text = d.text || tr('지금은 답하지 못했어요. 잠시 뒤 다시 물어봐 주세요.', 'Could not answer right now. Try again shortly.');
    if (d.parsed) chat.prev = d.parsed;
    await typeOut(slot, text);
    answered = r.status === 200 && !!d.text && !d.error;
    if (d.error === 'quota' && !isLoggedIn()) slot.insertAdjacentHTML('beforeend', ` <a class="ask-login" href="${esc(loginUrl())}">${tr('디스코드로 로그인', 'Log in with Discord')}</a>`);
    if (d.allowance) show(d.allowance);
  } catch { stop(); text = tr('지금은 답하지 못했어요. 잠시 뒤 다시 물어봐 주세요.', 'Could not answer right now. Try again shortly.'); }
  Object.assign(chat.turns[chat.turns.length - 1], { text, html: askHtml(text) });
  saveChat(chat);
  drawChat(out, chat, false);
  if (answered) window.gmsAfterAction?.('ask_answer', { out });
  if (input && chat.prev) input.placeholder = FOLLOW_PH;
  busy = false; out.removeAttribute('aria-busy');
  if (!mobile) input?.focus();
  else if (input && !out.hidden && (place === 'market' || place === 'home')) {
    // Follow the answer only if the person is still at the question box.
    const box = input.getBoundingClientRect();
    if (box.bottom > 0 && box.top < innerHeight && box.width) out.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }
}
export const showAllowance = (left) => allowance().then((a) => { if (left) { left.textContent = leftText(a); left.hidden = !a; } });
// The AI switch is one setting for the hero and the header search.
export const aiOn = () => { try { return localStorage.getItem('gms-ask-tab') === 'ai'; } catch { return false; } };
export const setAiOn = (on) => { try { localStorage.setItem('gms-ask-tab', on ? 'ai' : 'search'); } catch {} };

// form: has input[name=q]; out: answer box; left: optional element for the remaining count.
export function mountAsk(form, out, left, place = 'widget') {
  form.q.enterKeyHint = 'send';
  showAllowance(left);
  restoreChat(out, form.q);
  form.addEventListener('submit', (e) => { e.preventDefault(); runAsk(form.q.value, out, left, place, form.q); });
  (form.closest('[data-ask-lab]') || form).querySelectorAll('[data-ask-example]').forEach((b) => b.addEventListener('click', () => { const q = form.q; q.value = b.dataset.askExample; q.focus(); q.setSelectionRange?.(q.value.length, q.value.length); }));
}

// AI switch inside the hero box: flips between plain search and the AI question, carrying the typed text over.
const switches = document.querySelectorAll('[data-ask-switch]');
if (switches.length) {
  const searchInput = document.getElementById('site-search'), aiInput = () => document.querySelector('[data-ask-lab] input[name=q]');
  const pick = (ai, focus) => {
    const from = ai ? searchInput : aiInput(), to = ai ? aiInput() : searchInput;
    if (from && to && from.value && !to.value) to.value = from.value;
    switches.forEach((s) => { s.checked = ai; });
    document.querySelectorAll('[data-ask-pane]').forEach((p) => { p.hidden = p.dataset.askPane !== (ai ? 'ai' : 'search'); });
    setAiOn(ai);
    if (ai) tipSeen();
    if (focus) to?.focus();
    // Guests see right away that the AI question needs a Discord login.
    const out = document.querySelector('[data-ask-lab] [data-ask-out]');
  };
  switches.forEach((s) => s.addEventListener('change', () => { pick(s.checked, true); window.track?.('ask_switch', { ui_value: s.checked ? 'ai' : 'search' }); }));
  if (aiOn()) pick(true);
}
const lab = document.querySelector('[data-ask-lab]');
if (lab) mountAsk(lab.querySelector('form'), lab.querySelector('[data-ask-out]'), lab.querySelector('[data-ask-left]'), 'home');

// 시안 보기용 상태 버튼 (?mock=…): 손님 · 로그인 · Plus · 한도 초과.
if (MOCK) {
  const bar = document.createElement('div');
  bar.className = 'ask-mock-bar';
  bar.innerHTML = '<b>시안</b>' + [['guest', '손님 (0번)'], ['login', '디스코드 로그인 (5번)'], ['plus', 'Plus (50번)'], ['quota', '한도 다 씀']]
    .map(([k, l]) => `<a href="?mock=${k}"${k === MOCK ? ' aria-current="true"' : ''}>${l}</a>`).join('');
  document.body.append(bar);
}
