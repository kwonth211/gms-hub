# GMS Hub Plus 운영

가격: 국내 월 2,900원 / PayPal 한 달 이용권 US$2.00. 무료 알림 10개는 그대로 유지한다.

- `/ko/plus/`, `/en/plus/`: 공개 집계와 구독자 매물 목록. 잠금 화면은 예시 도형이다. 상세 데이터를 숨기는 CSS가 접근 제어를 대신하지 않는다.
- `/ko/subscribe/`, `/en/subscribe/`: 결제, 결제 결과 확인, 내역, 자동갱신 해지.
- 카드: 토스페이먼츠 자동결제. 토스페이·카카오페이: 자체창 한 달 이용권. PayPal: 토스 USD 주문서형 한 달 이용권. 모두 동일 Discord 계정에 귀속된다.
- 실결제 계약과 키가 없으면 결제 방법이 `준비 중`으로 보이며 서버도 주문 생성을 거절한다.

## 배포 순서

1. `0036_plus_billing.sql`을 D1에 적용한다. 기존 테이블을 삭제하지 않는다.
2. Worker, Pages 순서로 배포한다. `BILLING_MODE`는 처음에 `off`다.
3. 토스 전자결제 신청에서 일반결제, 자동결제, PayPal 해외결제 계약/심사 상태를 확인한다. PayPal에는 별도 USD MID가 필요하다.
4. 키는 Wrangler secret 입력으로 저장한다. 소스, URL, 채팅, 로그에 비밀키를 적지 않는다.

| 환경변수 | 용도 |
| --- | --- |
| TOSS_CLIENT_KEY / TOSS_SECRET_KEY | KRW 일반결제 **API 개별 연동** 키 |
| TOSS_BILLING_CLIENT_KEY / TOSS_BILLING_SECRET_KEY | KRW 자동결제 계약 MID의 **API 개별 연동** 키 |
| TOSS_USD_CLIENT_KEY / TOSS_USD_SECRET_KEY | PayPal USD MID **주문서형·결제창형** 키 |
| TOSS_PAYPAL_VARIANT | PayPal 주문서형 variantKey (기본 PAYPAL) |
| BILLING_MODE | off / test / live |
| BILLING_CARD, BILLING_TOSSPAY, BILLING_KAKAOPAY, BILLING_PAYPAL | 계약·검증을 마친 수단만 on |

테스트 모드에는 test_ 키만, 운영 모드에는 live_ 키만 허용한다. 테스트 결제는 운영 Plus 권한을 부여하지 않는다. 테스트 환경에서 구독자 화면은 `scripts/alerts-preview.mjs`의 로컬 회원 fixture로 확인한다.

## 결제 안전장치와 운영

- 서버에서 금액·통화·주문·사용자를 확인한다. 브라우저의 결제 성공 URL은 결제 증명이 아니다.
- 한 계정에 열린 주문 하나. 결제 승인 및 카드 청구는 같은 주문 ID와 멱등키를 재사용한다.
- 카드 재청구 전 주문 조회로 이전 결과부터 확인한다. 자동갱신은 기존 15분 cron에 연결돼 있고 월 말일은 다음 달 말일로 맞춘다.
- 청구 실패는 하루 뒤 같은 주문으로 재시도한다. 7일 뒤 자동갱신을 중단한다. 실패로 기간을 늘리지 않는다.
- 자동갱신 해지는 다음 청구를 끄고 결제한 기간은 남긴다. 계정 메뉴의 저장된 설정 지우기는 환경설정만 지우므로 구독에 영향을 주지 않는다. 이미 처리 중인 청구가 있으면 완료 후 다시 해지한다.
- 결제 내역은 개인 화면에만 제공한다. billing_key, customer_key는 내역/API 공개 응답에 포함하지 않는다. DB 및 Worker 비밀 접근은 관리자에게만 허용한다.
- 웹훅 주소: `https://gms-hub-votes.kwonth211.workers.dev/billing/webhook`. 토스 PAYMENT_STATUS_CHANGED 이벤트를 등록한다. 웹훅 본문을 믿지 않고 토스 결제 조회로 다시 확인한다. 취소/부분취소 시 해당 주문 권한을 회수한다.
- 환불은 가맹점 관리자에서 처리하고 웹훅 수신을 확인한다. 무응답/5xx 결제는 새 주문으로 임의 재결제하지 말고 토스 내역과 주문 ID를 대조한다.

## 출시 확인

- 실제 상점 테스트 키로 카드 등록·첫 결제·월 갱신·해지, 토스페이·카카오페이 승인/실패, PayPal Sandbox 승인/실패를 각각 실행한다.
- 운영 전에는 환불/중복 웹훅, 결제 중 브라우저 종료, 만료, 다른 계정 접근도 확인한다.
- 실제 가맹점 계약·키·환불정책·사업자 표기·약관 검토 완료 전 `live`로 바꾸지 않는다. 공개 예제 키로 실제 상점 검증을 대신하지 않는다.

## 매물 계산

최근 24시간의 판매 호가를 사용한다. 다른 판매자별 최저값 하나씩을 고르고 최소 5명의 중앙값에서 20% 이상 낮은 매물을 찾는다. 매물은 최근 2시간 안에 확인돼야 하며 판매/소멸 기록이 있으면 뺀다. 장비는 능력치와 강화 상태가 모두 같아야 하고 정보가 없으면 제외한다. 한 번에 최근 20,000개를 읽고 최대 60개를 보여 주며 5분간 캐시한다. 집계는 이 표시 범위 기준이다.

공식 문서:
- https://docs.tosspayments.com/guides/v2/billing/integration
- https://docs.tosspayments.com/sdk/v2/js/payment-direct
- https://docs.tosspayments.com/guides/v2/payment-widget/integration-paypal
- https://docs.tosspayments.com/reference
