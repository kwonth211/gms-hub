// /population/ ("글클메 인구수·동접·망함?"): the answer, tiles and trend lines come from assets/population-view.js (drawn
// here from data/population-snapshot.json, again in the browser from the worker's /population); this file adds the
// questions people search for, answered with the same numbers, and the links to go on from there.
import { populationView, populationFacts, busyHours } from '../assets/population-view.js';

const nf = (n) => new Intl.NumberFormat('en-US').format(Math.round(n));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Question and answer pairs (plain text), shared by the page and its FAQPage data.
export function populationFaq(lang, data) {
  const ko = lang === 'ko';
  const f = populationFacts(data), n = data?.now || {};
  const days = data?.days || [];
  const busy = busyHours(data?.hours, ko ? 9 : 0);
  const hourName = (h) => (ko ? `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시` : `${String(h).padStart(2, '0')}:00 UTC`);
  const senders = f.sendersNow ? nf(Math.round(f.sendersNow / 100) * 100) : null;
  const perDay = f.newPerDay > 0 ? nf(Math.round(f.newPerDay / 100) * 100) : null;
  const last = [...days].reverse().find((d) => d.top90 != null), first = days.find((d) => d.top90 != null);
  const cut = [...days].reverse().find((d) => d.cut != null)?.cut;
  const out = [];
  if (ko) {
    out.push(['글클메 망했나요?', f.trend === 'down'
      ? `사람이 줄고 있어요. 하루에 확성기를 외치는 사람이 지난주보다 ${Math.round(Math.abs(f.change) * 100)}% 적어요.${perDay ? ` 그래도 캐릭터는 하루 ${perDay}개씩 새로 생겨서, 사냥터와 자유시장이 빌 정도는 아니에요.` : ''}`
      : `안 망했어요. 하루에 확성기를 외치는 사람이 ${senders ? `${senders}명 안팎으로 ` : ''}${f.trend === 'up' ? '지난주보다 늘었고' : '주마다 비슷하게 유지되고'}${perDay ? `, 새 캐릭터가 하루 ${perDay}개씩 생겨요.` : ' 있어요.'}`]);
    out.push(['글클메 동접은 몇 명이에요?', `게임사는 동접 숫자를 공개하지 않아요. 대신 하루에 확성기를 외치는 사람이 ${senders || '수천'}명이에요.${n.shops ? ` 24시간 동안 자유시장에 열린 상점은 ${nf(n.shops)}곳이에요.` : ''} 확성기는 거래하거나 파티를 구하는 사람만 쓰니까, 실제로 접속하는 사람은 이보다 훨씬 많아요.`]);
    if (n.windia && n.zenith) out.push(['윈디아와 제니스 중 어디에 사람이 많아요?', `윈디아 캐릭터가 ${nf(n.windia)}개, 제니스가 ${nf(n.zenith)}개로 윈디아가 훨씬 많아요. 파티와 거래 상대를 쉽게 찾으려면 윈디아에서 시작하세요. 제니스는 늦게 열린 월드라 다들 레벨이 낮아서, 처음부터 같은 출발선에서 하고 싶다면 제니스가 맞아요.`]);
    if (busy) out.push(['몇 시에 사람이 제일 많아요?', `한국 시간 ${hourName(busy.peak[0])}에 확성기가 가장 많이 올라와요(시간당 평균 ${nf(busy.peak[1])}개). 가장 조용한 때는 ${hourName(busy.low[0])}예요.`]);
    if (cut || last) out.push(['지금 시작해도 늦지 않았나요?', `늦지 않았어요.${cut ? ` 상위 1,000명에 들려면 ${cut}레벨이면 돼요.` : ''}${perDay ? ` 새 캐릭터가 매일 ${perDay}개쯤 생겨서 저레벨 사냥터와 파티 모집도 계속 돌아가요.` : ''} 뉴비 가이드부터 보고 시작하세요.`]);
    if (first && last && first !== last) out.push(['고레벨은 계속 늘고 있나요?', `상위 1,000명 중 90레벨 이상이 ${first.day.slice(5).replace('-', '/')} ${nf(first.top90)}명에서 ${last.day.slice(5).replace('-', '/')} ${nf(last.top90)}명이 됐어요. 오래 한 사람들도 접지 않고 계속 사냥하고 있어요.`]);
  } else {
    out.push(['Is MapleStory Classic World dying?', f.trend === 'down'
      ? `It is shrinking: ${Math.round(Math.abs(f.change) * 100)}% fewer players sent megaphones this week than last.${perDay ? ` About ${perDay} new characters still show up every day, so maps and the Free Market are far from empty.` : ''}`
      : `No. About ${senders || 'the same number of'} players a day send megaphones, ${f.trend === 'up' ? 'more than the week before' : 'steady week to week'}${perDay ? `, and about ${perDay} new characters show up every day.` : '.'}`]);
    out.push(['How many players does Classic World have?', `The publisher does not share a concurrent player count. What the game shows: about ${senders || 'thousands of'} players a day send megaphones${n.shops ? `, and ${nf(n.shops)} characters opened a Free Market shop in the last 24 hours` : ''}. Only players who trade or look for a party use megaphones, so far more people are online than that.`]);
    if (n.windia && n.zenith) out.push(['Windia or Zenith: which world has more players?', `Windia, by far: ${nf(n.windia)} characters against ${nf(n.zenith)} on Zenith. Start on Windia for parties and buyers; pick Zenith if you want everyone to start from the same low levels.`]);
    if (busy) out.push(['When are the most players online?', `Megaphones peak at ${hourName(busy.peak[0])} (about ${nf(busy.peak[1])} an hour on average) and are quietest at ${hourName(busy.low[0])}.`]);
    if (cut || last) out.push(['Is it too late to start?', `No.${cut ? ` Level ${cut} gets you into the top 1,000.` : ''}${perDay ? ` About ${perDay} new characters a day keep low-level maps and party finders busy.` : ''} Start with the beginner guide.`]);
    if (first && last && first !== last) out.push(['Are high-level players still levelling?', `Level 90+ players in the top 1,000 went from ${nf(first.top90)} on ${first.day} to ${nf(last.top90)} on ${last.day}. Veterans are still training, not quitting.`]);
  }
  return out;
}

export function populationBody({ lang, data, link, head }) {
  const ko = lang === 'ko';
  const t = (k, e) => (ko ? k : e);
  const faq = populationFaq(lang, data);
  return `${head}
<div class="wrap pop-page">
<section id="pop-live" class="pop-live" data-lang="${lang}" data-at="${esc(data?.at || '')}" aria-live="polite">${populationView(data, lang)}</section>
<section class="panel pop-faq"><h2>${t('자주 묻는 것', 'Questions')}</h2>
<div class="faq">${faq.map(([q, a], i) => `<details${i < 2 ? ' open' : ''}><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></section>
<section class="panel pop-next"><h2>${t('이어서 보기', 'Where to go next')}</h2>
<ul><li><a href="${link('/guides/newbie/')}">${t('뉴비 가이드', 'Beginner guide')}</a>: ${t('처음 시작한다면 여기부터 보세요.', 'start here if you are new.')}</li>
<li><a href="${link('/rank/')}">${t('캐릭터 랭킹', 'Character rankings')}</a>: ${t('상위 1,000명의 직업과 내 캐릭터 순위를 봐요.', 'the top 1,000, their classes and your own rank.')}</li>
<li><a href="${link('/megaphone/')}">${t('실시간 확성기', 'Live megaphones')}</a>: ${t('지금 게임에서 외치는 확성기를 그대로 봐요.', 'the megaphones going up in the game right now.')}</li>
<li><a href="${link('/party/')}">${t('파티 찾기', 'Find a party')}</a>: ${t('같이 사냥하거나 파퀘 갈 사람을 모아요.', 'find people to train or run PQs with.')}</li></ul></section>
<noscript><p class="muted small">${t('JavaScript를 켜면 1시간마다 새 숫자로 바뀌어요.', 'Turn on JavaScript for the hourly numbers.')}</p></noscript>
</div>`;
}
