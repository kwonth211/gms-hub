import { alertIcon } from '../assets/my-alerts-model.js';

export function megaAlerts(lang, manage = false) {
  const ko = lang === 'ko', t = (k,e) => ko ? k : e;
  const samples = ko ? ['뇌전', '장공', '커파', 'WTS'] : ['Steely', 'GFA', 'KPQ', 'WTS'];
  return `<details class="kw" id="keywords"${manage ? ' open' : ''}>
  <summary>${alertIcon('bell')}<strong>${t('고확 키워드 알림','Megaphone alerts')}</strong><span class="kw-count"></span>
    <span class="kw-hint">${t('새 글이 뜨면 디스코드 DM으로 받아요','Get a Discord DM for new matches')}</span>
    <span class="kw-cta">${t('알림 설정','Set alert')}</span></summary>
  <div class="kw-panel">
    <form class="kw-form">
      <input type="text" name="keyword" aria-label="${t('알림 키워드','Alert keyword')}" maxlength="40" required autocomplete="off" placeholder="${t('아이템, 닉네임, 파티 모집 등','Item, name or party search')}">
      <select name="source" aria-label="${t('고확 종류','Source')}"><option value="all">${t('모든 고확','All sources')}</option><option value="game">${t('게임 고확','In game')}</option><option value="free">${t('무료 고확','Site posts')}</option></select>
      <select name="intent" aria-label="${t('거래 구분','Direction')}"><option value="all">${t('모든 글','All messages')}</option><option value="sell">${t('팝니다','Selling')}</option><option value="buy">${t('삽니다','Buying')}</option></select>
      <button class="kw-submit" type="submit">${t('알림 켜기','Turn on')}</button>
    </form>
    <div class="kw-samples">${t('예시','Try')}${samples.map(s=>`<button type="button" data-example="${s}">${s}</button>`).join('')}</div>
    <p>${t('띄어 쓴 단어가 모두 들어간 글만 보내요. 같은 사람이 같은 글을 올리면 10분에 한 번만 보내요.', 'All words must match. Identical posts from one player trigger only once in 10 minutes.')}</p>
    <p class="kw-login" hidden>${t('로그인하면 GMS Hub 디스코드 서버에도 참여해요. 로그인 후 알림을 켜세요.', 'Logging in also joins the GMS Hub Discord server. Turn on your alert after login.')}</p>
    <p class="kw-status" role="status"></p>
    <ul class="kw-list"></ul>
    <div class="kw-foot"><a href="/${lang}/${manage ? 'megaphone/' : 'alerts/#keywords'}">${manage ? t('실시간 고확 보기','Live megaphones') : t('내 알림 관리','Manage alerts')} →</a><button type="button" data-kw-refresh>${t('새로고침','Refresh')}</button></div>
  </div></details>`;
}
