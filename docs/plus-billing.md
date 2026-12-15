# GMS Hub Plus 운영

국내 월 2,900원 / PayPal 한 달 이용권 US$2.00. 무료 알림 10개 / 유효한 실결제 Plus 알림 무제한.

`/ko/plus/`, `/en/plus/`는 공개 집계와 구독자 매물 목록이다. 비회원 응답에는 매물 상세를 보내지 않는다. `/ko/subscribe/`, `/en/subscribe/`에서 결제, 내역, 자동갱신 해지를 제공한다.

잠긴 매물 목록과 할인율 차트에는 코드에 고정된 예시만 사용한다. 실제 데이터는 CSS blur, 숨긴 DOM, 프런트엔드 구독 플래그로 보호하지 않는다. `/plus/dashboard`는 서명된 로그인과 DB의 유효한 실결제 이용기간을 확인한 뒤에만 `deals`와 `chart`를 반환한다. 비회원 응답은 공개 필드만 골라 만들고, 모든 응답은 `private, no-store`다. 로그아웃·계정 변경 시 목록과 차트 DOM을 즉시 비운다.

## 현재 상태

- `BILLING_BACKEND=direct`, `BILLING_MODE=live`, 토스페이·카카오페이·PayPal on. 카드 정기결제 off. `BILLING_LAUNCH_CHECK=off`로 전체 사용자에게 국내 한 달 이용권을 공개한다. 키가 없거나 수단 스위치가 꺼져 있으면 서버가 주문을 거절한다.
- 국내는 PayApp(카드 정기결제 / 토스페이·카카오페이 한 달 이용권), 해외는 PayPal Orders 직접 연동이다. 기존 Toss 모듈은 비활성 호환 경로다. Toss 가입비를 결제하지 않는다.
- 로컬 HTTP 대역 테스트는 실제 가맹점 승인·결제 테스트를 대신하지 않는다. PayApp 전자계약 서명은 사용자 완료 보고를 받았으며 서류 접수·심사 완료는 별도 확인이 필요하다.
- PayApp 운영 키 4개를 사용자 승인 후 Worker secrets에 저장했다. 관리자에서 토스페이·카카오페이 사용 상태를 확인했다. 실제 승인·환불 및 Plus 권한 전환은 운영 환경에서 아직 확인하지 않았다. 사용자는 직접 결제를 통한 점검 대신 실결제 공개를 요청했다.
- PayPal 운영 앱 GMS Hub Plus의 키 4개를 Worker secrets에 저장했고 결제 웹훅 5종을 등록했다. 운영 OAuth와 웹훅 조회 API 모두 200을 확인했다. 국내 계정 간 결제는 PayPal 정책상 불가하므로 해외 계정 전용으로 안내한다. 2026-11-30 Sandbox US$2.00 승인·capture·서명 검증 웹훅 수신·전액 환불 및 환불 웹훅 반영을 확인했다. 테스트 주문은 실권한을 만들지 않았다. 비즈니스 계정 전환과 운영 앱 연결을 완료했다. 실제 운영 승인·환불은 아직 확인하지 않았다.

## 배포 및 키

1. D1에 `0036_plus_billing.sql`, `0037_direct_payments.sql`, `0038_plus_metrics.sql`을 순서대로 적용한다.
2. Worker, Pages 순서로 배포한다. 운영 공개 상태는 위 현재 상태를 따른다.
3. 비밀키는 Cloudflare Worker secrets에만 저장한다. 소스, URL, 채팅, 로그에 출력하지 않는다. 브라우저에는 주문번호와 검증한 결제사 HTTPS 주소만 전달한다.

| 환경변수 | 용도 |
| --- | --- |
| PAYAPP_USER_ID | 판매자 아이디 |
| PAYAPP_LINK_KEY / PAYAPP_LINK_VALUE | 연동 KEY / 연동 VALUE |
| PAYAPP_REQUEST_KEY | 결제 KEY: API 및 통보 해시 |
| PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET | PayPal REST 앱 자격정보 |
| PAYPAL_MERCHANT_ID | 결제 받을 상점의 PayPal merchant ID |
| PAYPAL_WEBHOOK_ID | 해당 REST 앱에 등록한 webhook ID |
| PAYPAL_ENV | sandbox / live (BILLING_MODE와 일치해야 함) |
| BILLING_MODE | off / test / live |
| BILLING_TEST_USERS | Sandbox 결제를 허용할 Discord 계정 ID 목록(쉼표 구분). 비어 있으면 모두 차단 |
| BILLING_CARD / BILLING_TOSSPAY / BILLING_KAKAOPAY / BILLING_PAYPAL | 검증한 수단만 on |

PayApp에는 공개 테스트 환경이 문서화돼 있지 않아 test 모드에서 국내 결제를 차단한다. PayPal Sandbox는 test 모드에서만 허용하며 테스트 결제는 실제 Plus 권한을 주지 않는다.

direct test 모드에서는 `BILLING_TEST_USERS`에 포함된 로그인 계정만 결제 수단과 테스트 안내를 받는다. 다른 계정과 비로그인 방문자는 off 상태를 받으며, 서버가 주문 생성·확인 요청도 거절한다. 이 목록은 운영 설정으로만 보관한다.

`BILLING_LAUNCH_CHECK=on`은 운영 결제를 같은 계정 목록에 한정하는 임시 점검 옵션이다. 이때 주문은 실제 청구와 실권한을 갖는 `test=0`이다. off로 바꾸면 전체에 공개한다. 웹훅과 기존 이용권 조회는 이 옵션으로 차단하지 않는다.

## 결제 확인과 중복 처리

- 금액·통화·회원·주문은 서버가 정한다. PayApp에 필요한 휴대폰 번호는 결제 요청에만 전달하고 DB에 저장하지 않는다. 요청 SMS는 보내지 않는다.
- 한 계정당 열린 주문 하나. PayApp 요청 생성은 한 번만 시도한다. 네트워크 응답을 잃으면 자동 재요청하지 않는다. 관리자에서 원 주문번호(var1)를 대조하고 provider_id/checkout_url을 복구하거나 미결제 요청을 취소한 뒤 로컬 상태를 정리해야 한다. 결과가 불명확한 주문을 삭제하고 새로 청구하면 안 된다.
- PayPal은 주문 ID를 멱등키로 사용하며 서버에서 주문 조회 → 승인 확인 → capture → capture 조회 순서로 확인한다. 상점 ID와 USD 2.00을 검사한다.
- PayApp 통보는 판매자 ID, 두 연동 비밀값, 결제 KEY 기반 SHA-256, 주문별 nonce, 결제번호, 수단, 금액을 검사한다. 중복 통보가 기간을 늘리지 않으며 환불이 먼저 도착해도 이후 결제 통보가 권한을 되살리지 않는다.
- 결제 성공 URL로 돌아오는 것만으로 이용권을 주지 않는다. 통보가 늦으면 결제 상태 재확인 버튼을 제공한다.
- 미결제 주문 닫기는 PayApp `cancelmode=ready` 또는 정기등록 해지를 사용한다. 이미 결제한 주문을 자동 환불하지 않는다.

## 웹훅

- PayApp: `https://gms-hub-votes.kwonth211.workers.dev/billing/payapp/webhook` (주문별 feedbackurl 및 failurl에 전달). 정상 처리에만 `SUCCESS`를 응답한다.
- PayPal: `https://gms-hub-votes.kwonth211.workers.dev/billing/paypal/webhook`. `CHECKOUT.ORDER.APPROVED`, `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.REFUNDED`, `PAYMENT.CAPTURE.REVERSED`, `PAYMENT.CAPTURE.DENIED`를 앱에 등록한다. PayPal 서명 검증 API와 결제 조회가 모두 성공해야 상태가 바뀐다.
- 웹훅 원문/인증 헤더/휴대폰 번호는 로그로 남기지 않는다. 환불은 결제사 관리자에서 처리하고 해당 주문의 권한 회수를 확인한다.
- 자동갱신 해지는 PayApp의 정기결제 해지 성공 후 로컬 renew를 끈다. 결제한 기간은 남긴다. Worker cron은 direct 모드에서 추가 청구하지 않는다.

## 남은 운영 확인

- 사업자 서류·업종 심사, 최종 수수료/보증보험 여부, 서비스 약관과 사업자 표시를 확정한다.
- PayApp 원결제·중복통보·전체/부분환불·브라우저 종료·해지 통보를 실제 상점에서 확인한다. 실제 결제는 사용자가 결제사 화면에서 직접 승인한다.
- 카드 정기결제는 `rebillCycleMonth`가 요청 생성일의 한국 날짜로 고정된다(29~31일은 말일 코드 90). **결제창을 다음 날 승인했을 때 첫 갱신일과 한 달 이용기간이 맞는지 확인하고 조정하기 전 BILLING_CARD를 켜지 않는다.** 현재 기간 계산은 승인일 기준이다. 첫 결제·월말·두 번째 결제·해지 후 재통보까지 실제 공급자 동작을 확인해야 한다.
- PayPal Sandbox에서 승인·취소·capture 재시도·환불 웹훅을 끝낸 뒤 live 앱 키로 전환한다. Sandbox 성공을 운영 결제 성공으로 보고하지 않는다.
- 계정 변경, 다른 계정 주문 확인 거부, 만료, 미결제 주문 닫기를 확인한다.
- 환불: 7일 이내 전액, 이후 남은 기간 일할 환불. 환불한 이용권은 종료. 토스페이·카카오페이 한 달 이용권은 공개했다. PayPal도 해외 계정용으로 공개했다. 카드 정기결제는 위 설정과 공급자 확인 후 별도로 공개한다.

## 로컬 확인

2026-11-30 운영 PayPal API에서 실제 `createDirectOrder` 코드로 USD 2.00 미승인 주문 생성과 `www.paypal.com` 결제 URL 응답을 확인했다. 구매 승인·capture를 호출하지 않았고 청구는 없다. 이 주문의 로컬 DB는 메모리 DB이며 운영 이용권·매출 지표에 포함하지 않는다. 운영 결제 완료 및 환불 검증을 대신하지 않는다.

`node --test tests/direct-payments.test.mjs tests/plus.test.mjs`는 API 응답 대역을 사용한다. 실제 결제사 통신은 없다. `node scripts/alerts-preview.mjs`는 메모리 DB의 회원 화면을 제공한다. 어떤 로컬 fixture도 배포에 포함하지 않는다.

## 매물 계산

최근 24시간 판매 호가 중 다른 판매자별 최저값 하나씩을 고르고, 최소 5명의 중앙값보다 20% 이상 낮고 1만 메소 이상 싼 매물을 찾는다. 아끼는 메소가 큰 순서로 보여 준다(2026-12-15, 할인율 순이면 잡템이 60칸을 다 채웠다). 최근 2시간 안에 확인된 매물만 쓰고 판매·소멸 기록은 뺀다. 장비는 능력치와 강화 상태가 같아야 하며 정보가 없으면 제외한다. 최근 20,000개를 읽고 최대 200개를 보여 주며 5분 캐시한다.

공식 문서: [PayApp API](https://docs.payapp.kr/dev_center01.html), [PayApp 구비서류](https://www.payapp.kr/homepage/guide/guide3.html), [PayPal Orders](https://developer.paypal.com/api/orders/v2/), [PayPal Webhooks](https://developer.paypal.com/api/webhooks/v1/).

## 무료 알림 10개 / Plus 무제한

웹의 내 알림·시세 화면·Discord 명령·OAuth 콜백 모두 같은 `addAlert`를 사용한다. 한도는 DB의 실결제 상태로 정한다. 유효한 Plus의 `limit`은 `null`(무제한), 무료는 `10`이다. 클라이언트가 보낸 한도나 플랜은 사용하지 않는다. 동시에 등록해도 INSERT 문 안에서 한도를 다시 적용한다. 이용권 만료·환불 뒤에도 설정은 보관하며 `created_at,item` 순으로 첫 10개만 발송한다. 삭제하면 다음 알림이 켜지고, 재구독하면 보관된 나머지도 다시 켜진다. PATCH는 설정만 고친다.

## Plus 유입과 지표

운영자 `/admin/traffic/#plus-metrics`에서 날짜별로 확인한다. `DASH_TOKEN` 인증 뒤 집계만 반환한다. 개인 계정·결제 식별자는 반환하지 않는다.

- 랜덤 세션 ID: 탭의 sessionStorage, 활동 간격 30분. 동일 세션의 같은 단계는 한 번만 센다. 기존 GA 캠페인 source/UTM은 수정하지 않는다.
- 카드 노출: 화면에서 카드 절반 이상이 1초 이상 보였을 때. Plus 링크 클릭, 대시보드 방문, 요금표 방문, 비교표 확인, 결제 시작, 결제 오류, 한도 도달, 상점 열기를 구분한다.
- 최초 유입 위치, PC/모바일, 한국어/영어, 14일 추이. 바로 구독 페이지로 온 세션이 있어 각 단계가 반드시 순차적으로 감소하지는 않는다. 방문 숫자는 브라우저 차단·조작의 영향을 받는다.
- 결제 완료는 `plus_orders`의 서버 확인 내역만 사용한다. `test=1` 제외. 전환은 유입일의 세션에 연결된 주문 기준, 매출은 승인일 기준이다. 환불 전 승인 총액과 환불된 주문을 제외한 금액을 KRW/USD 따로 표시한다. 수수료 차감 순이익이나 MRR로 표기하지 않는다.
- 알림 사용 계정 수, 10개 이상/초과 등록 계정 수와 현재 유효한 Plus 계정 수도 함께 표시한다.
- 로컬·자동화·운영자 internal 방문은 전송하지 않는다. DOM/전화번호/이메일/토큰/닉네임/입력 내용은 이벤트에 넣지 않는다. 퍼널 ID와 단계만 최대 90일 보관한 뒤 일일 정리한다. 결제 기록 보관은 별도다.

요금표 참고: [TradingView](https://www.tradingview.com/pricing/)의 수량·기능 비교와 [Distill](https://distill.io/pricing/)의 무료 기본 기능 + 유료 한도 확대. 제공하지 않는 더 빠른 수집, 광고 제거, API는 혜택으로 적지 않았다.
