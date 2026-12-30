export function plusComparison(lang,{compact=false}={}){
 const t=(a,b)=>lang==='ko'?a:b;
 const rows=[
  [t('등록할 수 있는 아이템','Items you can watch'),t('10개','10 items'),t('무제한','Unlimited')],
  [t('새로 올라온 매물','Newly posted listings'),t('5분 뒤에 보여요','After 5 minutes'),t('바로 보여요','At once')],
  [t('디스코드 상점 매물 알림','Discord shop listing alerts'),t('5분 뒤에 와요','After 5 minutes'),t('바로 와요','At once')],
  [t('머쉬AI에게 물어보기 (시세·옵션·퀘스트·스킬트리)','Ask Mushie AI (prices, options, quests, skills)'),t('비로그인 하루 2번 · 로그인하면 5번','2 a day without login · 5 with login'),t('하루 50번','50 a day')],
  [t('사이트 광고','Site ads'),t('보여요','Shown'),t('안 보여요','None')],
  [t('시세 검색 · 옵션 확인','Price search & item options'),t('포함','Included'),t('포함','Included')],
  [t('시세보다 20% 이상 싼 매물 모음','Listings at least 20% below reference'),t('예시 미리보기','Illustrative preview'),t('실제 매물 · 최대 60개','Live listings · up to 60')],
  [t('급매 판매자 · 채널 · 방 번호','Deal seller, channel & room'),t('잠김','Locked'),t('바로 확인','Full access')],
  [t('현재 급매 할인율 분포 차트','Current deal discount chart'),t('예시 미리보기','Illustrative preview'),t('실제 매물로 집계','Live listing breakdown')],
  [t('급매에서 관심 아이템만 보기','Filter deals to watched items'),t('잠김','Locked'),t('포함','Included')],
 ];
 return `<section class="plus-compare ${compact?'compact':''}" aria-labelledby="plus-compare-title"><header data-plus-view="compare"><span class="plus-eyebrow">FREE & PLUS</span><h2 id="plus-compare-title">${t('알림은 더 많이. 좋은 가격은 한눈에.','Watch more. Find better prices.')}</h2><p>${t('무료 알림 10개로 시작하고, 더 많은 아이템과 급매 정보가 필요할 때 Plus를 이용하세요.','Start with 10 free alerts. Choose Plus for more items and the deal dashboard.')}</p></header><div class="plus-compare-table"><table><thead><tr><th scope="col">${t('이용할 수 있는 기능','What you get')}</th><th scope="col"><span>FREE</span><strong>${t('무료','Free')}</strong><small>${t('계속 무료','Always free')}</small></th><th scope="col"><span>PLUS</span><strong>${t('월 2,900원','US$2 / month')}</strong><small>${t('PayPal 한 달 US$2.00','PayPal, or ₩2,900 by Korean bank transfer')}</small></th></tr></thead><tbody>${rows.map(([feature,free,plus])=>`<tr><th scope="row">${feature}</th><td>${free}</td><td>${plus}</td></tr>`).join('')}</tbody></table></div><footer><p>${t('Plus가 끝나도 설정은 남아요. 먼저 등록한 10개 알림은 계속 받고, 나머지는 Plus를 다시 이용하면 켜져요.','Your settings stay after Plus ends. Your first 10 alerts keep running; the rest resume when Plus is active again.')}</p><a class="plus-primary" href="/${lang}/subscribe/" data-plus-click="pricing" data-plus-source="comparison">${t('Plus 이용하기','Choose Plus')}<span aria-hidden="true"> →</span></a></footer></section>`;
}
