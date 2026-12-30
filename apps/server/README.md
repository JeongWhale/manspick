# @manspick/server

랜딩·고객·어드민 앱이 공유하는 NestJS API Worker입니다. 각 앱의 `/api` 프록시가 `MANSPICK_API` 서비스 바인딩으로 요청을 보내면 서버가 인증·권한을 확인하고 D1의 예약 데이터와 비공개 R2 파일을 처리합니다. [제품 요구사항](../../docs/product-requirements.md) · [예약 DB 관계도](../../docs/database.md)

## 환경과 검사

저장소 루트에서 실행합니다. 빈 로컬 DB는 최초 한 번만 `yarn db:init`으로 스키마와 가상 데이터를 준비합니다. **기존 DB에는** 아래 명령으로 미적용 스키마만 반영합니다. 로컬 D1·R2의 저장 위치는 `.local/state`입니다.

```sh
yarn wrangler d1 migrations apply manspick-local --local --config infra/wrangler.jsonc --persist-to .local/state
yarn dev:server
```

서버 상태는 [로컬 API 상태 확인](http://127.0.0.1:8787/api/health)에서 봅니다. 아래 검사는 저장소 루트에서 실행합니다.

| 명령                                        | 확인하는 항목                                                 |
| ------------------------------------------- | ------------------------------------------------------------- |
| `yarn workspace @manspick/server typecheck` | 서버 TypeScript 타입                                          |
| `yarn test`                                 | Nest·Express 컨트롤러, 가드, 업무 규칙, 데이터 접근 회귀 검사 |
| `yarn workspace @manspick/server build`     | Wrangler dry-run으로 Worker 번들 생성                         |
| `yarn test:local`                           | `yarn dev` 실행 중인 로컬 Worker·화면 앱·D1·R2 통합 경로      |

운영 API에는 `DB`(D1)와 `BUCKET`(비공개 R2)을 바인딩합니다. 직원 이메일 로그인에는 승인된 발신 주소 `STAFF_EMAIL_FROM`, 허용할 회사 도메인 `STAFF_EMAIL_DOMAIN`, 어드민 HTTPS 주소 `STAFF_APP_ORIGIN`, 메일 바인딩 `EMAIL`이 필요합니다. 기존 고객 링크를 운영자가 재발급할 때 사용하는 기준 주소는 `CUSTOMER_APP_ORIGIN`입니다. 공통 로그인 화면의 카카오·네이버·Google 가입·로그인과 기존 예약 세션의 계정 연결에는 공급자별 `KAKAO_CLIENT_ID`·`KAKAO_CLIENT_SECRET`, `NAVER_CLIENT_ID`·`NAVER_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET`을 설정하고 고객 앱의 `/social/kakao`·`/social/naver`·`/social/google` 콜백을 등록합니다. 처음 가입한 고객은 예약이 없어도 휴대전화로 받은 인증번호를 입력해야 가입되므로, 운영에서는 아래 `SOLAPI_TEMPLATE_SIGNUP_CODE` 알림톡도 설정해야 합니다. 로컬 시연에서는 알림톡 대신 화면에 인증번호를 표시합니다. [운영 설정 예시](../../infra/wrangler.production.example.jsonc) · [환경 바인딩](src/runtime/env.ts)

새 주문은 개인 URL 발급 없이 접수됩니다. 공통 로그인 화면에서 소셜 로그인을 시연할 때는 `POST /api/auth/customer/demo`에 가상 계정의 `last4`를 보냅니다. 서버는 로컬·공개 고객 테스트 환경에서 지정된 시드 예약 두 건에만 고객 세션을 발급합니다. 세션의 촬영은 `GET /api/session`으로 확인합니다. 이전 버전에서 대기 중인 알림톡은 기존 설정으로 재시도합니다.

운영 전에는 회사 계정으로 로그인 메일 수신과 비활성화 후 기존 세션 차단을 확인합니다. D1 복구는 R2의 사진을 복구하지 않으므로 두 저장소를 함께 복원할 수 있어야 합니다. 장애 로그에는 요청 ID와 오류 코드만으로 추적할 수 있게 하고 전화번호·인증 토큰·고객 링크는 남기지 않습니다.

## 런타임과 배포 범위

랜딩의 `GET /api/pay/providers`는 화면에 표시할 결제사와 설정이 완료된 결제사를 반환합니다. 기본값 `PAY_PROVIDER=both`에서는 루시페이먼츠·코밴 버튼이 각각 표시됩니다. 각 버튼은 선택한 결제사로만 연결되며 준비 중인 결제사는 안내 창을 엽니다. `PAY_PROVIDER=lucy` 또는 `kovan`이면 결제 버튼 하나를 표시합니다. `POST /api/pay/checkout`은 추천 가격표로 금액을 다시 계산하고, 주 결제사의 설정이 없거나 결제창 발급에 실패하면 설정이 완료된 예비 결제사로 전환합니다.

| 결제사       | API Worker 설정                                                                                                                                                   | 가맹점 통보 경로        |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| 루시페이먼츠 | `LUCY_API_KEY`, `LUCY_MID`, `LUCY_NOTI_SECRET`. `LUCY_API_BASE` 기본값은 샌드박스 `https://dev.lucypayments.com`이며 운영은 `https://pay.lucypayments.com`입니다. | `/api/pay/notify`       |
| 코밴(KOVAN)  | `KOVAN_API_KEY`, `KOVAN_MID`, 계약 시 전달받은 HTTPS 결제 서버 `KOVAN_PAY_URL`. `KOVAN_PAY_GROUP`은 `TOT`, `KOVAN_PAY_TYPE`은 `CC`가 기본입니다.                  | `/api/pay/kovan-notify` |

가맹점 통보 URL은 고객이 접속하는 [랜딩 도메인](https://manspick-landing.manspick.workers.dev)에 위 경로를 붙여 결제사에 등록합니다. 루시페이먼츠 운영 전환에는 결제사의 IP 허용이 필요합니다. 코밴은 주문번호·시각·금액에 HMAC 서명을 붙인 폼으로 PC·모바일 결제창을 엽니다. 결과 복귀 주소 `/api/pay/kovan-return`은 요청마다 전달합니다. 코밴에서 서명을 생략하는 결제수단은 주문 금액이 맞으면 고객에게 확인 중으로 표시하며, 운영자는 결제사 관리자에서 승인 여부를 확인합니다.

발급한 주문의 서명된 최초 승인 통보는 비회원 고객과 일정 미정 예약을 한 번 만들고 직원 보드·고객 검색에 표시합니다. 로컬에서는 `cp infra/.dev.vars.example infra/.dev.vars`로 가짜 코밴 설정을 넣고 `yarn dev`를 다시 실행한 뒤 `yarn pay:simulate --name 김테스트 --phone 01012345678`로 결제창 발급과 승인 통보를 시연합니다. 어드민(`localhost:3002`)에 `director1`로 로그인해 고객 검색에서 확인합니다. 스크립트는 로컬 API에만 요청합니다. [승인 예약 접수](src/booking/landing-booking.ts) · [시연 스크립트](../../scripts/simulate-landing-payment.mjs)

운영 결제창을 발급할 때 익명 랜딩 세션과 주문을 연결합니다. 해당 주문의 최초 승인 통보가 맞춤설계 전환 지표에 반영됩니다. 직원용 `GET /api/analytics/metrics?days=7&device=all`은 최근 7일과 직전 7일을 한국 날짜로 비교합니다. 기간은 7·30일, 기기는 `all`·`mobile`·`desktop` 중 선택합니다.

- Worker가 isolate에서 Nest 앱을 한 번 부팅하고 `cloudflare:node`의 `handleAsNodeRequest()`로 Express에 요청을 전달합니다. 원본 Fetch 요청과 바인딩은 `AsyncLocalStorage`로 요청마다 분리합니다. Origin과 접근 권한을 먼저 확인한 뒤 본문을 한 번만 읽습니다. [Worker 진입점](src/runtime/worker-handler.ts) · [HTTP 설정](src/http/app.ts)
- Wrangler 빌드는 생성자 타입의 decorator metadata를 생성하지 않습니다. 의존성은 명시적 `@Inject()` 또는 factory provider로 주입합니다. 기능 모듈과 전역 가드·예외 필터는 앱 모듈에서 조립합니다. [앱 모듈](src/app.module.ts)
- 서버는 Workers의 Node HTTP 호환 계층에서 실행합니다. 번들 검사 후 실제 환경에서 상태 확인, 로그인, 보호된 파일 다운로드를 점검합니다. [로컬 Wrangler 설정](../../infra/wrangler.jsonc) · [Node HTTP 어댑터 테스트](../../tests/nest-http.test.ts)

## 솔라피 카카오 알림톡

API Worker가 솔라피로 정보성 카카오 알림톡(`ATA`)을 보냅니다. 자동 발송 대상은 직원의 촬영 배정과 일정 확정입니다. 이전 버전에서 대기 중인 고객 예약 링크도 처리합니다. 프로필 촬영·패션 컨설팅 고객 안내는 직원이 어드민에서 수신자와 본문을 확인한 후 발송합니다. SMS 대체발송은 꺼 두었습니다. [솔라피 알림톡 규격](https://solapi.com/developers/api/messages-ata)

### 운영 설정

1. 솔라피에 카카오 비즈니스 채널을 연동해 `pfId`를 발급받고 사용할 템플릿의 검수를 마칩니다. 아래 변수명은 대소문자와 `#{…}` 표기까지 승인본과 일치해야 합니다. [솔라피 채널·템플릿 등록 안내](https://guide.solapi.com/f32847ef-390e-4d1f-a724-e2d019d7901e)
2. 운영 D1에 [0030 마이그레이션](../../infra/migrations/0030_solapi_deliveries.sql)까지 적용하고, API Worker에 `SOLAPI_API_KEY`와 `SOLAPI_API_SECRET`을 각각 secret으로 등록합니다. 예를 들어 `yarn wrangler secret put SOLAPI_API_SECRET --config infra/wrangler.production.jsonc`를 실행하면 값을 입력할 수 있습니다. Worker가 요청마다 시각과 난수로 HMAC-SHA256 서명을 생성합니다. [솔라피 인증](https://solapi.com/developers/api/authentication-api-key)
3. Worker 변수 `SOLAPI_PF_ID`에는 채널 ID를, 아래 각 변수에는 승인된 템플릿 ID를 지정합니다. 직원용은 두 템플릿을 함께 설정합니다. [설정 예시](../../infra/wrangler.production.example.jsonc)

| 발송 대상             | 템플릿 ID 설정                       | 승인본에서 사용할 변수                                  |
| --------------------- | ------------------------------------ | ------------------------------------------------------- |
| 직원 배정             | `SOLAPI_TEMPLATE_ASSIGNMENT`         | `#{bookingId}`                                          |
| 직원 일정 확정        | `SOLAPI_TEMPLATE_SCHEDULE_CONFIRMED` | `#{bookingId}`, `#{startsAt}`(서울 시간), `#{location}` |
| 이전 주문의 예약 링크 | `SOLAPI_TEMPLATE_BOOKING_RECEIVED`   | `#{url}`(전체 URL)                                      |
| 고객 가입 인증번호    | `SOLAPI_TEMPLATE_SIGNUP_CODE`        | `#{인증번호}`(6자리, 5분 유효)                          |

직원용 수신 번호는 어드민 직원 관리의 "알림 번호"로 직원 계정(`staff.phone`)에 등록하며, 발송할 때마다 계정에서 읽으므로 새 직원도 재배포 없이 받습니다. 계정에 번호가 없는 직원은 이전 기간 동안 `SOLAPI_STAFF_RECIPIENTS` secret(직원 ID와 휴대전화의 JSON 객체, 예시 `{"staff-123":"01000000001"}`)의 번호로 받고, 둘 다 없으면 해당 알림은 실패로 남습니다. `STAFF_KAKAO_START_AT`은 UTC 초 단위(`YYYY-MM-DDTHH:MM:SSZ`)로 지정합니다. 5분 주기 작업은 이 시각 이후의 알림에서 현재 배정을 확인한 뒤 직원 번호로 보냅니다. 과거 주문의 링크를 처리하려면 기존 암호문을 열 수 있는 `BOOKING_LINK_ENCRYPTION_KEY`도 필요합니다.

기존 서비스 바인딩(`STAFF_KAKAO`, `KAKAO_ALIMTALK`)을 사용하는 환경에서는 해당 바인딩이 신규 건에 우선합니다. 전환 시 기존 어댑터의 대기 건을 먼저 마친 후 바인딩을 제거합니다. 이미 한 번 시도한 건은 최초 발송사에 고정됩니다.

### 다른 서버 기능에서 호출하기

고객 수동 발송에는 [0033 마이그레이션](../../infra/migrations/0033_service_kakao_templates.sql)과 솔라피 채널·API 자격증명이 필요합니다. 어드민 운영 설정에서 DB 문구에 해당하는 승인 ID를 연결합니다. 노션에서 가져온 문구는 처음에 모두 승인 ID가 비어 있습니다. 각 승인본의 본문과 변수명을 대조하고 검수를 마친 정보성 문구만 연결합니다. 미리보기에서 예약·고객 정보와 직원 입력값을 치환합니다. 크몽 후기와 모두의 지인 이벤트는 카카오채널 상담에서 보냅니다. [어드민 사용법](../../docs/product-requirements.md#프로필-촬영패션-컨설팅-응대-매뉴얼)

서버에서 발송할 업무 이벤트와 수신자를 결정한 뒤 공용 함수를 호출합니다. 수신번호는 국내 `010` 휴대전화 번호를 사용하며 하이픈 표기와 `+82 10` 표기도 지원합니다. 같은 일정 변경을 재처리할 때는 저장해 둔 이벤트 ID와 수신자 ID로 같은 `deliveryKey`를 구성합니다. 실제로 일정이 다시 바뀌면 새 이벤트 ID를 씁니다. 키는 100자 이하의 내부 식별자로 정하고, 전화번호나 개인 링크는 넣지 않습니다. [공용 발송 함수](src/notifications/send-alimtalk.ts)

```ts
import { sendAlimtalk } from '../notifications/send-alimtalk.ts';

const result = await sendAlimtalk(env, {
  deliveryKey: `schedule:${event.id}:${recipient.id}`,
  to: recipient.phone,
  templateId: approvedTemplateId,
  variables: { '#{bookingId}': booking.id, '#{startsAt}': startsAtLabel, '#{location}': location },
});
```

| `result.status` | 호출자가 할 일                                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `accepted`      | `groupId`와 `messageId`로 솔라피 접수를 추적합니다. 최종 발송 결과는 솔라피 내역에서 확인합니다.                       |
| `retryable`     | 대기열에서 같은 키·수신자·변수로 나중에 재시도합니다. 요청 한도 초과 또는 다른 실행이 접수 중인 경우입니다.            |
| `rejected`      | 오류 코드를 확인합니다. 수신번호·템플릿 거절, 동일 키에 다른 내용 사용 등이 해당합니다.                                |
| `unknown`       | 자동 발송을 멈춥니다. 솔라피 내역을 해당 시각과 수신번호로 조회한 뒤 메시지의 `customFields.deliveryKey`를 대조합니다. |
| `disabled`      | 발송 환경과 자격 증명을 확인합니다. 로컬·체험·테스트 환경은 요청을 보내지 않습니다.                                    |

접수 응답을 잃거나 Worker가 전송 중 종료되더라도 같은 키로 두 번째 요청을 보내지 않습니다. D1의 `solapi_deliveries`에서 `unknown` 또는 오래된 `submitting` 건을 찾을 수 있습니다. 솔라피 상태 코드 `2000`은 정상 접수, `4000`은 정상 발송 완료를 뜻합니다. [메시지 발송 응답](https://solapi.com/developers/api/messages) · [솔라피 발송 내역 조회](https://solapi.com/developers/api/msg-getList) · [상태 코드](https://solapi.com/developers/api/msg-groups-getGroupMessageList)

## 인증과 업무 변경

고객 접수·진행 요약·설문·일정 재조율, 직원 수기 등록·배정·메모, 운영 설정의 경로와 재시도 규칙은 [예약 API](../../docs/api-design.md)에서 확인합니다.

- 대표·운영 직원·디렉터는 전체 촬영 조회, 직원 계정 관리, 운영 설정 변경과 지표 조회 권한을 공유합니다. 고객은 자기 촬영에 접근하며 디렉터 개인 목록은 본인 배정 건을 표시합니다. [세션 및 가드](src/http/access.ts) · [촬영 조회 범위](src/shoots/access.ts) · [응답 필터](src/shoots/queries.ts)
- 모든 직원은 아이디·비밀번호로 로그인하고 현재 비밀번호를 확인한 뒤 새 비밀번호로 변경합니다. 변경 시 해당 직원의 모든 로그인 세션과 미사용 이메일 링크를 폐기합니다. DB에는 직원별 salt를 포함한 PBKDF2 해시를 보관합니다. [직원 인증](src/security/staff-login.ts)
- 운영에서 첫 대표를 지정할 때는 DB 관리자가 신원을 확인한 활성 직원의 ID로 한 행을 지정합니다. 한 트랜잭션에서 `role='admin'`, `is_ceo=1`을 설정하고 `auth_version`을 1 증가시킵니다. 해당 직원은 기존 회사 이메일 로그인으로 계정 관리에 접근할 수 있습니다. 아이디 로그인도 허용하려면 같은 트랜잭션에서 `username`과 `hashStaffPassword`로 만든 `password_hash`를 지정합니다. 운영용 초기 비밀번호는 개별 발급합니다. [해시 함수](src/security/crypto.ts)
- 기존 로컬 DB에는 `yarn db:demo`로 진행 보드의 가상 고객과 디렉터별 촬영 일정을 추가합니다. 가상 촬영의 CS 담당자로 배정된 대표와 운영 직원도 자신의 담당 알림을 받습니다. 로컬 계정은 `ceo`, `staff`, `director1`, `director2`이며 초기 비밀번호는 아이디와 같습니다. 이전 `director` 로그인은 `director1`으로 교체되고 기존 촬영 배정은 유지됩니다. 가상 계정의 비밀번호를 초기화하려면 `node scripts/init-db.mjs --reset-demo-passwords`를 실행합니다.
- 운영자가 고객 상세에서 개인 링크를 재발급하면 이전 링크와 해당 촬영의 고객 세션이 무효화됩니다. 직원 계정을 비활성화하거나 역할을 바꾸면 세션과 미사용 로그인 링크를 폐기하고 감사 이력을 남깁니다. [고객 링크](src/security/customer-link.ts) · [직원 계정](src/security/staff-accounts.ts)
- 업무 명령은 역할·입력·현재 상태를 확인해 SQL을 준비합니다. 서버는 촬영 버전과 명령별 조건을 재확인하고 업무 변경·버전 증가·진행 이력을 같은 D1 batch에 저장합니다. [업무 명령](src/shoots/actions.ts) · [원자적 저장](src/database/mutations.ts)
- 서버가 파일의 촬영 소유권과 종류별 공개 범위를 검사한 뒤 비공개 R2 객체를 스트리밍합니다. 내부 사진은 권한 있는 직원만 열람합니다. 업로드는 실제 이미지 형식과 크기를 검사하며 D1 기록 저장에 실패하면 해당 요청이 올린 R2 객체를 정리합니다. [파일 접근](src/files/access.ts) · [업로드와 재시도](src/files/uploads.ts)

## 통합 테스트 환경

기존 `manspick-db`에 저장소의 미적용 마이그레이션을 순서대로 적용합니다. 0025는 같은 D1 안에 `staff_demo_` 접두사를 가진 업무 테이블·뷰·트리거를 만들고 가상 직원·예약·일정·사진을 한 번 등록합니다. D1의 마이그레이션 이력이 재적용을 막아 체험 중에 저장한 값을 보존합니다. 0025를 만들 때 사용한 생성기와 사진 원본은 Git 커밋 `d863685`에서 확인할 수 있습니다. 이후 업무 스키마를 바꿀 때는 새 마이그레이션에서 체험 테이블에도 해당 변경을 적용합니다. [직원 체험 마이그레이션](../../infra/migrations/0025_staff_demo_workspace.sql) · [격리 검사](../../tests/staff-demo-schema.test.ts)

직원 체험에는 [공개 로그인 계정](../../infra/fixtures/production-staff-accounts.sql)을 등록하고 운영 API에 `STAFF_FIXTURE_LOGIN=true`를 설정합니다. 대표·운영직원·디렉터는 같은 가상 예약을 보며 공통 운영 메뉴를 사용합니다. 배정된 디렉터는 일정 확정과 현장 기록도 처리합니다. 체험 사진은 같은 D1의 `staff_demo_file_chunks`에, 알림 이력은 체험 테이블에 저장됩니다. 세 공개 로그인은 계속 사용할 수 있도록 계정 정보 변경을 제한합니다.

고객 체험은 별도로 [고객 시드](../../infra/fixtures/production-customer-pages.sql)를 등록하고 `CUSTOMER_FIXTURE_LOGIN=true`를 설정합니다. [앱별 운영 주소](../../README.md)
