// 판매 알림 (owner 2026-12-13): "디스코드로 판매 알림 받으시겠어요?" after a shop scan (and on the shop page). Yes →
// Discord login when needed (comes back with ?sale=<name> and turns it on), then worker /sale-alerts saves it and the
// bot sends a first DM. The same box lists the shops already watched, each with 끄기 (the DM's off link lands here).
const ko = document.documentElement.lang === 'ko', tr = (k, e) => (ko ? k : e);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const NAME = /^[A-Za-z0-9]{2,13}$/;
const session = () => { try { const a = JSON.parse(localStorage.getItem('gms-account') || 'null'); return a?.token || null; } catch { return null; } };
// Right after the Discord login the token is still in the address (#gmslogin=…) until account.js stores it.
const waitSession = async () => { for (let i = 0; i < 30 && !session(); i++) await new Promise((r) => setTimeout(r, 100)); return session(); };
const track = (n, p) => window.track?.(n, { page_type: location.pathname.includes('/shop') ? 'shop' : location.pathname.includes('/alerts') ? 'alerts' : 'scan', ...p });

export function saleAlert(box, api, opts = {}) {
  if (!box || !api) return { offer() {} };
  let seller = '', alerts = null, msg = '';
  const call = async (method, body, q = '') => {
    const t = session();
    const r = await fetch(`${api}/sale-alerts${q}`, { method, headers: { Authorization: `Bearer ${t}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
    return r ? { status: r.status, body: await r.json().catch(() => ({})) } : { status: 0, body: {} };
  };
  const login = (name) => {
    const ret = `${location.pathname}?sale=${encodeURIComponent(name)}`;
    track('sale_alert_login', {});
    location.href = `${api}/discord/oauth/start?${new URLSearchParams({ intent: 'login', lang: ko ? 'ko' : 'en', ret })}`;
  };
  const draw = () => {
    const on = (alerts || []).map((a) => a.seller);
    const watching = seller && on.some((x) => x.toLowerCase() === seller.toLowerCase());
    const dismissed = seller && localStorage.getItem(`gms-sale-no-${seller.toLowerCase()}`);
    const offer = seller && !watching && !dismissed
      ? `<div class="sale-ask"><p><b>${tr('💬 디스코드로 판매 알림 받으시겠어요?', '💬 Get a Discord DM when something sells?')}</b><small>${tr(`<span translate="no">${esc(seller)}</span> 상점 물건이 팔리면 디스코드 DM으로 바로 알려 드려요.`, `When an item in <span translate="no">${esc(seller)}</span>'s shop sells, the bot DMs you right away.`)}</small></p>
<div class="sale-btns"><button type="button" class="btn small-btn" data-sale="on">${tr('디스코드로 받기', 'Yes, DM me')}</button><button type="button" class="btn ghost small-btn" data-sale="no">${tr('괜찮아요', 'No thanks')}</button></div></div>` : '';
    const list = on.length ? `<p class="sale-on">🔔 ${tr('판매 알림 받는 상점', 'Sale alerts on for')} ${on.map((x) => `<span class="sale-chip" translate="no">${esc(x)} <button type="button" data-sale-off="${esc(x)}" aria-label="${esc(tr(`${x} 알림 끄기`, `Turn off alerts for ${x}`))}">${tr('끄기', 'Off')}</button></span>`).join('')}</p>` : '';
    // 알림 페이지 (owner 2026-12-15): anyone can turn it on by typing their character name, no scan needed.
    const form = opts.form ? `<form class="sale-form" data-sale-form><p><b>${tr('💰 판매 알림', '💰 Sale alerts')}</b><small>${tr('내 캐릭터 이름을 넣으면, 우리 수집기가 상점을 다시 볼 때 팔린 물건을 디스코드 DM으로 알려 드려요. 상점 3곳까지.', 'Enter your character name. When our collector sees your shop again, the bot DMs you what sold. Up to 3 shops.')}</small></p>
<div class="sale-btns"><input name="n" maxlength="13" autocomplete="off" placeholder="${tr('캐릭터 이름', 'Character name')}" aria-label="${tr('캐릭터 이름', 'Character name')}" required><button type="submit" class="btn small-btn">${tr('디스코드로 받기', 'DM me')}</button></div></form>` : '';
    box.innerHTML = form + offer + list + (msg ? `<p class="sale-msg" role="status">${msg}</p>` : '');
    box.hidden = !box.innerHTML;
  };
  const turnOn = async (name) => {
    if (!(await waitSession())) return login(name);
    msg = tr('켜는 중…', 'Turning on…'); draw();
    const r = await call('POST', { seller: name, lang: ko ? 'ko' : 'en' });
    if (r.status === 401) return login(name);
    if (r.body.ok) {
      alerts = [...(alerts || []).filter((a) => a.seller.toLowerCase() !== name.toLowerCase()), { seller: name }];
      msg = r.body.dm ? tr('✓ 켰어요. 디스코드 DM으로 확인 메시지를 보냈어요.', '✓ On. We sent you a confirmation DM.')
        : tr('켰지만 DM을 보내지 못했어요. GMS Hub 디스코드 서버에 들어와 있는지, 디스코드 설정에서 서버 멤버 DM 허용이 켜져 있는지 확인해 주세요.', 'On, but the DM failed. Make sure you are in the GMS Hub Discord server and allow DMs from server members.');
      track('sale_alert_on', { dm: r.body.dm ? 1 : 0 });
    } else msg = r.body.error === 'limit' ? tr(`판매 알림은 상점 ${r.body.max}곳까지 받을 수 있어요. 아래에서 하나를 끄고 다시 눌러 주세요.`, `Sale alerts work for up to ${r.body.max} shops. Turn one off below first.`)
      : tr('지금은 켜지 못했어요. 잠시 뒤 다시 눌러 주세요.', 'Could not turn it on right now. Try again shortly.');
    draw();
  };
  box.addEventListener('submit', (e) => {
    if (!e.target.matches('[data-sale-form]')) return;
    e.preventDefault();
    const n = e.target.n.value.trim();
    if (!NAME.test(n)) { msg = tr('영문·숫자 2~13자로 적어 주세요.', 'Use 2 to 13 letters or digits.'); return draw(); }
    seller = n; turnOn(n);
  });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-sale],[data-sale-off]');
    if (!b) return;
    if (b.dataset.sale === 'on') return turnOn(seller);
    if (b.dataset.sale === 'no') { localStorage.setItem(`gms-sale-no-${seller.toLowerCase()}`, '1'); track('sale_alert_no', {}); msg = ''; return draw(); }
    const name = b.dataset.saleOff;
    const r = await call('DELETE', null, `?seller=${encodeURIComponent(name)}`);
    if (r.body.ok) { alerts = (alerts || []).filter((a) => a.seller.toLowerCase() !== name.toLowerCase()); msg = tr(`${esc(name)} 판매 알림을 껐어요.`, `Alerts for ${esc(name)} are off.`); track('sale_alert_off', {}); }
    draw();
  });
  if (opts.form) draw();
  (async () => {
    const back = new URLSearchParams(location.search).get('sale');
    if (back && NAME.test(back)) {
      history.replaceState(null, '', location.pathname + location.hash);
      seller = back;
      await turnOn(back);
      box.scrollIntoView({ block: 'center' });
    }
    if (await waitSession()) { const r = await call('GET'); if (r.body.alerts) { alerts = r.body.alerts; draw(); } }
  })();
  return { offer(name) { if (NAME.test(name || '') && name !== seller) { seller = name; msg = ''; draw(); track('sale_alert_offer', {}); } } };
}
