// /population/ ("글클메 망함? 인구수·동접"): draws the answer line, the number tiles and the trend lines from the worker's
// 'population' snapshot (worker/src/population.js). The build draws it from data/population-snapshot.json so the page has
// real numbers without JavaScript; assets/population.js draws it again from /population when the stored copy is newer.
const nf = (n) => new Intl.NumberFormat('en-US').format(Math.round(n));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const short = (n) => (n >= 10000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k` : nf(n));

// Megaphone days: the first stored day and any day under half the median are partial (the counter started or stopped
// mid-day), so they stay out of the trend.
export function fullMegaDays(days) {
  const rows = days.filter((d) => d.senders != null);
  if (!rows.length) return [];
  const sorted = rows.map((d) => d.senders).sort((a, b) => a - b), mid = sorted[Math.floor(sorted.length / 2)];
  return rows.filter((d, i) => i > 0 && d.senders >= mid * 0.5);
}

// Everything the answer line needs, from the snapshot alone.
export function populationFacts(data) {
  const days = data?.days || [];
  const mega = fullMegaDays(days);
  const last7 = mega.slice(-7), prev7 = mega.slice(-14, -7);
  const sendersNow = avg(last7.map((d) => d.senders));
  const sendersBefore = prev7.length >= 3 ? avg(prev7.map((d) => d.senders)) : null;
  const change = sendersNow && sendersBefore ? sendersNow / sendersBefore - 1 : null;
  const chars = days.filter((d) => d.chars != null);
  const lastC = chars.at(-1), weekAgo = [...chars].reverse().find((d) => Date.parse(d.day) <= Date.parse(lastC?.day) - 7 * 86400000) || chars[0];
  const span = lastC && weekAgo && lastC !== weekAgo ? (Date.parse(lastC.day) - Date.parse(weekAgo.day)) / 86400000 : 0;
  const newPerDay = span ? (lastC.chars - weekAgo.chars) / span : null;
  const trend = change == null ? 'steady' : change >= 0.1 ? 'up' : change <= -0.1 ? 'down' : 'steady';
  return { sendersNow, change, newPerDay, trend, megaDays: mega.length };
}

// Busiest and quietest hour of the day on average, in the reader's clock (offset hours from UTC).
export function busyHours(hours, offset) {
  const by = Array.from({ length: 24 }, () => []);
  for (const h of hours || []) if (h.msgs != null) by[(Number(h.h.slice(11, 13)) + offset + 24) % 24].push(h.msgs);
  const means = by.map((xs, i) => [i, avg(xs)]).filter(([, v]) => v != null);
  if (means.length < 12) return null;
  const sorted = [...means].sort((a, b) => b[1] - a[1]);
  return { peak: sorted[0], low: sorted.at(-1), means };
}

// One series, one axis from zero, a 2px line, a marker and a value on the last point, a native tooltip on every point.
function lineChart({ pts, label, fmt = nf, xLabel = (p) => p[0] }) {
  if (pts.length < 2) return '';
  const W = 600, H = 230, L = 62, R = 16, T = 26, B = 36;
  const hi = Math.max(...pts.map((p) => p[1])) * 1.12 || 1;
  const step = 10 ** Math.floor(Math.log10(hi / 3)), tick = Math.ceil(hi / 3 / step) * step;
  const top = tick * 3;
  const X = (i) => L + (i * (W - L - R)) / (pts.length - 1), Y = (v) => T + (1 - v / top) * (H - T - B);
  const grid = [0, 1, 2, 3].map((k) => `<line x1="${L}" x2="${W - R}" y1="${Y(k * tick).toFixed(1)}" y2="${Y(k * tick).toFixed(1)}"/><text class="pop-y" x="${L - 6}" y="${(Y(k * tick) + 4).toFixed(1)}" text-anchor="end">${short(k * tick)}</text>`).join('');
  const ticks = [...new Set([0, Math.round((pts.length - 1) / 2), pts.length - 1])].map((i) => `<text class="pop-x" x="${X(i).toFixed(1)}" y="${H - 10}" text-anchor="${i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}">${esc(xLabel(pts[i]))}</text>`).join('');
  const line = `<polyline points="${pts.map((p, i) => `${X(i).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ')}"/>`;
  const hits = pts.map((p, i) => `<circle class="pop-hit" cx="${X(i).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="9"><title>${esc(xLabel(p))}: ${esc(fmt(p[1]))}</title></circle>`).join('');
  const last = pts.at(-1), lx = X(pts.length - 1), ly = Y(last[1]);
  return `<svg class="pop-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}"><g class="pop-grid">${grid}</g><g class="pop-line">${line}</g><circle class="pop-dot" cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="4.5"/><text class="pop-val" x="${(lx - 8).toFixed(1)}" y="${(ly - 10).toFixed(1)}" text-anchor="end">${esc(fmt(last[1]))}</text>${ticks}${hits}</svg>`;
}

const md = (day) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;

export function populationView(data, lang) {
  const ko = lang === 'ko';
  const t = (k, e) => (ko ? k : e);
  if (!data?.days?.length) return `<p class="panel">${t('숫자를 불러오지 못했어요. 잠시 뒤에 다시 열어 주세요.', 'The numbers did not load. Open the page again in a moment.')}</p>`;
  const f = populationFacts(data);
  const n = data.now || {};
  const offset = ko ? 9 : 0, zone = ko ? '한국 시간' : 'UTC';
  const busy = busyHours(data.hours, offset);
  const hourName = (h) => (ko ? `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시` : `${String(h).padStart(2, '0')}:00 UTC`);
  const pct = f.change == null ? '' : `${Math.abs(Math.round(f.change * 100))}%`;

  // The answer line, worded by what the last week did.
  const sNow = f.sendersNow ? nf(Math.round(f.sendersNow / 100) * 100) : null;
  const perDay = f.newPerDay > 0 ? nf(Math.round(f.newPerDay / 100) * 100) : null;
  const answer = ko
    ? (f.trend === 'down'
      ? `지금 글클메는 사람이 줄고 있어요. 하루에 확성기를 외치는 사람이 지난주보다 ${pct} 적은 ${sNow}명이에요.${perDay ? ` 그래도 캐릭터는 하루 ${perDay}개씩 새로 생겨요.` : ''}`
      : `지금 글클메는 망하지 않았어요. 하루에 확성기를 외치는 사람이 ${sNow ? `${sNow}명 안팎으로 ` : ''}${f.trend === 'up' ? `지난주보다 ${pct} 늘었고` : '꾸준하고'}${perDay ? `, 캐릭터는 하루 ${perDay}개씩 늘고 있어요.` : '요.'}`)
    : (f.trend === 'down'
      ? `Classic World is shrinking right now: about ${sNow} players a day send megaphones, ${pct} fewer than the week before.${perDay ? ` New characters still arrive at about ${perDay} a day.` : ''}`
      : `Classic World is not dying. About ${sNow || 'the same number of'} players a day send megaphones, ${f.trend === 'up' ? `${pct} more than the week before` : 'steady week to week'}${perDay ? `, and about ${perDay} new characters show up every day.` : '.'}`);

  const tile = (v, k, e, sub = '') => (v == null ? '' : `<div class="pop-tile"><dt>${t(k, e)}</dt><dd>${v}</dd>${sub ? `<small>${sub}</small>` : ''}</div>`);
  const tiles = `<dl class="pop-tiles">
${tile(n.chars != null ? nf(n.chars) : null, '전체 캐릭터 수', 'Characters', n.windia != null && n.zenith != null ? t(`윈디아 ${nf(n.windia)} · 제니스 ${nf(n.zenith)}`, `Windia ${nf(n.windia)} · Zenith ${nf(n.zenith)}`) : '')}
${tile(perDay, '하루에 새로 생기는 캐릭터', 'New characters a day', t('최근 7일 평균', 'last 7 days, average'))}
${tile(n.senders24 != null ? nf(n.senders24) : null, '최근 24시간 확성기를 외친 사람', 'Players who sent a megaphone, last 24 hours', n.msgs24 != null ? t(`확성기 ${nf(n.msgs24)}개`, `${nf(n.msgs24)} megaphones`) : '')}
${tile(n.shops != null ? nf(n.shops) : null, '자유시장에 열린 상점 수', 'Shops open in the Free Market', t('최근 24시간', 'last 24 hours'))}
</dl>`;

  const mega = fullMegaDays(data.days);
  const chars = data.days.filter((d) => d.chars != null);
  const top90 = data.days.filter((d) => d.top90 != null);
  const shops = data.days.filter((d) => d.shops != null);
  const hours = (data.hours || []).filter((h) => h.msgs != null).slice(-72);
  const hourLabel = (h) => { const x = (Number(h.slice(11, 13)) + offset + 24) % 24, dd = new Date(Date.parse(`${h}:00:00Z`) + offset * 3600000).toISOString().slice(0, 10); return `${md(dd)} ${ko ? `${x}시` : `${String(x).padStart(2, '0')}:00`}`; };
  const fig = (h2, chart, cap) => (chart ? `<figure class="panel pop-fig"><h2>${h2}</h2>${chart}<figcaption class="muted small">${cap}</figcaption></figure>` : '');

  const figs = [
    fig(t('하루에 확성기를 외친 사람 수', 'Players who sent a megaphone, per day'),
      lineChart({ pts: mega.map((d) => [md(d.day), d.senders]), label: t('하루에 확성기를 외친 사람 수', 'Players who sent a megaphone per day'), fmt: (v) => t(`${nf(v)}명`, nf(v)) }),
      t('같은 사람이 여러 번 외쳐도 한 명으로 세요. 사고팔 사람이 많을수록 이 숫자가 커져요.', 'A player who shouts ten times counts once. The more people trading, the higher this line.')),
    fig(t('전체 캐릭터 수', 'Characters on both worlds'),
      lineChart({ pts: chars.map((d) => [md(d.day), d.chars]), label: t('전체 캐릭터 수', 'Characters on both worlds'), fmt: (v) => t(`${nf(v)}개`, nf(v)) }),
      t('윈디아와 제니스를 합친 캐릭터 수예요. 선이 오른쪽 위로 가면 새로 시작하는 사람이 계속 들어온다는 뜻이에요.', 'Windia and Zenith together. A line climbing to the right means new players keep starting.')),
    fig(t(`시간대별 확성기 수 (${zone})`, `Megaphones by hour (${zone})`),
      lineChart({ pts: hours.map((h) => [hourLabel(h.h), h.msgs]), label: t('시간대별 확성기 수', 'Megaphones by hour'), fmt: (v) => t(`${nf(v)}개`, nf(v)) }),
      busy ? t(`평균으로 ${hourName(busy.peak[0])}에 가장 붐비고(시간당 ${nf(busy.peak[1])}개), ${hourName(busy.low[0])}에 가장 조용해요(${nf(busy.low[1])}개). 파티나 거래 상대를 찾는다면 붐비는 시간에 접속하세요.`,
        `Busiest on average at ${hourName(busy.peak[0])} (${nf(busy.peak[1])} an hour), quietest at ${hourName(busy.low[0])} (${nf(busy.low[1])}). Log in at the busy hour to find a party or a buyer.`)
        : t('최근 3일을 한 시간 단위로 보여 줘요.', 'The last three days, hour by hour.')),
    fig(t('상위 1,000명 중 90레벨 이상', 'Level 90+ among the top 1,000'),
      lineChart({ pts: top90.map((d) => [md(d.day), d.top90]), label: t('상위 1,000명 중 90레벨 이상인 캐릭터 수', 'Level 90+ characters among the top 1,000'), fmt: (v) => t(`${nf(v)}명`, nf(v)) }),
      t('최상위권이 계속 레벨을 올리고 있는지 보여 줘요. 이 선이 오르면 오래 한 사람들도 접지 않고 사냥 중이에요.', 'Shows whether the top players keep levelling. A rising line means veterans are still playing, not quitting.')),
    shops.length >= 3 ? fig(t('자유시장에 열린 상점 수', 'Shops open in the Free Market'),
      lineChart({ pts: shops.map((d) => [md(d.day), d.shops]), label: t('자유시장에 열린 상점 수', 'Shops open in the Free Market'), fmt: (v) => t(`${nf(v)}곳`, nf(v)) }),
      t('그날까지 24시간 동안 자유시장에 상점을 연 캐릭터 수예요.', 'Characters with a shop open in the Free Market over the 24 hours to that day.')) : '',
  ].join('');

  const rows = [...data.days].reverse().slice(0, 30).map((d) => `<tr><th scope="row">${d.day}</th><td class="num">${d.senders != null ? nf(d.senders) : '–'}</td><td class="num">${d.msgs != null ? nf(d.msgs) : '–'}</td><td class="num">${d.chars != null ? nf(d.chars) : '–'}</td><td class="num">${d.top90 != null ? nf(d.top90) : '–'}</td></tr>`).join('');
  const table = `<details class="panel pop-table"><summary>${t('날짜별 숫자 표로 보기', 'All numbers by day')}</summary><div class="table-wrap"><table class="data"><thead><tr><th scope="col">${t('날짜', 'Day')}</th><th scope="col">${t('외친 사람', 'Senders')}</th><th scope="col">${t('확성기', 'Megaphones')}</th><th scope="col">${t('캐릭터', 'Characters')}</th><th scope="col">${t('90+ (상위 1,000)', '90+ (top 1,000)')}</th></tr></thead><tbody>${rows}</tbody></table></div><p class="muted small">${t('날짜는 세계 표준시(UTC) 기준이에요. 빈칸은 그날 숫자가 없는 날이에요.', 'Days are UTC. A dash means no number for that day.')}</p></details>`;

  const updated = (data.at || '').slice(0, 16).replace('T', ' ');
  return `<p class="pop-answer" data-trend="${f.trend}">${esc(answer)}</p>
${tiles}
<p class="muted small pop-at">${t(`마지막 갱신 ${updated} UTC · 1시간마다 새로 계산해요.`, `Updated ${updated} UTC · recalculated every hour.`)}</p>
<div class="pop-figs">${figs}</div>
${table}`;
}
