// Owner-only traffic dashboard (/admin/traffic/): one KST day of Cloudflare Web Analytics from the worker's
// /internal/traffic, next to yesterday and the same weekday last week cut at the same clock time. The owner key is the
// MAIL_ADMIN_TOKEN, kept in this browser only. Numbers are Cloudflare's sampled estimates.
const cfg = JSON.parse(document.getElementById('traffic-config').textContent);
const root = document.getElementById('traffic-root');
const KEY = 'gms-traffic-key';
const store = {
  get: () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } },
  set: (v) => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch (e) {} }
};
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nf = (n) => new Intl.NumberFormat('ko').format(n);
const sum = (h, i = 0) => h.reduce((a, r) => a + r[i], 0);
const pct = (a, b) => (b ? `${a >= b ? '+' : ''}${Math.round((a / b - 1) * 100)}%` : '–');
const COUNTRY = { CN: '중국', HK: '홍콩', IN: '인도', KR: '한국', US: '미국', IL: '이스라엘', CA: '캐나다', BR: '브라질', JP: '일본', AU: '호주', SG: '싱가포르', GB: '영국', DE: '독일', NL: '네덜란드', FR: '프랑스', TW: '대만', VN: '베트남', TH: '태국', PH: '필리핀', MY: '말레이시아', ID: '인도네시아', ES: '스페인', SE: '스웨덴', NZ: '뉴질랜드', MX: '멕시코' };
const PAGE = [
  [/^\/$/, '홈'], [/^\/tools\/market\/today\//, '오늘의 시세'], [/^\/tools\/market\//, '실시간 시세'], [/^\/tools\/training\//, '사냥터 추천'],
  [/^\/megaphone\//, '실시간 확성기'], [/^\/scam\//, '사기꾼 제보'], [/^\/tools\/exp\//, '경험치 측정기'], [/^\/tools\/damage\//, '몇 방 컷 계산기'], [/^\/tools\/forge\//, '주문서 작 시뮬'],
  [/^\/trade\//, '팝니다·삽니다'], [/^\/tools\/sell\//, '팔릴 가격'], [/^\/tools\/scroll-profit\//, '작 손익'], [/^\/tools\/scroll\//, '주문서 계산기'], [/^\/tools\/scan\//, '상점 스캔'], [/^\/forgotten-hollow\//, '포가튼 할로우'], [/^\/report\//, '주간 리포트'],
  [/^\/quests\//, '퀘스트'], [/^\/guides\//, '가이드'], [/^\/monsters\//, '몬스터'], [/^\/maps\//, '맵'], [/^\/items\//, '아이템'], [/^\/skills\//, '스킬'],
  [/^\/equipment\//, '장비'], [/^\/rank\//, '랭킹'], [/^\/discord-bot\//, '디스코드 봇'], [/^\/sites\//, '사이트 모음'], [/^\/updates\//, '업데이트']
];
const pageName = (p) => { const hit = PAGE.find(([re]) => re.test(p)); return hit ? (hit[1] + (hit[0].source.endsWith('\\/') && p.split('/').filter(Boolean).length > 1 && !/market\/$|training\/$/.test(p) ? ` · ${p.split('/').filter(Boolean).slice(1).join('/')}` : '')) : p; };
const SOURCE = { 'Direct / app': '직접·앱·출처 미확인', 'Naver blog': '네이버 블로그', 'Naver search': '네이버 검색', DCinside: '디시인사이드', 'Arca.live': '아카라이브', 'Daum/Kakao': '다음·카카오', Tistory: '티스토리' };

let state = { day: '', data: null, loading: false, error: '' };

function bars(rows, { max, label, value, fmt = nf, accent = false }) {
  const m = max ?? Math.max(1, ...rows.map(value));
  return `<ul class="td-bars">${rows.map((r) => `<li><span class="td-bl">${label(r)}</span><span class="td-bt"><i style="width:${(value(r) / m) * 100}%" class="${accent ? 'acc' : ''}"></i></span><b>${fmt(value(r))}</b></li>`).join('')}</ul>`;
}

// Long lists (owner 2026-12-15 "더 보기로 다른 테이블이 나오는 게 아니라 이어서 펼쳐지게"): every table and bar list shows its
// first rows; one button under it opens the rest in the same table and folds them back. Done once after each render (foldAll).
const SHOW = 6;
function foldTable(head, rows, cls = 'data td-who-table') {
  if (!rows.length) return '';
  return `<div class="table-wrap"><table class="${cls}"><thead>${head}</thead><tbody>${rows.join('')}</tbody></table></div>`;
}
function foldAll(box) {
  const lists = [...box.querySelectorAll('table tbody, ul.td-bars')];
  for (const list of lists) {
    const items = [...list.children];
    if (items.length <= SHOW + 2 || list.dataset.folded) continue;
    list.dataset.folded = '1';
    items.slice(SHOW).forEach((x) => x.classList.add('td-x'));
    list.classList.add('td-shut');
    const anchor = list.closest('.table-wrap, .td-table-scroll') || (list.tagName === 'UL' ? list : list.closest('table'));
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'td-unfold';
    const label = () => (list.classList.contains('td-shut') ? `나머지 ${nf(items.length - SHOW)}줄 더 보기 ▾` : '접기 ▴');
    b.textContent = label();
    b.addEventListener('click', () => { list.classList.toggle('td-shut'); b.textContent = label(); });
    list._unfold = () => { list.classList.remove('td-shut'); b.textContent = label(); };
    anchor.after(b);
  }
}
// Long secondary parts fold into one line each; the open ones are remembered in this browser.
const secOpen = (id) => { try { return JSON.parse(localStorage.getItem('td-open') || '[]').includes(id); } catch { return false; } };
function sec(id, title, html) {
  if (!html) return '';
  return `<details class="td-sec" data-sec="${id}"${secOpen(id) ? ' open' : ''}><summary><h2>${title}</h2></summary>${html}</details>`;
}

// Hover tips: every chart column carries data-tip (plain lines joined with "\n"); one floating box follows the pointer.
const tipLines = (rows) => esc(rows.filter(Boolean).join('\n'));
const diff = (a, b) => (b ? ` (${a >= b ? '+' : ''}${nf(a - b)}, ${pct(a, b)})` : '');

// 24 columns: the chosen day (filled) against yesterday and last week (lines), same hours. Hovering an hour shows its
// visits, pageviews, pages per visit, Korea/abroad and both comparisons.
function hourChart(d) {
  const W = 720, H = 210, P = 30, bw = (W - P) / 24;
  const cut = d.isToday ? d.cutHour : 99;
  const day = d.hourly.day.map((r) => r[0]), y = d.hourly.yesterday.map((r) => r[0]), w = d.hourly.lastWeek.map((r) => r[0]);
  const max = Math.max(5, ...day, ...y, ...w);
  const ky = (v) => H - 20 - (v / max) * (H - 34);
  const line = (arr, cls) => `<polyline class="${cls}" points="${arr.map((v, i) => `${P + i * bw + bw / 2},${ky(v)}`).join(' ')}"/>`;
  const dots = (arr, cls) => arr.map((v, i) => `<circle cx="${P + i * bw + bw / 2}" cy="${ky(v)}" r="2.2" class="${cls}"/>`).join('');
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f)).map((v) => `<text x="0" y="${ky(v) + 4}" class="td-ax">${v}</text><line x1="${P}" x2="${W}" y1="${ky(v)}" y2="${ky(v)}" class="td-grid"/>`).join('');
  // Today as the main line (up to the current hour), with a soft area under it and its value on every point.
  const shown = day.map((v, i) => [v, i]).filter(([, i]) => i <= cut);
  const xs = (i) => P + i * bw + bw / 2;
  const area = shown.length ? `<polygon class="td-area" points="${xs(shown[0][1])},${H - 20} ${shown.map(([v, i]) => `${xs(i)},${ky(v)}`).join(' ')} ${xs(shown.at(-1)[1])},${H - 20}"/>` : '';
  const cols = `${area}<polyline class="td-lt" points="${shown.map(([v, i]) => `${xs(i)},${ky(v)}`).join(' ')}"/>${shown.map(([v, i]) => `<circle cx="${xs(i)}" cy="${ky(v)}" r="3.2" class="td-dt${i === cut ? ' now' : ''}"/>`).join('')}`;
  const hits = day.map((v, i) => {
    const views = d.hourly.day[i][1], [k, a] = d.hourly.koreaAbroad[i] || [0, 0];
    const tip = tipLines([
      `${i}시${i === cut ? ' (진행 중)' : ''}`,
      `방문 ${nf(v)} · 페이지뷰 ${nf(views)}${v ? ` · 방문당 ${(views / v).toFixed(1)}쪽` : ''}`,
      `한국 ${nf(k)} · 해외 ${nf(a)}`,
      `어제 ${nf(y[i])}${diff(v, y[i])}`,
      `지난주 ${nf(w[i])}${diff(v, w[i])}`
    ]);
    return `<rect x="${P + i * bw}" y="0" width="${bw}" height="${H}" class="td-hit" data-tip="${tip}"/>`;
  }).join('');
  const hours = Array.from({ length: 24 }, (_, h) => h).filter((h) => h % 2 === 0).map((h) => `<text x="${P + h * bw + bw / 2}" y="${H - 4}" class="td-ax mid">${h}시</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="td-chart" role="img" aria-label="시간대별 방문">${ticks}${line(w, 'td-lw')}${line(y, 'td-ly')}${dots(y, 'td-dy')}${cols}${hours}${hits}</svg>
<p class="td-legend"><span class="k day"></span>${esc(d.day)} <span class="k y"></span>어제 ${esc(d.compare.yesterday.slice(5))} <span class="k w"></span>지난주 같은 요일 ${esc(d.compare.lastWeek.slice(5))} <span class="muted">· 그래프에 마우스를 올리면 자세히 보여요</span></p>`;
}

function koreaChart(d) {
  const W = 720, H = 170, P = 30, bw = (W - P) / 24;
  const rows = d.hourly.koreaAbroad, max = Math.max(5, ...rows.map(([a, b]) => a + b));
  const base = H - 20, ky = (v) => (v / max) * (H - 30);
  const ticks = [0, 0.5, 1].map((f) => Math.round(max * f)).map((v) => `<text x="0" y="${base - ky(v) + 4}" class="td-ax">${v}</text><line x1="${P}" x2="${W}" y1="${base - ky(v)}" y2="${base - ky(v)}" class="td-grid"/>`).join('');
  const kSum = rows.reduce((a, r) => a + r[0], 0), aSum = rows.reduce((a, r) => a + r[1], 0);
  return `<svg viewBox="0 0 ${W} ${H}" class="td-chart" role="img" aria-label="한국·해외 시간대별 방문">${ticks}${rows.map(([k, a], i) => {
    const x = P + i * bw + 2;
    const tip = tipLines([`${i}시`, `한국 ${nf(k)} · 해외 ${nf(a)}`, k + a ? `해외 비율 ${Math.round((a / (k + a)) * 100)}%` : '']);
    return `<rect x="${x}" y="${base - ky(k)}" width="${bw - 4}" height="${ky(k)}" class="td-kr"/><rect x="${x}" y="${base - ky(k) - ky(a)}" width="${bw - 4}" height="${ky(a)}" class="td-ab"/><rect x="${P + i * bw}" y="0" width="${bw}" height="${H}" class="td-hit" data-tip="${tip}"/>`;
  }).join('')}${Array.from({ length: 12 }, (_, i) => i * 2).map((h) => `<text x="${P + h * bw + bw / 2}" y="${H - 4}" class="td-ax mid">${h}시</text>`).join('')}</svg>
<p class="td-legend"><span class="k kr"></span>한국 ${nf(kSum)} <span class="k ab"></span>해외 ${nf(aSum)} <span class="muted">· 해외 ${kSum + aSum ? Math.round((aSum / (kSum + aSum)) * 100) : 0}%</span></p>`;
}

// Requests that were turned away: by Cloudflare's firewall on the site, and by our own API. Every row is listed (not a
// top few) so nothing blocked goes unseen; a row from a search engine's network is flagged, since that would be a mistake.
const SEARCH_NET = /google|microsoft|naver|kakao|daum|yandex|apple|duckduckgo|baidu|openai/i;
// Google and Microsoft rent servers to anyone under the same network name, so there the crawler's own name or Googlebot's
// address block (66.249.64.0/19) has to match too.
const RENTED_NET = /google|microsoft/i;
const CRAWLER_UA = /bot\b|google|bing|lighthouse|spider|crawler|preview/i;
const crawlerLike = (r) => SEARCH_NET.test(r.org || '') && (!RENTED_NET.test(r.org) || CRAWLER_UA.test(r.ua || '') || /^66\.249\.(6[4-9]|[78]\d|9[0-5])\./.test(r.ip || ''));
const uaShort = (ua) => {
  if (!ua) return '(이름 없음)';
  const m = ua.match(/HeadlessChrome\/[\d]+|python-requests\/[\d.]+|Python-urllib\/[\d.]+|aiohttp\/[\d.]+|Java\/[\d._]+|curl\/[\d.]+|Go-http-client\/[\d.]+|node-fetch|axios\/[\d.]+|okhttp\/[\d.]+|[A-Za-z]+[Bb]ot\/?[\d.]*|Edg\/\d+|Firefox\/\d+|Chrome\/\d+|Safari\/\d+/);
  return m ? m[0] : ua.slice(0, 40);
};
// Calls to the API that did not come from a page of the site: someone reading prices, listings or megaphones straight
// from the address. They are answered for now and only counted (worker reason 'watch'); one line per caller.
const API_NAME = [[/^\/prices/, '가격'], [/^\/market\/history/, '7일 매물 기록'], [/^\/market\/catalog/, '전체 시세 요약'], [/^\/market\/item/, '아이템 시세'], [/^\/market\//, '시세'], [/^\/listings/, '매물'], [/^\/megaphones/, '확성기'], [/^\/free-megas/, '팝니다·삽니다'], [/^\/rank/, '랭킹'], [/^\/scam/, '사기꾼 제보'], [/^\/news/, '게임 공지'], [/^\/report/, '주간 리포트'], [/^\/account/, '계정 설정 저장'], [/^\/tool-report/, '도구 기록']];
const apiName = (p) => (API_NAME.find(([re]) => re.test(p)) || [0, '그 밖'])[1];
// Everyone who called the API in one list: answered from outside the site, verified search crawlers and refused calls
// together, each caller with how many went through and how many were turned away. The owner's own addresses (this
// browser's, and every address this browser has had: kept in localStorage) are left out of the chart and the list.
const API_STATE = { watch: ['pass', '통과'], nopath: ['stop', '없는 주소 · 받은 것 없음'], bot: ['bot', '검색 로봇 통과'], outside: ['stop', '차단 · 사이트 밖'], listings: ['stop', '차단 · 매물 목록'], headless: ['stop', '차단 · 화면 없는 크롬'], rate: ['stop', '차단 · 요청 너무 많음'], key: ['stop', '차단 · 키 틀림'], forbidden: ['stop', '차단 · 허용 안 됨'], wipe: ['stop', '저장공간 지우고 새로고침(자동 프로그램)'], wiped: ['stop', '차단 · 저장공간 지우는 자동 프로그램'] };
const MY_IPS = 'gms-traffic-my-ips';
function myIps(you) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem(MY_IPS) || '[]') || []; } catch (e) {}
  if (you && !list.includes(you)) { list = [...list, you].slice(-30); try { localStorage.setItem(MY_IPS, JSON.stringify(list)); } catch (e) {} }
  return new Set(list);
}
// Everything unusual in one panel (owner 2026-11-26: "한눈에 보기 쉽게, 뭐가 이렇게 세세하게 나눠놨어"): calls to the
// API from outside the site, what the server and Cloudflare's firewall refused, and automated page visits. Four numbers,
// one hourly chart and one list of who to look at; search robots and the rest fold away.
function guardPanel(d) {
  const o = d.blocked?.api, b = d.blocked;
  if (!o && !b) return '';
  const mine = myIps(d.you);
  const api = (o?.rows || []).filter((r) => !mine.has(r.ip)), hidden = (o?.rows || []).reduce((a, r) => a + (mine.has(r.ip) ? r.n : 0), 0);
  const fw = b?.firewall?.rows || [];
  // A path we do not have got nothing (404): counted with what was refused, shown as 없는 주소. Older records ('watch'
  // before 2026-11-26) are told apart by the path.
  const ours = (pth) => apiName(pth) !== '그 밖' || /^\/(account|tool-report|alerts|votes|presence|support|contributors)/.test(pth);
  const kind = (r) => (r.reason === 'nopath' || (r.reason === 'watch' && !ours(r.path)) ? 'none' : (API_STATE[r.reason] || ['stop'])[0]);
  const hours = Array.from({ length: 24 }, (_, i) => ({ pass: 0, bot: 0, stop: b?.hourly?.[i]?.[0] || 0 }));
  for (const r of api) hours[r.hour][kind(r) === 'none' ? 'stop' : kind(r)] += r.n;
  const tot = hours.reduce((a, h) => ({ pass: a.pass + h.pass, bot: a.bot + h.bot, stop: a.stop + h.stop }), { pass: 0, bot: 0, stop: 0 });
  const botVisits = d.bots ? sum(d.bots.hourly) : 0;
  // One line per caller (network + country), API calls and firewall blocks together.
  const groups = new Map();
  const add = (r, k, label, n) => {
    const key = `${r.org}|${r.country}`;
    const g = groups.get(key) || { org: r.org, country: r.country, n: 0, pass: 0, bot: 0, stop: 0, none: 0, ips: new Set(), paths: new Map(), uas: new Set(), crawler: false };
    g.n += n; g[k] += n; if (r.ip) g.ips.add(r.ip); g.uas.add(uaShort(r.ua));
    g.paths.set(r.path, (g.paths.get(r.path) || 0) + n);
    if (k === 'bot' || crawlerLike(r)) g.crawler = true;
    groups.set(key, g);
  };
  for (const r of api) add(r, kind(r), '', r.n);
  for (const r of fw) add(r, 'stop', '', r.n);
  const list = [...groups.values()].sort((a, c) => c.pass - a.pass || c.n - a.n);
  const robots = list.filter((g) => g.crawler && !g.pass), people = list.filter((g) => !robots.includes(g));
  const badge = (g) => [g.pass && `<span class="td-st pass">받아 감 ${nf(g.pass)}</span>`, g.stop && `<span class="td-st stop">막음 ${nf(g.stop)}</span>`, g.none && `<span class="td-st stop">없는 주소 ${nf(g.none)}</span>`, g.bot && `<span class="td-st bot">검색 로봇 ${nf(g.bot)}</span>`].filter(Boolean).join(' ');
  const paths = (g) => { const t = [...g.paths.entries()].sort((a, c) => c[1] - a[1]); return `${t.slice(0, 2).map(([pth]) => esc(apiName(pth) === '그 밖' ? pth : apiName(pth))).join(', ')}${t.length > 2 ? ` <span class="muted">외 ${nf(t.length - 2)}곳</span>` : ''}`; };
  const row = (g) => `<tr${g.pass ? ' class="td-warn"' : ''}><td class="num"><b>${nf(g.n)}</b></td><td>${badge(g)}</td><td>${esc(COUNTRY[g.country] || g.country)} · ${esc(g.org || '?')}<br><span class="muted">주소 ${nf(g.ips.size)}개${g.ips.size === 1 ? ` (${esc([...g.ips][0])})` : ''} · 프로그램 ${nf(g.uas.size)}가지</span></td><td>${paths(g)}</td></tr>`;
  const head = '<tr><th class="num">횟수</th><th>결과</th><th>누구</th><th>부른 것</th></tr>';
  // The chart: three lines by hour, the same as before but with the firewall's blocks inside "막음".
  const upto = d.isToday ? d.cutHour : 23, shown = hours.slice(0, upto + 1);
  const W = 720, H = 170, P = 36, bw = (W - P) / 24, base = H - 20;
  const max = Math.max(5, ...hours.map((h) => Math.max(h.pass, h.bot, h.stop))), ky = (v) => (v / max) * (H - 36), x = (i) => P + i * bw + bw / 2;
  const ticks = [0, 0.5, 1].map((f) => Math.round(max * f)).map((v) => `<text x="0" y="${base - ky(v) + 4}" class="td-ax">${nf(v)}</text><line x1="${P}" x2="${W}" y1="${base - ky(v)}" y2="${base - ky(v)}" class="td-grid"/>`).join('');
  const line = (key) => `<polyline class="td-api ${key}" points="${shown.map((h, i) => `${x(i)},${base - ky(h[key])}`).join(' ')}"/>${shown.map((h, i) => (h[key] ? `<circle cx="${x(i)}" cy="${base - ky(h[key])}" r="3" class="td-api-dot ${key}"/>` : '')).join('')}`;
  const hits = shown.map((h, i) => `<rect x="${P + i * bw}" y="0" width="${bw}" height="${H}" class="td-hit" data-tip="${tipLines([`${i}시`, `받아 감 ${nf(h.pass)} · 막음 ${nf(h.stop)} · 검색 로봇 ${nf(h.bot)}`])}"/>`).join('');
  const errs = [o?.error && `API 기록을 못 읽었어요: ${o.error}`, b?.firewall?.error && `방화벽 기록을 못 읽었어요: ${b.firewall.error}`].filter(Boolean).map((t) => `<p class="td-err">${esc(t)}</p>`).join('');
  const verdict = tot.pass ? `사이트 밖에서 데이터를 받아 간 곳이 ${nf(people.filter((g) => g.pass).length)}군데 있어요. 빨간 줄을 보세요.` : '사이트 밖에서 데이터를 받아 간 곳은 없어요.';
  return `<section class="panel td-guard"><h2>이상한 요청 <small class="muted">사이트 화면이 아닌 곳에서 온 요청</small></h2>
${errs}<p class="${tot.pass ? 'td-err' : 'td-ok'}"><b>${esc(verdict)}</b></p>
<div class="td-cards td-cards-sm">
<div class="td-card"><span>받아 감</span><b class="td-c-pass">${nf(tot.pass)}</b><small>열쇠 없이 데이터를 가져간 호출</small></div>
<div class="td-card"><span>막음</span><b>${nf(tot.stop)}</b><small>우리 서버·방화벽이 거절, 없는 주소 포함</small></div>
<div class="td-card"><span>검색 로봇</span><b class="td-c-bot">${nf(tot.bot)}</b><small>구글·애플·빙 등 확인된 로봇 (정상)</small></div>
<div class="td-card"><span>자동 접속 방문</span><b>${nf(botVisits)}</b><small>페이지를 연 봇 (방문 숫자에 포함)</small></div>
</div>
<svg viewBox="0 0 ${W} ${H}" class="td-chart" role="img" aria-label="시간대별 이상한 요청">${ticks}${line('bot')}${line('stop')}${line('pass')}${hits}${Array.from({ length: 12 }, (_, i) => i * 2).map((h) => `<text x="${P + h * bw + bw / 2}" y="${H - 4}" class="td-ax mid">${h}시</text>`).join('')}</svg>
<p class="td-legend"><span class="k api-pass"></span>받아 감 <span class="k api-stop"></span>막음 <span class="k api-bot"></span>검색 로봇</p>
${people.length ? `<h3 class="td-sub">확인할 곳</h3>${foldTable(head, people.map(row), 'data td-who-table td-blk-table')}` : ''}
${robots.length ? `<details class="td-more"><summary>검색 로봇 ${nf(robots.length)}곳 보기 (정상)</summary>${foldTable(head, robots.map(row), 'data td-who-table td-blk-table')}</details>` : ''}
${d.bots?.top?.length ? `<details class="td-more"><summary>페이지를 연 봇 보기</summary><ul class="td-botlist">${d.bots.top.filter((r) => r.visits > 0).slice(0, 10).map((r) => `<li><span>${esc(r.browser === 'ChromeHeadless' ? '화면 없는 크롬' : r.browser)} · ${esc(COUNTRY[r.country] || r.country)} · <code>${esc(r.path)}</code></span><b>${nf(r.visits)}</b></li>`).join('')}</ul></details>` : ''}
<p class="muted small">11월 26일 오전 8시 40분부터 열쇠 없는 API 호출은 모두 막아요. 사이트 화면, 열쇠를 쓰는 우리 빌드·수집기, 디스코드 로그인, 공유 카드는 세지 않아요. 내 인터넷 주소에서 온 ${nf(hidden)}번은 뺐어요. 방화벽 기록은 사흘쯤만 남아요.</p></section>`;
}

// Runs of the screen-reading tools over the last 7 days: what share read, and every way the others failed.
const TOOL_NAME = { exp: 'EXP 측정기', scan: '상점 스캔' };
const OUTCOME = { ok: '읽음', no_bar: '상태바를 못 찾음', read_fail: '숫자를 못 읽음', black: '검은 화면', share_error: '화면 공유 오류', first_rows: '상점 읽음', black_frame: '검은 화면', no_shop: '상점을 못 찾음', unsure_rows: '이름이 불확실', read_error: '읽기 오류', video_play: '영상 재생 실패', upload_fail: '올리기 실패', no_room: '방 번호를 못 읽음', no_channel: '채널을 못 읽음', no_location: '채널·방을 못 읽음' };
// What a run recorded about itself: how it read ("soft" = by best fit) or, for a failed EXP run, how much stayed unread.
const HOW = { exact: '또렷하게 읽음', soft: '흐린 숫자를 맞춰 읽음', nochannel: '채널 변경 창에서 선택된 채널을 못 읽음 — 채널을 직접 선택하거나 채널 변경 창을 열어 주세요', fmtitle: '미니맵의 자유시장 제목은 찾았지만 방 숫자를 못 읽음', nominimap: '미니맵에서 자유시장 제목을 못 찾음 (미니맵이 접혔거나 가려졌을 수 있음)' };
const howText = (r) => { if (r.outcome === 'no_channel' && ['nominimap', 'fmtitle'].includes(r.how)) return HOW.nochannel; const m = /^(small)?len(\d+)unread(\d+)$/.exec(r.how || ''); return m ? (m[1] ? '게임 창이 작아 글자가 너무 작음 (창을 키우라고 안내함)' : Number(m[2]) ? Number(m[3]) ? `글자 ${m[2]}개 중 ${m[3]}개 못 읽음` : `글자 ${m[2]}개만 읽음 — EXP·퍼센트 형식이 완성되지 않음` : '숫자 줄을 못 찾음') : HOW[r.how] || r.how || ''; };
// The status bar's gauges sit 108 game pixels apart, so their spacing on the shared picture says how large the game was drawn.
// EXP sends the gauge pitch (108 = 1x); Shop Scan sends its own capture scale x 108 (from 2026-11-27).
const drawn = (r) => (r.pitch > 0 ? `게임 화면 ${(r.pitch / 108).toFixed(2)}배` : '');
// When a group of runs happened, in Korean time: "11/26 14:32", or the first and last time when there were several.
const kst = (sec) => { const t = new Date(sec * 1000 + 9 * 3600000); return `${t.getUTCMonth() + 1}/${t.getUTCDate()} ${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`; };
const whenText = (r) => (!r.last ? '-' : r.n > 1 && r.first && kst(r.first) !== kst(r.last) ? `${kst(r.last)}<br><span class="muted">처음 ${kst(r.first)}</span>` : kst(r.last));
// Shop Scan runs per day: how many runs read a shop, out of all runs.
function scanLine(b, tot, days) {
  const all = tot('scan');
  if (!all) return '';
  const ok = tot('scan', (r) => r.outcome === 'first_rows');
  const daily = days.map((day) => { const n = tot('scan', (r) => r.day === day), k = tot('scan', (r) => r.day === day && r.outcome === 'first_rows'); return n ? `<li><span>${esc(day.slice(5))}</span><b>${nf(k)} / ${nf(n)}</b></li>` : ''; }).join('');
  return `<p>상점 스캔: ${nf(all)}번 중 ${nf(ok)}번 상점을 읽었어요 (${Math.round((ok / all) * 100)}%)</p><ul class="td-botlist">${daily}</ul>`;
}
function toolPanel(d) {
  const b = d.tools;
  if (!b) return '';
  if (b.error) return `<section class="panel"><h2>화면 읽는 도구 상태</h2><p class="td-err">기록을 못 읽었어요: ${esc(b.error)}</p></section>`;
  const tot = (tool, f = () => true) => b.days.filter((r) => r.tool === tool && f(r)).reduce((a, r) => a + r.n, 0);
  const all = tot('exp'), ok = tot('exp', (r) => r.outcome === 'ok'), rate = all ? Math.round((ok / all) * 100) : null;
  const days = [...new Set(b.days.map((r) => r.day))].sort();
  const daily = days.map((day) => { const n = tot('exp', (r) => r.day === day), k = tot('exp', (r) => r.day === day && r.outcome === 'ok'); return n ? `<li><span>${esc(day.slice(5))}</span><b>${nf(k)} / ${nf(n)} (${Math.round((k / n) * 100)}%)</b></li>` : ''; }).join('');
  const bad = b.why.filter((r) => r.tool !== 'exp_sync' && r.outcome !== 'ok' && r.outcome !== 'first_rows').sort((x, y) => (y.last || 0) - (x.last || 0));
  const rows = bad.map((r) => `<tr><td class="num"><b>${nf(r.n)}</b></td><td class="td-when">${whenText(r)}</td><td>${esc(TOOL_NAME[r.tool] || r.tool)}</td><td>${esc(OUTCOME[r.outcome] || r.outcome)}</td><td>${esc(r.size || '-')}<br><span class="muted">모니터 ${esc(r.screen)} · 배율 ${esc(r.dpr)}</span></td><td>${esc(r.os)} · ${esc(r.browser)}<br><span class="muted">${esc([r.surface, drawn(r), howText(r)].filter(Boolean).join(' · '))}</span></td></tr>`);
  return `<section class="panel"><h2>화면 읽는 도구 상태 <small class="muted">최근 7일</small></h2>
${all ? `<p class="${rate < 80 && all >= 5 ? 'td-err' : ''}">EXP 측정기: ${nf(all)}번 중 ${nf(ok)}번 읽었어요 (${rate}%)${rate < 80 && all >= 5 ? ' · 80%보다 낮아요. 아래 실패를 확인하세요.' : ''} · 레벨까지 읽은 것 ${nf(b.days.filter((r) => r.tool === 'exp').reduce((a, r) => a + r.lv, 0))}번</p><ul class="td-botlist">${daily}</ul>` : '<p class="muted">아직 EXP 측정 기록이 없어요. 11월 24일 밤부터 쌓여요.</p>'}
${scanLine(b, tot, days)}
${foldTable('<tr><th class="num">횟수</th><th>언제</th><th>도구</th><th>실패한 이유</th><th>공유한 화면</th><th>환경</th></tr>', rows)}
<p class="muted small">결과, 화면 크기, 브라우저만 남겨요. 화면이나 읽은 숫자, 닉네임은 남기지 않아요.</p></section>`;
}

function huntSyncPanel(d) {
  const b = d.tools;
  if (!b) return '';
  const title = '<h2>사냥 기록 전송 <small class="muted">최근 7일</small></h2>';
  if (b.error) return `<section class="panel">${title}<p class="td-err">전송 통계를 불러오지 못했어요.</p></section>`;
  const days = b.days.filter(r => r.tool === 'exp_sync');
  const total = days.reduce((n, r) => n + r.n, 0), ok = days.filter(r => r.outcome === 'ok').reduce((n, r) => n + r.n, 0);
  const names = { network: '연결 실패', timeout: '응답 시간 초과', http_4xx: '요청 거절', http_5xx: '서버 오류', rate_limit: '하루 전송 한도', bad_response: '저장 응답 오류' };
  const daily = [...new Set(days.map(r => r.day))].sort().map(day => {
    const rows = days.filter(r => r.day === day), all = rows.reduce((n, r) => n + r.n, 0), good = rows.filter(r => r.outcome === 'ok').reduce((n, r) => n + r.n, 0);
    return `<li><span>${esc(day.slice(5))}</span><b>성공 ${nf(good)} · 실패 ${nf(all - good)}</b></li>`;
  }).join('');
  const rows = b.why.filter(r => r.tool === 'exp_sync' && r.outcome !== 'ok').sort((a, b) => b.last - a.last).map(r => `<tr><td>${whenText(r)}</td><td>${esc(names[r.outcome] || r.outcome)}</td><td class="num">${nf(r.n)}</td><td>${esc(r.how?.startsWith('retry-') ? '재시도' : '첫 전송')} · ${esc(r.how?.split('-').at(-1) || '')}</td></tr>`);
  return `<section class="panel">${title}${total ? `<p>성공 ${nf(ok)} · 실패 ${nf(total - ok)} · 성공률 ${Math.round(ok / total * 100)}%</p><ul class="td-botlist">${daily}</ul>` : '<p class="muted">아직 전송 기록이 없어요.</p>'}
${foldTable('<tr><th>언제</th><th>실패 이유</th><th class="num">횟수</th><th>전송 · HTTP</th></tr>', rows)}
<p class="muted small">브라우저에서 도착한 전송 결과를 세어요. 재시도도 횟수에 포함돼요. 기록 수·이용자 수와는 달라요. 연결이 끊긴 동안에는 결과 보고도 누락돼요.</p></section>`;
}

// The last 7 days against the 7 before them, day by day (same weekday side by side). Today is still running, so its
// last-week partner is cut at the same clock time.
function weekChart(d, upto) {
  const days = d.daily;
  if (days.length < 14) return '';
  const cur = days.slice(7), prev = days.slice(0, 7);
  const today = (i) => d.isToday && i === 6;
  const prevVal = (i) => (today(i) ? upto(d.hourly.lastWeek) : prev[i].visits);
  const prevViews = (i) => (today(i) ? upto(d.hourly.lastWeek, 1) : prev[i].views);
  const W = 720, H = 200, P = 30, bw = (W - P) / 7;
  const max = Math.max(5, ...cur.map((x) => x.visits), ...prev.map((x, i) => prevVal(i)));
  const ky = (v) => (v / max) * (H - 54);
  const base = H - 32;
  const wd = (day) => '일월화수목금토'[new Date(`${day}T00:00:00Z`).getUTCDay()];
  const ticks = [0, 0.5, 1].map((f) => Math.round(max * f)).map((v) => `<text x="0" y="${base - ky(v) + 4}" class="td-ax">${v}</text><line x1="${P}" x2="${W}" y1="${base - ky(v)}" y2="${base - ky(v)}" class="td-grid"/>`).join('');
  const cols = cur.map((x, i) => {
    const pv = prevVal(i), x0 = P + i * bw;
    const ch = pv ? Math.round((x.visits / pv - 1) * 100) : null;
    const tip = tipLines([
      `${x.day} (${wd(x.day)})${today(i) ? ' · 진행 중' : ''}`,
      `방문 ${nf(x.visits)} · 페이지뷰 ${nf(x.views)}${x.visits ? ` · 방문당 ${(x.views / x.visits).toFixed(1)}쪽` : ''}`,
      `지난주 ${prev[i].day}${today(i) ? ' (같은 시각까지)' : ''}: 방문 ${nf(pv)} · 페이지뷰 ${nf(prevViews(i))}`,
      `방문 차이 ${diff(x.visits, pv).replace(/^ \(|\)$/g, '') || '–'}`
    ]);
    return `<rect x="${x0 + 6}" y="${base - ky(pv)}" width="${bw / 2 - 8}" height="${ky(pv)}" class="td-prev"/>
<rect x="${x0 + bw / 2 + 2}" y="${base - ky(x.visits)}" width="${bw / 2 - 8}" height="${ky(x.visits)}" class="td-cur${today(i) ? ' now' : ''}"/>
<text x="${x0 + bw / 2}" y="${H - 10}" class="td-ax mid">${x.day.slice(5).replace('-', '/')} ${wd(x.day)}</text>
<rect x="${x0}" y="0" width="${bw}" height="${H}" class="td-hit" data-tip="${tip}"/>`;
  }).join('');
  const sc = cur.reduce((a, x) => a + x.visits, 0), sp = prev.reduce((a, x, i) => a + prevVal(i), 0);
  const vc = cur.reduce((a, x) => a + x.views, 0), vp = prev.reduce((a, x, i) => a + prevViews(i), 0);
  return `<section class="panel"><h2>이번 7일과 지난 7일 <small class="muted">방문 ${nf(sc)} / ${nf(sp)} (${pct(sc, sp)}) · 페이지뷰 ${nf(vc)} / ${nf(vp)} (${pct(vc, vp)})</small></h2>
<svg viewBox="0 0 ${W} ${H}" class="td-chart" role="img" aria-label="최근 7일과 그 전 7일 요일별 방문">${ticks}${cols}</svg>
<p class="td-legend"><span class="k prev"></span>지난주 같은 요일 <span class="k day"></span>이번 주${d.isToday ? ' (오늘은 같은 시각까지)' : ''}</p></section>`;
}

// People and sessions counted the GA4 way by our own script (assets/analytics.js, from 2026-11-27): reloads and new tabs
// do not add anything, unlike Cloudflare's visits below. Yesterday and last week are cut at the same clock time.
function peoplePanel(d) {
  const p = d.people;
  if (!p) return '';
  if (p.error) return `<section class="panel"><h2>사람 수</h2><p class="td-err">불러오지 못했어요 (${esc(p.error)}).</p></section>`;
  if (p.empty || !p.today?.people) return `<section class="panel"><h2>사람 수 <small class="muted">GA와 같은 규칙</small></h2><p class="muted">아직 집계된 사람이 없어요. 11월 27일부터 세기 시작했어요.</p></section>`;
  const t = p.today, y = p.yesterday, w = p.lastWeek, when = d.isToday ? '같은 시각 어제' : '전날';
  const cmp = (a, b, c) => `${when} ${nf(b)}${b ? ` (${pct(a, b)})` : ''} · 지난주 같은 요일 ${nf(c)}${c ? ` (${pct(a, c)})` : ''}`;
  const groupedSources = new Map();
  for (const row of p.sources || []) groupedSources.set(row.source, (groupedSources.get(row.source) || 0) + Number(row.n || 0));
  const src = [...groupedSources].map(([source,n]) => ({source,n})).sort((a,b) => b.n-a.n).slice(0,8);
  // Real people (from 2026-12-08): ids that touched the page or opened a second page. Before that day there is no number.
  const hasReal = (t.real || 0) + (y.real || 0) + (w.real || 0) > 0;
  const realCards = hasReal ? `<div class="td-card"><span>진짜 사람</span><b>${nf(t.real)}</b><small>${cmp(t.real, y.real, w.real)} · 아래 '사람'의 ${t.people ? Math.round((t.real / t.people) * 100) : 0}%</small></div>
<div class="td-card"><span>진짜 처음 온 사람</span><b>${nf(t.realNew)}</b><small>${when} ${nf(y.realNew)} · 지난주 같은 요일 ${nf(w.realNew)}</small></div>
<div class="td-card"><span>진짜 한국 / 해외</span><b>${nf(t.realKr)} / ${nf(t.real - t.realKr)}</b><small>${when} ${nf(y.realKr)} / ${nf(y.real - y.realKr)}</small></div>`
    : '<div class="td-card"><span>진짜 사람</span><b>–</b><small>새 집계를 배포한 날부터 세요</small></div>';
  const days = (p.daily || []).slice(-14).reverse();
  const dayRows = days.map((r) => `<tr><td>${esc(r.day)}</td><td class="num"><b>${r.real ? nf(r.real) : '–'}</b></td><td class="num">${nf(r.people)}</td><td class="num">${r.real && r.people ? `${Math.round((r.real / r.people) * 100)}%` : '–'}</td><td class="num">${nf(r.sessions)}</td></tr>`);
  return `<section class="panel td-people"><h2>사람 수 <small class="muted">GA와 같은 규칙으로 직접 센 숫자 · 새로고침·새 탭은 안 늘어요</small></h2>
<div class="td-cards">
${realCards}
</div>
<h3 class="td-sub">예전 방식 <small class="muted">페이지를 연 브라우저는 모두 셈 · 12/5부터 스크래퍼가 섞여 부풀었어요</small></h3>
<div class="td-cards">
<div class="td-card"><span>사람</span><b>${nf(t.people)}</b><small>${cmp(t.people, y.people, w.people)}</small></div>
<div class="td-card"><span>세션</span><b>${nf(t.sessions)}</b><small>${cmp(t.sessions, y.sessions, w.sessions)} · 1명당 ${t.people ? (t.sessions / t.people).toFixed(1) : '–'}번</small></div>
<div class="td-card"><span>처음 온 사람</span><b>${nf(t.newPeople)}</b><small>오늘 사람의 ${t.people ? Math.round((t.newPeople / t.people) * 100) : 0}% · ${when} ${nf(y.newPeople)}</small></div>
<div class="td-card"><span>한국 / 해외 사람</span><b>${nf(t.kr)} / ${nf(t.people - t.kr)}</b><small>${when} ${nf(y.kr)} / ${nf(y.people - y.kr)}</small></div>
</div>
${dayRows.length ? `<details class="td-more"><summary>최근 14일 진짜 사람과 예전 방식 비교</summary>${foldTable('<tr><th>날짜</th><th class="num">진짜 사람</th><th class="num">예전 방식 사람</th><th class="num">진짜 비율</th><th class="num">세션(예전)</th></tr>', dayRows, 'data')}</details>` : ''}
${src.length ? `<h3 class="td-sub">세션이 들어온 경로</h3>${bars(src, { label: (s) => esc(SOURCE[s.source] || s.source), value: (s) => s.n, accent: true })}` : ''}
<p class="muted small">사람 = 이 브라우저에 남긴 익명 번호 하나 · 진짜 사람 = 그중 화면을 눌렀거나·스크롤했거나·마우스를 움직였거나·키를 쳤거나, 다른 페이지로 한 번 더 넘어간 사람 (페이지만 열고 아무것도 안 하는 스크래퍼는 빠져요) · 세션 = 30분 넘게 쉬었다 오면 1번 더 · 운영자 브라우저(?internal=1)와 자동 브라우저는 빼요</p></section>`;
}

// Bounce and pages per session by landing page, last 7 days (worker landingReport, from 2026-12-08). Only real sessions
// (input or a second page) count, so scrapers do not drown the bounce rate; "전체 세션" keeps the old count beside it.
function landingPanel(d) {
  const x = d.people?.landings;
  if (!x) return '';
  const title = '<h2>처음 들어온 페이지별 이탈 <small class="muted">최근 7일 · 진짜 사람 세션만</small></h2>';
  if (!x.total.sessions) return `<section class="panel">${title}<p class="muted">아직 기록이 없어요. 새 집계를 배포한 뒤부터 쌓여요.</p></section>`;
  const rate = (r) => (r.sessions ? `${Math.round((r.bounces / r.sessions) * 100)}%` : '–');
  const per = (r) => (r.sessions ? (r.pages / r.sessions).toFixed(1) : '–');
  const t = x.total;
  const pageRows = x.pages.filter((r) => r.sessions || r.all >= 5).map((r) => `<tr><td><code>${esc(r.page)}</code></td><td class="num"><b>${nf(r.sessions)}</b></td><td class="num">${rate(r)}</td><td class="num">${per(r)}</td><td class="num">${nf(r.all)}</td><td class="num">${r.all ? `${Math.min(100, Math.round((r.sessions / r.all) * 100))}%` : '–'}</td></tr>`);
  const srcRows = x.sources.map((r) => `<tr><td>${esc(SOURCE[r.source] || r.source)}</td><td class="num"><b>${nf(r.sessions)}</b></td><td class="num">${rate(r)}</td><td class="num">${per(r)}</td></tr>`);
  const bothRows = x.pageSources.map((r) => `<tr><td><code>${esc(r.page)}</code></td><td>${esc(SOURCE[r.source] || r.source)}</td><td class="num"><b>${nf(r.sessions)}</b></td><td class="num">${rate(r)}</td><td class="num">${per(r)}</td></tr>`);
  return `<section class="panel">${title}
<div class="td-cards">
<div class="td-card"><span>진짜 세션</span><b>${nf(t.sessions)}</b><small>같은 기간 전체 세션 ${nf(t.all)} (스크래퍼 포함)</small></div>
<div class="td-card"><span>한 페이지만 보고 나감</span><b>${rate(t)}</b><small>${nf(t.bounces)}세션</small></div>
<div class="td-card"><span>세션당 페이지</span><b>${per(t)}</b><small>한 세션에서 본 페이지 수 평균</small></div>
</div>
<h3 class="td-sub">처음 들어온 페이지</h3>
${foldTable('<tr><th>페이지</th><th class="num">진짜 세션</th><th class="num">한 페이지만</th><th class="num">세션당 페이지</th><th class="num">전체 세션</th><th class="num">진짜 비율</th></tr>', pageRows, 'data td-who-table')}
<h3 class="td-sub">들어온 경로</h3>
${foldTable('<tr><th>경로</th><th class="num">진짜 세션</th><th class="num">한 페이지만</th><th class="num">세션당 페이지</th></tr>', srcRows, 'data')}
${bothRows.length ? `<details class="td-more"><summary>페이지 × 경로 (많은 순 ${nf(bothRows.length)}줄)</summary>${foldTable('<tr><th>페이지</th><th>경로</th><th class="num">진짜 세션</th><th class="num">한 페이지만</th><th class="num">세션당 페이지</th></tr>', bothRows, 'data td-who-table')}</details>` : ''}
<p class="muted small">한 페이지만 = 진짜 사람인데 첫 페이지만 보고 나간 세션 · 세션당 페이지는 새로고침도 1쪽으로 세요 (최대 50) · 언어(/ko, /en)는 합쳐서 보여요 · 진짜 비율이 낮은 페이지는 스크래퍼가 많이 여는 곳이에요 · 배포 전 7일은 진짜 세션이 없어서 진짜 비율이 낮게 나와요</p></section>`;
}

// API and cron errors of the last 7 days (worker traffic.js errorReport, from 2026-11-27): one row per endpoint or job and
// status, newest first, with the newest error message, so a broken route is seen the same day.
const CRON_NAME = { 'market-top': '홈 시세 TOP', rank: '랭킹', news: '게임 공지', 'daily-rollups': '하루 요약 저장', 'daily-prune': '오래된 기록 정리', 'archive-listings': '매물 보관', 'reconcile-market': '시세 다시 계산', 'megaphone-stats': '확성기 통계', 'discord-price-board': '디스코드 시세판', 'discord-leaderboard': '디스코드 순위', 'scam-profiles': '사기 제보 프로필', 'shop-faces': '상점 주인 사진', 'discord-market': '디스코드 시세 요약', 'price-alerts': '가격 알림' };
const kstFull = (ms) => new Date(ms).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
function errorPanel(d) {
  const x = d.errors;
  if (!x) return '';
  const title = '<h2>API 오류 <small class="muted">최근 7일 · 서버 오류(5xx)와 실패한 자동 작업</small></h2>';
  if (x.error) return `<section class="panel">${title}<p class="td-err">기록을 못 읽었어요: ${esc(x.error)}</p></section>`;
  if (!x.rows.length) return `<section class="panel">${title}<p class="muted">최근 7일 동안 오류가 없어요. 11월 27일 밤부터 기록해요.</p></section>`;
  const recent = x.rows.filter((r) => Date.now() - r.last < 3600000);
  const today = x.rows.reduce((a, r) => a + r.today, 0), week = x.rows.reduce((a, r) => a + r.week, 0);
  const rows = x.rows.map((r) => {
    const where = r.kind === 'cron' ? `<b>${esc(CRON_NAME[r.path] || r.path)}</b><br><span class="muted">자동 작업 · ${esc(r.path)}</span>` : r.kind === 'heavy' ? `<b>무거운 쿼리</b> <span class="muted">(한 번에 80만 줄 넘게 읽음 · 터지기 전 경고)</span><br><code>${esc(r.path)}</code>` : `<code>${esc(r.path)}</code>`;
    const code = r.kind === 'heavy' ? `${nf(r.status)}줄` : r.kind === 'cron' || !r.status ? (/served the stored copy/.test(r.msg) ? '저장본으로 응답' : '실패') : r.status;
    const when = r.week > 1 && r.first !== r.last ? `${kstFull(r.last)}<br><span class="muted">처음 ${kstFull(r.first)}</span>` : kstFull(r.last);
    const hot = Date.now() - r.last < 3600000;
    return `<tr${hot ? ' class="td-hot"' : ''}><td>${where}</td><td class="num">${esc(code)}</td><td class="num"><b>${nf(r.today)}</b></td><td class="num">${nf(r.week)}</td><td class="td-when">${when}</td><td class="td-msg">${esc(r.msg || '-')}${r.kinds > 1 ? `<br><span class="muted">다른 내용 ${nf(r.kinds - 1)}가지 더</span>` : ''}</td></tr>`;
  });
  return `<section class="panel">${title}
<p class="${recent.length ? 'td-err' : ''}">오늘 ${nf(today)}번 · 7일 ${nf(week)}번${recent.length ? ` · 최근 1시간 안에 난 오류 ${nf(recent.length)}곳이 있어요` : ' · 최근 1시간 안에는 없어요'}</p>
${foldTable('<tr><th>엔드포인트 / 작업</th><th class="num">코드</th><th class="num">오늘</th><th class="num">7일</th><th>마지막</th><th>마지막 오류 내용</th></tr>', rows, 'data td-who-table td-err-table')}
<p class="muted small">4xx(잘못된 요청·차단)는 빼고 서버가 답을 못 한 경우만 세요. 오류 내용은 서버가 남긴 첫 줄이에요.</p></section>`;
}

function journeyPanel(d){
 const p=d.journey;if(!p)return '';
 if(p.error)return `<section class="panel"><h2>방문 → 알림 → 결제</h2><p>${esc(p.error)}</p></section>`;
 const s=p.stages||{},rate=(a,b)=>b?`${(100*(a||0)/b).toFixed(1)}%`:'—';
 const steps=[['sessions','방문 세션'],['market','아이템 상세'],['alert_start','알림 시작'],['login_start','로그인 시작'],['login_complete','로그인 완료'],['alert_saved','알림 저장'],['delivered','조건에 맞는 DM'],['pricing','요금표'],['checkout','결제 시작']];
 return `<section class="panel" id="journey-metrics"><h2>방문 → 알림 → 결제</h2><p class="muted">${esc(p.day)}에 시작한 세션 · 한국 시간 · 12월 1일 배포 이후부터 기록</p>
 <div class="td-plus-funnel">${steps.map(([key,label])=>`<div><span>${label}</span><strong>${nf(s[key])}</strong></div>`).join('')}</div>
 <div class="td-cards"><div class="td-card"><span>로그인 시작 → 완료</span><b>${rate(s.started_login,s.login_start)}</b><small>${nf(s.started_login)} / ${nf(s.login_start)} 세션</small></div><div class="td-card"><span>알림 시작 → 저장</span><b>${rate(s.started_saved,s.alert_start)}</b><small>${nf(s.started_saved)} / ${nf(s.alert_start)} 세션</small></div><div class="td-card"><span>저장 → 실제 매물 DM</span><b>${rate(s.saved_delivered,s.alert_saved)}</b><small>${nf(s.saved_delivered)} / ${nf(s.alert_saved)} 세션 · 이후 발송도 반영</small></div></div>
 <p class="muted small">각 단계는 한 세션에서 한 번만 세요. 이미 로그인한 사람은 로그인 단계를 건너뛰어요. 저장·발송·결제는 서버 결과이며, 등록 확인 DM은 실제 매물 DM에서 제외해요. 매물이 아직 없거나 DM을 막은 경우에도 미발송으로 남으므로 미발송 비율이 곧 오류율은 아니에요.</p>
 <div class="td-table-scroll"><table class="data"><thead><tr><th>유입 경로 / 매체</th><th>캠페인</th><th>세션</th><th>알림 저장</th><th>매물 DM</th><th>결제 시작</th><th>실결제</th></tr></thead><tbody>${p.sources.length?p.sources.map(r=>`<tr><td>${esc(r.source==='unknown'?'직접·앱·출처 미확인':r.source)} / ${esc(r.medium)}</td><td>${esc(r.campaign||'—')}</td><td>${nf(r.sessions)}</td><td>${nf(r.saved)}</td><td>${nf(r.delivered)}</td><td>${nf(r.checkout)}</td><td>${nf(r.paid)}</td></tr>`).join(''):'<tr><td colspan="7">아직 기록이 없어요. 이전 방문의 유입 경로는 소급해서 알 수 없어요.</td></tr>'}</tbody></table></div>
 <details><summary>공유용 추적 링크 만들기</summary><p>글을 올릴 때 아래 링크를 사용하세요. 새 방문 세션의 첫 유입 경로를 기록해요.</p><form data-campaign-form><label>연결 주소 <input name="destination" type="url" value="https://gms-hub.com/ko/tools/market/" required></label> <label>게시 위치 <select name="source"><option value="naver-blog">네이버 블로그</option><option value="tistory">티스토리</option><option value="reddit">Reddit</option><option value="discord">Discord</option><option value="youtube">YouTube</option><option value="x">X</option></select></label> <label>캠페인 이름 <input name="campaign" placeholder="market-dec01" pattern="[A-Za-z0-9][A-Za-z0-9_.-]{0,59}" required></label> <button class="btn" type="submit">링크 만들기</button><p data-campaign-status role="status"></p><input data-campaign-output aria-label="완성된 추적 링크" readonly hidden style="width:100%"></form></details>
 <p class="muted small">운영자·자동화 방문 제외 · 30분 무활동 뒤 새 세션 · 같은 브라우저 탭끼리 연결 · 브라우저 차단·전송 실패로 누락될 수 있어요. 클릭 단계는 브라우저에서 보내는 숫자예요. 실결제는 서버 승인된 운영 주문이며 환불된 주문도 최초 전환에 포함해요.</p></section>`;
}
document.addEventListener('submit',e=>{
 const form=e.target.closest('[data-campaign-form]');if(!form)return;e.preventDefault();
 const status=form.querySelector('[data-campaign-status]'),out=form.querySelector('[data-campaign-output]');out.hidden=true;
 try{
  const u=new URL(form.elements.destination.value),campaign=form.elements.campaign.value;
  if(u.origin!=='https://gms-hub.com'||!/^\/(ko|en|ja|zh)\//.test(u.pathname)||!/^[a-z0-9][a-z0-9_.-]{0,59}$/i.test(campaign))throw Error();
  // Destination parameters can contain login fragments or private owner settings: never copy those.
  u.hash='';for(const k of [...u.searchParams.keys()])if(!['item','id'].includes(k))u.searchParams.delete(k);
  u.searchParams.set('utm_source',form.elements.source.value);u.searchParams.set('utm_medium',['naver-blog','tistory'].includes(form.elements.source.value)?'blog':'social');u.searchParams.set('utm_campaign',campaign.toLowerCase());
  out.value=u.href;out.hidden=false;out.focus();out.select();status.textContent='링크를 복사해 게시글에 넣으세요.';
 }catch{status.textContent='GMS Hub의 공개 페이지 주소와 영문·숫자 캠페인 이름을 입력하세요.';}
});

function plusPanel(d){
 const p=d.plus;if(!p)return '';
 if(p.error)return `<section class="panel"><h2>Plus · 유입과 결제</h2><p>${esc(p.error)}</p></section>`;
 const s=p.stages||{},total=Number(s.sessions)||0,rate=(a,b)=>b?`${(100*a/b).toFixed(1)}%`:'—';
 const steps=[['impression','내 알림 카드 노출'],['click','Plus 링크 클릭'],['preview','급매 대시보드 방문'],['pricing','구독 페이지 방문'],['checkout','결제 시작']];
 const paid=p.sources.reduce((n,r)=>n+Number(r.paid),0),names={alerts:'내 알림',limit:'알림 한도 도달',comparison:'무료·Plus 비교표',hero:'대시보드 상단',locked_chart:'잠긴 차트',locked_deals:'잠긴 매물',navigation:'메뉴',market:'실시간 시세 카드',today:'오늘의 시세 카드',item:'아이템 시세 카드',home:'홈 카드',menu:'시세 메뉴',direct:'직접 / 기타'};
 const alertEntry=p.sources.find(r=>r.source==='alerts')||{click:0,impression:0};
 const money=['KRW','USD'].map(currency=>p.payments.find(r=>r.currency===currency)||{currency,gross:0,purchases:0,refunded:0,retained:0}).map(r=>`<div class="td-card"><span>${esc(r.currency)} 결제 총액 · 환불 전</span><b>${nf(r.gross)}</b><small>${nf(r.purchases)}건 · 환불 ${nf(r.refunded)}건 · 환불 건 제외 ${nf(r.retained)}</small></div>`).join('');
 return `<section class="panel td-plus" id="plus-metrics"><div class="td-plus-heading"><div><span class="plus-eyebrow">PLUS PERFORMANCE</span><h2>Plus · 유입과 결제</h2></div><span>${esc(p.day)} · 한국 시간</span></div>
 <div class="td-cards"><div class="td-card"><span>내 알림 Plus 클릭률</span><b>${rate(alertEntry.click,alertEntry.impression)}</b><small>클릭 ${nf(alertEntry.click)} / 노출 ${nf(alertEntry.impression)} 세션</small></div><div class="td-card"><span>Plus 유입 세션</span><b>${nf(total)}</b><small>30분 안에 이어진 같은 브라우저 활동은 한 세션</small></div><div class="td-card"><span>구독 페이지 → 결제 시작</span><b>${rate(s.checkout,s.pricing)}</b><small>${nf(s.checkout)} / ${nf(s.pricing)} 세션</small></div><div class="td-card"><span>실결제까지 연결된 유입</span><b>${nf(paid)}</b><small>유입 세션 대비 ${rate(paid,total)} · 서버 확인</small></div><div class="td-card"><span>현재 Plus 이용자</span><b>${nf(p.active)}</b><small>실결제 · 유효 기간이 남은 계정</small></div>${money}</div>
 <div class="td-plus-funnel">${steps.map(([key,label])=>`<div><span>${label}</span><strong>${nf(s[key])}</strong><div><i style="width:${total?Math.min(100,100*(s[key]||0)/total):0}%"></i></div><small>유입 세션 중 ${rate(s[key],total)}</small></div>`).join('')}</div>
 <p class="muted small">각 단계에 도달한 세션 수예요. 구독 페이지로 바로 들어온 방문도 포함돼 단계별 숫자가 순서대로 줄지는 않아요. 실결제 전환은 이 날짜에 유입된 세션과 연결된 주문으로 계산해요. 결제 총액은 이 날짜에 승인된 주문 기준이며 통화를 합산하지 않아요.</p>
 <div class="td-grid2"><div><h3>처음 Plus로 들어온 위치</h3><div class="td-table-scroll"><table class="data"><thead><tr><th>위치</th><th>유입</th><th>요금표</th><th>결제 시작</th><th>실결제</th></tr></thead><tbody>${p.sources.length?p.sources.map(r=>`<tr><td>${esc(names[r.source]||r.source)}</td><td>${nf(r.sessions)}</td><td>${nf(r.pricing)}</td><td>${nf(r.checkout)}</td><td>${nf(r.paid)}</td></tr>`).join(''):'<tr><td colspan="5">아직 기록이 없어요.</td></tr>'}</tbody></table></div></div>
 <div><h3>알림 수요 · 이용 행동</h3><p>알림 10개 이상 등록한 계정 <b>${nf(p.usage?.atFreeLimit)}</b>명 · 10개 초과 <b>${nf(p.usage?.aboveFreeLimit)}</b>명</p><p>비교표 확인 <b>${nf(s.compare)}</b> · 한도 도달 <b>${nf(s.limit_hit)}</b> · 상점 열기 <b>${nf(s.shop)}</b> · 결제 오류 <b>${nf(s.error)}</b> 세션</p><p class="muted small">계정 수는 현재 상태예요. 브라우저 행동은 운영자·자동화 방문을 제외하며, 차단 도구나 조작의 영향을 받을 수 있어요. 결제 완료·매출은 브라우저 이벤트로 만들 수 없어요. 테스트 주문은 모든 실결제 숫자에서 제외해요.</p></div></div>
 <details><summary>결제 수단·기기·언어와 최근 14일</summary><div class="td-table-scroll"><table class="data"><thead><tr><th>결제 수단</th><th>주문 생성</th><th>승인</th><th>대기</th><th>환불</th></tr></thead><tbody>${(p.methods||[]).map(r=>`<tr><td>${esc(r.method)}</td><td>${nf(r.orders)}</td><td>${nf(r.paid)}</td><td>${nf(r.pending)}</td><td>${nf(r.refunded)}</td></tr>`).join('')}</tbody></table></div><div class="td-table-scroll"><table class="data"><thead><tr><th>기기 / 언어</th><th>유입</th><th>요금표</th><th>결제 시작</th></tr></thead><tbody>${p.devices.map(r=>`<tr><td>${esc(r.device)} / ${esc(r.lang)}</td><td>${nf(r.sessions)}</td><td>${nf(r.pricing)}</td><td>${nf(r.checkout)}</td></tr>`).join('')}</tbody></table><table class="data"><thead><tr><th>날짜</th><th>유입</th><th>미리보기</th><th>요금표</th><th>결제 시작</th></tr></thead><tbody>${p.daily.map(r=>`<tr><td>${esc(r.day)}</td><td>${nf(r.sessions)}</td><td>${nf(r.preview)}</td><td>${nf(r.pricing)}</td><td>${nf(r.checkout)}</td></tr>`).join('')}</tbody></table></div></details></section>`;
}


// AI 질문 (owner 2026-12-15 "ai 검색 얼마나 썼는지 어떤 검색어로 썼는지"): counts, kinds, every question of the day.
const ASK_KIND = { price: '시세', gear: '장비 추천', item: '아이템 정보', monster: '몬스터', quest: '퀘스트', training: '사냥터', skill: '스킬트리', page: '페이지 안내', other: '잡담·기타', '-': '읽기 실패' };
const ASK_RESULT = { ok: '답함', item: '못 찾음', quota: '횟수 초과', busy: 'AI 응답 없음', none: '실패', off: '꺼짐', empty: '빈 질문' };
function askPanel(d){
 const z=(v)=>nf(Number(v)||0);
 const a=d.ask;if(!a)return '';
 const head=`<div class="td-plus-heading"><div><span class="plus-eyebrow">AI QUESTIONS</span><h2>AI 질문 · 사용량과 질문</h2></div><span>${esc(a.day||'')} · 한국 시간</span></div>`;
 if(a.error)return `<section class="panel td-ask">${head}<p>${esc(a.error)}</p></section>`;
 if(a.empty)return `<section class="panel td-ask">${head}<p class="muted">아직 기록된 질문이 없어요.</p></section>`;
 const s=a.totals||{},kind=(k)=>ASK_KIND[k||'-']||k,res=(r)=>ASK_RESULT[r]||r;
 const cards=`<div class="td-cards"><div class="td-card"><span>질문</span><b>${z(s.n)}</b><small>이어서 물은 것 ${z(s.follows)} · 같은 질문 반복 ${z(s.repeats)}</small></div>
 <div class="td-card"><span>질문한 사람</span><b>${z(s.people)}</b><small>사장님 빼고 ${z(s.otherPeople)}명 · 질문 ${z(s.others)}개</small></div>
 <div class="td-card"><span>못 찾음·실패</span><b>${z(s.failed)}</b><small>횟수 초과 ${z(s.quota)}번</small></div>
 <div class="td-card"><span>평균 응답 시간</span><b>${s.ms?(s.ms/1000).toFixed(1)+'초':'—'}</b><small>질문을 받고 답을 만들기까지</small></div></div>`;
 const intents=`<table class="data"><thead><tr><th>질문 종류</th><th>질문</th><th>답함</th></tr></thead><tbody>${(a.byIntent||[]).map(r=>`<tr><td>${esc(kind(r.intent))}</td><td>${z(r.n)}</td><td>${z(r.ok)}</td></tr>`).join('')||'<tr><td colspan="3" class="muted">없음</td></tr>'}</tbody></table>`;
 const daily=`<table class="data"><thead><tr><th>날짜</th><th>질문</th><th>사람</th><th>사장님 제외</th><th>실패</th></tr></thead><tbody>${(a.daily||[]).map(r=>`<tr><td>${esc(r.day)}</td><td>${z(r.n)}</td><td>${z(r.people)}</td><td>${z(r.others)}</td><td>${z(r.failed)}</td></tr>`).join('')||'<tr><td colspan="5" class="muted">없음</td></tr>'}</tbody></table>`;
 const rows=(a.rows||[]).map(r=>`<tr class="${r.result!=='ok'?'td-ask-bad':''}"><td>${esc(new Date(r.at).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Seoul'}))}</td><td>${r.owner?'<b>사장님</b>':esc(r.name||'회원')}</td><td class="td-ask-q">${r.follow?'<small>↳ 이어서</small> ':''}${esc(r.q)}${r.repeat?' <small>(반복)</small>':''}</td><td>${esc(kind(r.intent))}</td><td>${esc(res(r.result))}</td><td class="td-ask-a">${esc(r.answer||'')}</td></tr>`).join('');
 return `<section class="panel td-ask" id="ask-metrics">${head}${cards}
 <div class="td-grid2"><div><h3>질문 종류</h3><div class="td-table-scroll">${intents}</div></div><div><h3>최근 14일</h3><div class="td-table-scroll">${daily}</div></div></div>
 <h3>이날 질문 전체 <small class="muted">최근 200개 · 못 찾음·실패는 빨갛게</small></h3>
 <div class="td-table-scroll"><table class="data td-ask-table"><thead><tr><th>시각</th><th>누가</th><th>질문</th><th>종류</th><th>결과</th><th>답 첫 줄</th></tr></thead><tbody>${rows||'<tr><td colspan="6" class="muted">이날 질문이 없어요.</td></tr>'}</tbody></table></div></section>`;
}

function render() {
  const key = store.get();
  if (!key) {
    root.innerHTML = `<section class="panel td-login"><h1>트래픽</h1><p>운영자 키를 넣으면 이 브라우저에만 저장돼요.</p>
<form id="td-key"><input type="password" name="k" placeholder="운영자 키" autocomplete="off" required> <button class="btn">열기</button></form></section>`;
    root.querySelector('#td-key').addEventListener('submit', (e) => { e.preventDefault(); store.set(e.target.k.value.trim()); load(); });
    return;
  }
  const d = state.data;
  const head = `<div class="td-head"><h1>트래픽</h1><div class="td-tools"><input type="date" id="td-day" value="${esc(state.day || d?.day || '')}" max="${esc(d?.today || '')}">
<button class="btn ghost small-btn" id="td-reload"${state.loading ? ' disabled' : ''}>${state.loading ? '<span class="td-spin sm" aria-hidden="true"></span>불러오는 중' : '새로고침'}</button><button class="btn ghost small-btn" id="td-out">키 지우기</button></div></div>`;
  if (state.error) { root.innerHTML = `${head}<p class="td-err">${esc(state.error)}</p>`; bind(); return; }
  if (!d) { root.innerHTML = `${head}<div class="td-loading"><span class="td-spin" aria-hidden="true"></span><span>통계를 불러오는 중이에요… 처음엔 10초쯤 걸려요</span></div>
<div class="td-cards">${'<div class="td-card td-skel"></div>'.repeat(4)}</div><div class="panel td-skel tall"></div><div class="panel td-skel"></div>`; bind(); return; }
  // Yesterday and last week are whole days; cut them at today's clock time (the current hour by its elapsed minutes).
  const upto = (h, i = 0) => (d.isToday ? h.slice(0, d.cutHour).reduce((a, r) => a + r[i], 0) + Math.round((h[d.cutHour]?.[i] || 0) * (d.cutMinute / 60)) : sum(h, i));
  const v0 = sum(d.hourly.day), v1 = upto(d.hourly.yesterday), v7 = upto(d.hourly.lastWeek);
  const p0 = sum(d.hourly.day, 1), p1 = upto(d.hourly.yesterday, 1);
  const kr = d.countries.find((c) => c.country === 'KR')?.visits || 0, abroad = d.countries.reduce((a, c) => a + c.visits, 0) - kr;
  const cutNote = d.isToday ? `오늘 ${d.cutHour}시 ${d.cutMinute}분까지 · 어제·지난주도 같은 시각까지 잘라 비교` : '하루 전체';
  const live = d.live ? `<div class="td-card"><span>지금 열린 페이지</span><b id="td-live-now">${nf(d.live.now)}</b><small>지금 이 순간 사이트를 열어 둔 탭 수</small></div><div class="td-card"><span>최대 동시 접속</span><b>${nf(d.live.peak)}</b><small>${esc(new Date(d.live.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))} · 기록은 11/15 밤 9시 25분부터</small></div>` : '';
  root.innerHTML = `${head}
<div class="td-body${state.loading ? ' busy' : ''}">
<p class="muted small">${esc(cutNote)} · ${esc(new Date(d.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }))} 기준</p>
${peoplePanel(d)}
${askPanel(d)}
${sec('landing', '처음 들어온 페이지별 이탈', landingPanel(d))}
${sec('journey', '방문 → 알림 → 결제', journeyPanel(d))}
${sec('plus', 'Plus · 유입과 결제', plusPanel(d))}
<h2 class="td-part">Cloudflare 방문 <small class="muted">표본 추정값 · 새로고침과 주소를 직접 친 새 탭도 방문 1번</small></h2>
<div class="td-cards">
<div class="td-card"><span>방문</span><b>${nf(v0)}</b><small>${d.isToday ? '같은 시각 어제' : '전날'} ${nf(v1)} (${pct(v0, v1)}) · 지난주 같은 요일 ${nf(v7)} (${pct(v0, v7)})</small></div>
<div class="td-card"><span>페이지뷰</span><b>${nf(p0)}</b><small>${d.isToday ? '같은 시각 어제' : '전날'} ${nf(p1)} (${pct(p0, p1)}) · 방문당 ${v0 ? (p0 / v0).toFixed(1) : '–'}쪽</small></div>
<div class="td-card"><span>한국 / 해외 방문</span><b>${nf(kr)} / ${nf(abroad)}</b><small>해외 ${v0 ? Math.round((abroad / (kr + abroad || 1)) * 100) : 0}%</small></div>
${live}

</div>
${sec('who', '지금 접속 중 (누가 어떤 페이지)', `<div id="td-who">${whoHtml(d.live)}</div>`)}
<section class="panel"><h2>시간대별 방문</h2>${hourChart(d)}</section>
${sec('cf-more', '한국·해외, 주간, 나라, 경로, 페이지, 기기', `<section class="panel"><h2>한국과 해외, 시간대별</h2>${koreaChart(d)}</section>
${weekChart(d, upto)}
<div class="td-grid2">
<section class="panel"><h2>나라별 방문</h2>${bars(d.countries.slice(0, 12), { label: (c) => esc(COUNTRY[c.country] || c.country), value: (c) => c.visits })}</section>
<section class="panel"><h2>들어온 경로</h2>${bars(d.sources.slice(0, 12), { label: (s) => esc(SOURCE[s.source] || s.source), value: (s) => s.visits, accent: true })}
<p class="muted small">앱(카톡·디스코드) 안에서 누른 링크와 아카라이브 링크는 출처가 남지 않아 '직접'으로 잡혀요.</p></section>
</div>
<div class="td-grid2">
<section class="panel"><h2>많이 본 페이지 <small class="muted">페이지뷰 · 언어 합산</small></h2>${bars(d.pages.slice(0, 15), { label: (p) => `${esc(pageName(p.page))}<small> ${Object.entries(p.langs).sort((a, b) => b[1] - a[1]).map(([l, n]) => `${l} ${nf(n)}`).join(' · ')}</small>`, value: (p) => p.views })}</section>
<section class="panel"><h2>처음 들어온 페이지 <small class="muted">방문</small></h2>${bars(d.landings.slice(0, 15), { label: (p) => `${esc(pageName(p.path.replace(/^\/(ko|en|zh|ja)(?=\/)/, '')))}<small> ${esc((p.path.match(/^\/(ko|en|zh|ja)\//) || [, ''])[1])}</small>`, value: (p) => p.landings, accent: true })}</section>
</div>
<section class="panel"><h2>기기</h2>${bars(d.devices, { label: (x) => esc({ desktop: 'PC', mobile: '모바일', tablet: '태블릿' }[x.device] || x.device), value: (x) => x.visits })}</section>`)}
${sec('server', '서버 상태', errorPanel(d))}
${sec('guard', '요청 지키기', guardPanel(d))}
${sec('tools', '화면 읽는 도구', `${toolPanel(d)}${huntSyncPanel(d)}`)}
</div>`;
  foldAll(root);
  root.querySelectorAll('details.td-sec').forEach((x) => x.addEventListener('toggle', () => {
    try { const s = new Set(JSON.parse(localStorage.getItem('td-open') || '[]')); x.open ? s.add(x.dataset.sec) : s.delete(x.dataset.sec); localStorage.setItem('td-open', JSON.stringify([...s])); } catch {}
    foldAll(x);
  }));
  bind();
}

function bind() {
  root.querySelector('#td-reload')?.addEventListener('click', () => load());
  root.querySelector('#td-out')?.addEventListener('click', () => { store.set(''); state = { day: '', data: null }; render(); });
  root.querySelector('#td-day')?.addEventListener('change', (e) => { state.day = e.target.value; load(); });
}

async function load() {
  state.loading = true; state.error = ''; render();
  try {
    const r = await fetch(`${cfg.api}/internal/traffic`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: store.get(), day: state.day || undefined }) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 403) { store.set(''); state.error = '키가 맞지 않아요.'; }
    else if (!r.ok) state.error = j.error === 'analytics token not set' ? '서버에 Cloudflare 통계 읽기 토큰이 아직 없어요.' : `불러오지 못했어요 (${j.error || r.status}).`;
    else {
      state.data = j;
      // Cloudflare sometimes answers from a rough sample; ask again quietly a little later (at most three times).
      if (j.coarse && (state.retries = (state.retries || 0) + 1) <= 3) setTimeout(load, 15000);
      else if (!j.coarse) state.retries = 0;
    }
  } catch (e) { state.error = '불러오지 못했어요.'; }
  state.loading = false; render();
}

// Who holds how many tabs right now (owner, 2026-11-18): one row per holder from the live room, refreshed every 15 seconds.
// A holder is one address + browser; "응답 중" are tabs whose page pinged within 150 seconds.
function whoHtml(live) {
  if (!live?.who?.length) return '';
  const rows = live.who.map((g) => ({ ...g, alive: (g.quietSec || []).filter((q) => q <= 150).length }));
  const known = rows.filter((g) => g.who !== 'before-log');
  const people = live.people ?? known.length, tabs = rows.reduce((a, g) => a + g.tabs, 0), aliveTabs = live.silent != null ? live.now - live.silent : rows.reduce((a, g) => a + g.alive, 0);
  const many = known.filter((g) => g.tabs >= 3);
  // Tabs by page language across everyone (tabs opened before the language was recorded are left out).
  const byLang = {};
  for (const g of rows) for (const m of Object.values(g.langs || {})) for (const [l, n] of Object.entries(m)) if (l) byLang[l] = (byLang[l] || 0) + n;
  const LANG_KO = { ko: '한국어', en: '영어', zh: '중국어', ja: '일본어' };
  const langSum = Object.entries(byLang).sort((a, b) => b[1] - a[1]).map(([l, n]) => `${LANG_KO[l] || l} 페이지 <b>${nf(n)}</b>`).join(' · ');
  const tr = (g) => {
    // Each page carries the language it was opened in: "실시간 시세 ko ×2 · en".
    const langTags = (pg) => Object.entries(g.langs?.[pg] || {}).filter(([l]) => l).sort((a, b) => b[1] - a[1])
      .map(([l, n]) => `<span class="td-lang td-lang-${esc(l)}">${esc(l)}${n > 1 ? ` ×${n}` : ''}</span>`).join('');
    const pages = Object.entries(g.pages || {}).sort((a, b) => b[1] - a[1]).map(([pg, n]) => {
      const tags = langTags(pg);
      return `<span class="td-who-page">${esc(pageName(pg))}${tags ? ` ${tags}` : n > 1 ? ` ×${n}` : ''}</span>`;
    }).join(', ');
    const whoLabel = g.who === 'before-log' ? '기록 없는 연결 (서버 배포 전부터 열려 있던 탭)' : `${esc(COUNTRY[g.country] || g.country || '?')} · ${esc(g.org || '?')}`;
    return `<tr${g.tabs >= 5 ? ' class="td-who-many"' : ''}><td class="num"><b>${nf(g.tabs)}</b></td><td class="num">${nf(g.alive)}</td><td>${whoLabel}</td><td>${esc(g.ua || '')}</td><td>${pages}</td><td class="num">${g.oldestMin != null ? `${nf(g.oldestMin)}분` : ''}</td></tr>`;
  };
  return `<section class="panel td-who"><h2>지금 접속 중 <small class="muted">15초마다 새로 읽어요</small></h2>
<p class="td-who-sum">열린 탭 <b>${nf(live.now)}</b>개 · 사람 <b>${nf(people)}</b>명${people ? ` · 한 사람당 평균 <b>${((live.now - (rows.find((g) => g.who === 'before-log')?.tabs || 0)) / people).toFixed(1)}</b>개` : ''} · 지금 응답 중인 탭 <b>${nf(aliveTabs)}</b>개 · 응답 없는 연결 ${nf(live.silent || 0)}개${many.length ? ` · 3개 이상 연 사람 ${nf(many.length)}명 (합 ${nf(many.reduce((a, g) => a + g.tabs, 0))}개)` : ''}${langSum ? `<br>${langSum}` : ''}</p>
${live.pages?.length ? `<h3 class="td-sub">페이지별 탭</h3><ul class="td-chips">${live.pages.map(([pg, n]) => `<li><span>${esc(pageName(pg))}</span><b>${nf(n)}</b></li>`).join('')}</ul>` : ''}
<h3 class="td-sub">사람별 탭</h3>
${foldTable('<tr><th scope="col">탭</th><th scope="col">응답 중</th><th scope="col">어디서</th><th scope="col">브라우저</th><th scope="col">열어 둔 페이지</th><th scope="col">열린 지</th></tr>', rows.map(tr))}
<p class="muted small">같은 주소·같은 브라우저를 한 사람으로 묶었어요. 주소는 저장하지 않고 연결돼 있는 동안만 구분값으로 써요. 많이 연 순서로 40명까지 보여요.</p></section>`;
}
async function loadLive() {
  if (!store.get() || state.day || !state.data || document.visibilityState !== 'visible') return;
  try {
    const r = await fetch(`${cfg.api}/internal/traffic`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: store.get(), live: true }) });
    if (!r.ok) return;
    const j = await r.json();
    if (!j.live) return;
    state.data.live = j.live;
    const box = root.querySelector('#td-who');
    if (box) {
      // Lists the owner opened stay open across the 15-second refresh.
      const open = [...box.querySelectorAll('[data-folded]')].map((l) => !l.classList.contains('td-shut'));
      box.innerHTML = whoHtml(j.live);
      foldAll(box);
      box.querySelectorAll('[data-folded]').forEach((l, i) => { if (open[i]) l._unfold?.(); });
    }
    const n = root.querySelector('#td-live-now');
    if (n) n.textContent = nf(j.live.now);
  } catch (e) {}
}
setInterval(loadLive, 15000);

// One floating box for every [data-tip] (chart columns, day rows); follows the pointer, stays inside the window.
const tip = document.createElement('div');
tip.className = 'td-tip';
tip.hidden = true;
document.body.append(tip);
root.addEventListener('pointermove', (e) => {
  const el = e.target.closest?.('[data-tip]');
  if (!el) { tip.hidden = true; return; }
  tip.textContent = el.getAttribute('data-tip');
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  const x = Math.min(e.clientX + 14, innerWidth - r.width - 8), y = e.clientY + 16 + r.height > innerHeight ? e.clientY - r.height - 12 : e.clientY + 16;
  tip.style.transform = `translate(${Math.max(8, x)}px, ${y}px)`;
});
root.addEventListener('pointerleave', () => { tip.hidden = true; });

render();
if (store.get()) load();
setInterval(() => { if (store.get() && !state.day && document.visibilityState === 'visible') load(); }, 5 * 60000);
