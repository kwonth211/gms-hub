import { alertIcon as icon } from '../assets/my-alerts-model.js';

export function alertsBody({ lang, items, market, login, bot }) {
  const tr = (ko, en) => lang === 'ko' ? ko : en;
  return `<section class="wrap alerts-page" data-my-alerts data-market="${market}" data-login="${login}" data-items="${items}">
<p class="alerts-breadcrumb"><a href="${market}">${tr('실시간 시세', 'Live market')}</a><span aria-hidden="true">/</span>${tr('내 알림', 'My alerts')}</p>
<header class="alerts-hero">
  <div class="alerts-hero-copy"><p class="alerts-eyebrow">MY WATCHLIST</p><h1>${tr('내 알림', 'My alerts')}<span class="alerts-free">FREE</span></h1><p>${tr('원하는 가격이 오면, 디스코드로.', 'Your price. Your item. Straight to Discord.')}<br><span>${tr('켜 둔 알림을 모아 보고, 조건을 간편하게 바꾸세요.', 'Keep your watchlist in one place and fine-tune your alerts.')}</span></p>
  <button type="button" class="alerts-button alerts-primary" data-alert-create>${icon('plus')}${tr('새 알림 추가', 'Add an alert')}</button></div>
  <div class="alerts-hero-art" aria-hidden="true"><div class="alerts-orbit"></div><div class="alerts-bell-tile">${icon('bell')}<span></span></div><div class="alerts-art-note">${icon('check')}<span>RIGHT PRICE. RIGHT TIME.</span></div></div>
</header>
<div class="alerts-layout"><div class="alerts-main">
  <div class="alerts-toolbar"><div><h2>${tr('등록한 알림', 'Your watchlist')}</h2><p data-alert-count>${tr('내 알림을 불러오세요.', 'Log in to load your alerts.')}</p></div><button class="alerts-button alerts-refresh" type="button" data-alert-refresh hidden>${icon('refresh')}<span>${tr('새로고침', 'Refresh')}</span></button></div>
  <p class="alerts-status" data-alert-status role="status" aria-live="polite"></p><div class="alerts-list" data-alert-list></div>
</div><aside class="alerts-sidebar" aria-label="${tr('알림 이용 안내', 'Alert guide')}">
  <section class="alerts-delivery"><div class="alerts-delivery-icon">${icon('chat')}</div><p class="alerts-eyebrow">DELIVERY</p><h2>${tr('알림은 디스코드로', 'Delivered to Discord')}</h2><p>${tr('매번 시세를 확인할 필요 없이, 조건에 맞는 새 매물을 DM으로 받아요.', 'Get a DM when a new listing matches your price, without checking the market again.')}</p><div class="alerts-channel"><span>Discord</span><b>${tr('개인 메시지', 'Direct message')}</b></div><a href="${bot}">${tr('디스코드 연결 안내', 'Connect with Discord')}</a></section>
  <section class="alerts-capacity"><div><h2>${tr('알림 이용 현황', 'Your allowance')}</h2><span>${tr('무료', 'Free')}</span></div><p><strong data-alert-used>—</strong><span> / <span data-alert-limit>10</span> ${tr('개', 'alerts')}</span></p><div class="alerts-slots" aria-hidden="true">${'<i></i>'.repeat(10)}</div><small>${tr('아이템 10개까지 무료로 등록하세요.', 'Watch up to 10 items for free.')}</small></section>
  <a class="alerts-plus-link" href="/${lang}/plus/"><span>PLUS</span><strong>${tr('지금 저렴한 매물 찾기', 'Find a deal right now')}</strong><small>${tr('시세보다 20% 낮은 매물을 모아 봐요.', 'See listings at least 20% below the reference price.')}</small></a>
  <details class="alerts-help"><summary>${icon('info')}${tr('알림이 안 오나요?', 'Not getting alerts?')}</summary><p>${tr('GMS Hub 디스코드에 들어와 있거나 봇을 내 계정에 추가해 두어야 해요. 디스코드 설정에서 서버 멤버의 DM을 허용하세요.', 'Join the GMS Hub Discord or add the bot to your account. Allow direct messages from server members in Discord settings.')}</p><p>${tr('같은 가격 알림은 6시간 간격으로 보내고, 더 좋은 가격이 나오면 다시 알려 드려요. 가격을 비워 둔 확성기 알림은 10분 간격이에요.', 'The same price is sent at most every six hours; a better price can alert you again. Megaphone alerts without a price are spaced ten minutes apart.')}</p></details>
</aside></div>
<dialog class="alert-create-dialog" data-alert-dialog aria-labelledby="alert-create-title">
  <div class="alert-create-header"><div><p class="alerts-eyebrow">NEW ALERT</p><h2 id="alert-create-title">${tr('새 알림 추가', 'Add an alert')}</h2></div><button class="alert-dialog-close" type="button" data-create-close aria-label="${tr('닫기', 'Close')}">×</button></div>
  <div data-create-login hidden><p>${tr('디스코드로 로그인하고 원하는 아이템의 알림을 받으세요.', 'Log in with Discord to get alerts for the items you want.')}</p><a class="alerts-button alerts-primary" data-create-login-link href="${login}">${tr('디스코드로 로그인', 'Log in with Discord')}</a><p class="alert-create-note">${tr('로그인하면 이 창으로 돌아와요. GMS Hub 디스코드 서버에도 함께 들어가요.', 'You’ll return here after logging in. Login also joins the GMS Hub Discord server.')}</p></div>
  <form data-create-form novalidate>
    <div class="alert-create-search"><label for="alert-create-search">${tr('어떤 아이템을 찾나요?', 'Which item are you watching?')}</label><input id="alert-create-search" type="search" autocomplete="off" maxlength="80" placeholder="${tr('아이템 이름 검색 · 예: 노가다 목장갑, 장공', 'Search an item · e.g. Work Gloves')}" aria-controls="alert-create-results"><p class="alert-create-note" data-search-note role="status">${tr('한글·영문·초성으로 검색하세요.', 'Search by Korean or English name.')}</p><button type="button" class="alerts-button" data-search-retry hidden>${tr('다시 불러오기', 'Try again')}</button><ul id="alert-create-results" class="alert-create-results" data-create-results></ul></div>
    <div class="alert-create-selected" data-create-selected hidden></div>
    <fieldset data-create-fields hidden><legend>${tr('알림 조건', 'Alert condition')}</legend><div class="alert-create-intents"><label><input type="radio" name="intent" value="sell" checked><span>${tr('이 가격 이하로 팝니다', 'Selling at or below')}</span></label><label><input type="radio" name="intent" value="buy"><span>${tr('이 가격 이상으로 삽니다', 'Buying at or above')}</span></label></div><label for="alert-create-price" data-create-price-label>${tr('최대 가격', 'Maximum price')}</label><div class="alert-create-price"><input id="alert-create-price" name="price" type="text" autocomplete="off" placeholder="${tr('예: 300만 또는 3m', 'e.g. 3m or 3,000,000')}"><span>${tr('메소', 'mesos')}</span></div><p class="alert-create-note">${tr('조건에 맞는 새 매물이 올라오면 디스코드 DM으로 받아요.', 'Get a Discord DM when a new listing matches your price.')}</p></fieldset>
    <p class="alert-create-status" data-create-status role="status" aria-live="polite"></p>
    <div class="alert-create-footer"><span>${tr('무료 · 아이템 10개까지', 'Free · up to 10 items')}</span><button class="alerts-button alerts-primary" type="submit" data-create-submit disabled>${icon('bell')}${tr('알림 등록', 'Create alert')}</button></div>
  </form>
</dialog>
<noscript><p>${tr('내 알림을 관리하려면 브라우저에서 자바스크립트를 켜세요.', 'Enable JavaScript in your browser to manage alerts.')}</p></noscript>
</section>`;
}
