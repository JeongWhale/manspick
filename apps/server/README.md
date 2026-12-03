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

운영 API에는 `DB`(D1)와 `BUCKET`(비공개 R2)을 바인딩합니다. 직원 이메일 로그인에는 승인된 발신 주소 `STAFF_EMAIL_FROM`, 허용할 회사 도메인 `STAFF_EMAIL_DOMAIN`, 어드민 HTTPS 주소 `STAFF_APP_ORIGIN`, 메일 바인딩 `EMAIL`이 필요합니다. 기존 고객 링크를 운영자가 재발급할 때 사용하는 기준 주소는 `CUSTOMER_APP_ORIGIN`입니다. 기존 예약 세션에 카카오·Google 계정을 연결하려면 공급자별 `KAKAO_CLIENT_ID`·`KAKAO_CLIENT_SECRET` 또는 `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET`을 설정하고 고객 앱의 `/social/kakao`·`/social/google` 콜백을 등록합니다. [운영 설정 예시](../../infra/wrangler.production.example.jsonc) · [환경 바인딩](src/runtime/env.ts)

새 주문은 개인 URL 발급 없이 접수됩니다. 공통 로그인 화면에서 소셜 로그인을 시연할 때는 `POST /api/auth/customer/demo`에 가상 계정의 `last4`를 보냅니다. 서버는 로컬·공개 고객 테스트 환경에서 지정된 시드 예약 두 건에만 고객 세션을 발급합니다. 세션의 촬영은 `GET /api/session`으로 확인합니다. 이전 버전에서 대기 중인 알림톡은 기존 설정으로 재시도합니다.

운영 전에는 회사 계정으로 로그인 메일 수신과 비활성화 후 기존 세션 차단을 확인합니다. D1 복구는 R2의 사진을 복구하지 않으므로 두 저장소를 함께 복원할 수 있어야 합니다. 장애 로그에는 요청 ID와 오류 코드만으로 추적할 수 있게 하고 전화번호·인증 토큰·고객 링크는 남기지 않습니다.

## 런타임과 배포 범위

랜딩의 `POST /api/pay/checkout`은 추천 가격표로 금액을 다시 계산한 다음 루시페이먼츠 결제창을 발급합니다. API Worker의 `LUCY_API_KEY`, `LUCY_MID`, `LUCY_NOTI_SECRET`이 모두 설정되어야 하며, 미설정 시 랜딩은 카카오톡 예약을 안내합니다. `LUCY_API_BASE` 기본값은 샌드박스 `https://dev.lucypayments.com`이고 운영 주소는 `https://pay.lucypayments.com`입니다.

가맹점 통보 URL은 고객이 접속하는 랜딩 도메인의 `/api/pay/notify`입니다. 신규 Worker 주소는 `https://manspick-landing.manspick.workers.dev/api/pay/notify`입니다. 커스텀 도메인을 이 Worker에 연결한 후에는 `https://www.manspick.co.kr/api/pay/notify`를 사용할 수 있습니다. 서버는 MID·HMAC-SHA256 서명·주문 금액을 확인하고 승인·취소를 운영 로그로 남깁니다. 이 통보로 고객 예약이나 수납 원장을 갱신하지 않습니다. 운영 전환에는 루시페이먼츠의 IP 허용과 가맹점 통보 URL 등록이 필요합니다.

운영 결제창을 발급할 때 익명 랜딩 세션과 주문을 연결합니다. 해당 주문의 최초 승인 통보가 맞춤설계 전환 지표에 반영됩니다. 직원용 `GET /api/analytics/metrics?days=7&device=all`은 최근 7일과 직전 7일을 한국 날짜로 비교합니다. 기간은 7·30일, 기기는 `all`·`mobile`·`desktop` 중 선택합니다.

직원 개인 카카오 알림은 직원별 수신자를 등록한 발송사 어댑터를 `STAFF_KAKAO`에 바인딩하고 `STAFF_KAKAO_START_AT`에 운영 시작 시각을 UTC 초 단위(`YYYY-MM-DDTHH:MM:SSZ`)로 지정하면 활성화됩니다. 0022 마이그레이션 후 생성되고 운영 시작 시각 이후에 기록된 배정·일정 확정 건만 5분 주기 작업이 전송합니다. 로컬·공개 테스트는 실제 발송을 하지 않습니다.

어댑터는 `POST /notifications`의 `staffId`를 해당 직원의 등록 수신자에 매핑합니다. 본문에 `template`(`assignment` 또는 `schedule_confirmed`)과 `bookingId`가 있으며, 확정 알림에는 `startsAt`과 `location`이 포함됩니다. 동일한 `Idempotency-Key`는 한 번만 처리하고 발송 요청을 수락했을 때만 2xx를 반환해야 합니다. Worker는 매번 현재 담당자·예약·직원 계정 상태를 확인합니다. 일시 장애는 최대 8회까지 시도하고, 영구 거절·시도 소진은 직원 수신함에 실패로 표시합니다.

- Worker가 isolate에서 Nest 앱을 한 번 부팅하고 `cloudflare:node`의 `handleAsNodeRequest()`로 Express에 요청을 전달합니다. 원본 Fetch 요청과 바인딩은 `AsyncLocalStorage`로 요청마다 분리합니다. Origin과 접근 권한을 먼저 확인한 뒤 본문을 한 번만 읽습니다. [Worker 진입점](src/runtime/worker-handler.ts) · [HTTP 설정](src/http/app.ts)
- Wrangler 빌드는 생성자 타입의 decorator metadata를 생성하지 않습니다. 의존성은 명시적 `@Inject()` 또는 factory provider로 주입합니다. 기능 모듈과 전역 가드·예외 필터는 앱 모듈에서 조립합니다. [앱 모듈](src/app.module.ts)
- 서버는 Workers의 Node HTTP 호환 계층에서 실행합니다. 번들 검사 후 실제 환경에서 상태 확인, 로그인, 보호된 파일 다운로드를 점검합니다. [로컬 Wrangler 설정](../../infra/wrangler.jsonc) · [Node HTTP 어댑터 테스트](../../tests/nest-http.test.ts)

## 인증과 업무 변경

고객 접수·진행 요약·설문·일정 재조율, 직원 수기 등록·배정·메모, 운영 설정의 경로와 재시도 규칙은 [예약 API](../../docs/api-design.md)에서 확인합니다.

- 대표·운영 직원·디렉터는 전체 촬영 조회, 직원 계정 관리, 운영 설정 변경과 지표 조회 권한을 공유합니다. 고객은 자기 촬영에 접근하며 디렉터 개인 목록은 본인 배정 건을 표시합니다. [세션 및 가드](src/http/access.ts) · [촬영 조회 범위](src/shoots/access.ts) · [응답 필터](src/shoots/queries.ts)
- 모든 직원은 아이디·비밀번호로 로그인하고 현재 비밀번호를 확인한 뒤 새 비밀번호로 변경합니다. 변경 시 해당 직원의 모든 로그인 세션과 미사용 이메일 링크를 폐기합니다. DB에는 직원별 salt를 포함한 PBKDF2 해시를 보관합니다. [직원 인증](src/security/staff-login.ts)
- 운영에서 첫 대표를 지정할 때는 DB 관리자가 신원을 확인한 활성 직원의 ID로 한 행을 지정합니다. 한 트랜잭션에서 `role='admin'`, `is_ceo=1`을 설정하고 `auth_version`을 1 증가시킵니다. 해당 직원은 기존 회사 이메일 로그인으로 계정 관리에 접근할 수 있습니다. 아이디 로그인도 허용하려면 같은 트랜잭션에서 `username`과 `hashStaffPassword`로 만든 `password_hash`를 지정합니다. 운영용 초기 비밀번호는 개별 발급합니다. [해시 함수](src/security/crypto.ts)
- 기존 로컬 DB에는 `node scripts/init-db.mjs --staff-credentials`로 가상 직원 세 명의 자격을 추가합니다. 대표는 `ceo`, 운영직원은 `staff`, 디렉터는 `director`이며 초기 비밀번호는 각각 아이디와 같습니다. 이 명령은 직원이 변경한 비밀번호를 보존합니다. 세 가상 계정의 비밀번호를 아이디와 같은 값으로 되돌리려면 `node scripts/init-db.mjs --reset-demo-passwords`를 실행합니다.
- 운영자가 고객 상세에서 개인 링크를 재발급하면 이전 링크와 해당 촬영의 고객 세션이 무효화됩니다. 직원 계정을 비활성화하거나 역할을 바꾸면 세션과 미사용 로그인 링크를 폐기하고 감사 이력을 남깁니다. [고객 링크](src/security/customer-link.ts) · [직원 계정](src/security/staff-accounts.ts)
- 업무 명령은 역할·입력·현재 상태를 확인해 SQL을 준비합니다. 서버는 촬영 버전과 명령별 조건을 재확인하고 업무 변경·버전 증가·진행 이력을 같은 D1 batch에 저장합니다. [업무 명령](src/shoots/actions.ts) · [원자적 저장](src/database/mutations.ts)
- 서버가 파일의 촬영 소유권과 종류별 공개 범위를 검사한 뒤 비공개 R2 객체를 스트리밍합니다. 내부 사진은 권한 있는 직원만 열람합니다. 업로드는 실제 이미지 형식과 크기를 검사하며 D1 기록 저장에 실패하면 해당 요청이 올린 R2 객체를 정리합니다. [파일 접근](src/files/access.ts) · [업로드와 재시도](src/files/uploads.ts)

## 통합 테스트 환경

기존 `manspick-db`에 저장소의 미적용 마이그레이션을 순서대로 적용합니다. 0025는 같은 D1 안에 `staff_demo_` 접두사를 가진 업무 테이블·뷰·트리거를 만들고 가상 직원·예약·일정·사진을 한 번 등록합니다. D1의 마이그레이션 이력이 재적용을 막아 체험 중에 저장한 값을 보존합니다. 이후 업무 스키마를 바꿀 때는 새 마이그레이션에서 체험 테이블에도 해당 변경을 적용합니다. [직원 체험 마이그레이션](../../infra/migrations/0025_staff_demo_workspace.sql) · [격리 검사](../../tests/staff-demo-schema.test.ts)

직원 체험에는 [공개 로그인 계정](../../infra/fixtures/production-staff-accounts.sql)을 등록하고 운영 API에 `STAFF_FIXTURE_LOGIN=true`를 설정합니다. 대표·운영직원·디렉터는 같은 가상 예약을 보며 공통 운영 메뉴를 사용합니다. 배정된 디렉터는 일정 확정과 현장 기록도 처리합니다. 체험 사진은 같은 D1의 `staff_demo_file_chunks`에, 알림 이력은 체험 테이블에 저장됩니다. 세 공개 로그인은 계속 사용할 수 있도록 계정 정보 변경을 제한합니다.

고객 체험은 별도로 [고객 시드](../../infra/fixtures/production-customer-pages.sql)를 등록하고 `CUSTOMER_FIXTURE_LOGIN=true`를 설정합니다. [앱별 운영 주소](../../README.md)
