// The Plus benefits every Plus card shows the same way (owner 2026-12-08: "플러스 카드에 공통으로 추가해").
// Used by the build (scripts/build.mjs, plus-page.mjs, alerts-page.mjs) and in the browser (assets/plus.js).
export const PLUS_PERKS = [
  ['새 매물 5분 지연 없음', 'No 5-minute listing delay'],
  ['광고 없음', 'No ads'],
  ['20% 싼 매물 바로 확인', '20%+ deals at a glance'],
  ['알림 무제한', 'Unlimited alerts'],
  // Owner 2026-12-15: AI 질문 횟수도 Plus 카드마다 (로그인 하루 5번 → Plus 50번).
  ['머쉬AI 하루 50번', '50 Mushie AI questions a day'],
];
export const plusPerks = (ko, cls = '') => `<ul class="plus-perks${cls ? ` ${cls}` : ''}">${PLUS_PERKS.map(([k, e]) => `<li>${ko ? k : e}</li>`).join('')}</ul>`;
