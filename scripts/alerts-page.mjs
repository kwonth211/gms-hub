import { alertIcon as icon } from '../assets/my-alerts-model.js';

export function alertsBody({ lang, market, login, bot }) {
  const tr = (ko, en) => lang === 'ko' ? ko : en;
  return `<section class="wrap alerts-page" data-my-alerts data-market="${market}" data-login="${login}">
<p class="alerts-breadcrumb"><a href="${market}">${tr('실시간 시세', 'Live market')}</a><span aria-hidden="true">/</span>${tr('내 알림', 'My alerts')}</p>
<header class="alerts-hero">
  <div class="alerts-hero-copy"><p class="alerts-eyebrow">MY WATCHLIST</p><h1>${tr('내 알림', 'My alerts')}<span class="alerts-free">FREE</span></h1><p>${tr('원하는 가격이 오면, 디스코드로.', 'Your price. Your item. Straight to Discord.')}<br><span>${tr('켜 둔 알림을 모아 보고, 조건을 간편하게 바꾸세요.', 'Keep your watchlist in one place and fine-tune your alerts.')}</span></p>
  <a class="alerts-button alerts-primary" href="${market}">${icon('plus')}${tr('새 알림 추가', 'Add an alert')}</a></div>
  <div class="alerts-hero-art" aria-hidden="true"><div class="alerts-orbit"></div><div class="alerts-bell-tile">${icon('bell')}<span></span></div><div class="alerts-art-note">${icon('check')}<span>RIGHT PRICE. RIGHT TIME.</span></div></div>
</header>
<div class="alerts-layout"><div class="alerts-main">
  <div class="alerts-toolbar"><div><h2>${tr('등록한 알림', 'Your watchlist')}</h2><p data-alert-count>${tr('내 알림을 불러오세요.', 'Log in to load your alerts.')}</p></div><button class="alerts-button alerts-refresh" type="button" data-alert-refresh hidden>${icon('refresh')}<span>${tr('새로고침', 'Refresh')}</span></button></div>
  <p class="alerts-status" data-alert-status role="status" aria-live="polite"></p><div class="alerts-list" data-alert-list></div>
</div><aside class="alerts-sidebar" aria-label="${tr('알림 이용 안내', 'Alert guide')}">
  <section class="alerts-delivery"><div class="alerts-delivery-icon">${icon('chat')}</div><p class="alerts-eyebrow">DELIVERY</p><h2>${tr('알림은 디스코드로', 'Delivered to Discord')}</h2><p>${tr('매번 시세를 확인할 필요 없이, 조건에 맞는 새 매물을 DM으로 받아요.', 'Get a DM when a new listing matches your price, without checking the market again.')}</p><div class="alerts-channel"><span>Discord</span><b>${tr('개인 메시지', 'Direct message')}</b></div><a href="${bot}">${tr('디스코드 연결 안내', 'Connect with Discord')}</a></section>
  <section class="alerts-capacity"><div><h2>${tr('알림 이용 현황', 'Your allowance')}</h2><span>${tr('무료', 'Free')}</span></div><p><strong data-alert-used>—</strong><span> / <span data-alert-limit>10</span> ${tr('개', 'alerts')}</span></p><div class="alerts-slots" aria-hidden="true">${'<i></i>'.repeat(10)}</div><small>${tr('아이템 10개까지 무료로 등록하세요.', 'Watch up to 10 items for free.')}</small></section>
  <details class="alerts-help"><summary>${icon('info')}${tr('알림이 안 오나요?', 'Not getting alerts?')}</summary><p>${tr('GMS Hub 디스코드에 들어와 있거나 봇을 내 계정에 추가해 두어야 해요. 디스코드 설정에서 서버 멤버의 DM을 허용하세요.', 'Join the GMS Hub Discord or add the bot to your account. Allow direct messages from server members in Discord settings.')}</p><p>${tr('같은 가격 알림은 6시간 간격으로 보내고, 더 좋은 가격이 나오면 다시 알려 드려요. 가격을 비워 둔 확성기 알림은 10분 간격이에요.', 'The same price is sent at most every six hours; a better price can alert you again. Megaphone alerts without a price are spaced ten minutes apart.')}</p></details>
</aside></div>
<noscript><p>${tr('내 알림을 관리하려면 브라우저에서 자바스크립트를 켜세요.', 'Enable JavaScript in your browser to manage alerts.')}</p></noscript>
</section>`;
}
