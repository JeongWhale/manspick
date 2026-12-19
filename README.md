# 맨즈픽 OS 인수인계

맨즈픽 OS는 촬영 상품 주문, 고객 설문, 디렉터 배정과 일정 확정, 촬영 진행과 안내를 관리한다. 아래 아키텍처는 2026년 12월 10일 저장소의 운영 배포 설정을 기준으로 한다. 인수자는 아래 안내로 로컬에서 서비스를 실행하고, 고객사 계정으로 확인해야 하는 항목은 **인계 당일 확인표**에서 따로 기록할 수 있다.

| 읽는 순서                                                                                                                         | 확인할 내용                                                           |
| --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1. [제품·업무·검수](docs/product-requirements.md)                                                                                 | 고객·직원 화면 경로, 현재 동작, 계약상 남은 확인 항목과 검수 시나리오 |
| 2. [DB 구조](docs/database.md) · [Figma DB](https://www.figma.com/design/1wxVQ9fpdu2S6Z5CvmupgI/Untitled?node-id=4-16)            | 주문과 예약, 운영·직원 체험 데이터, 사진과 파일, 최신 마이그레이션    |
| 3. [API 명세](docs/api-design.md) · [Figma API 최신판](https://www.figma.com/design/1wxVQ9fpdu2S6Z5CvmupgI/Untitled?node-id=65-2) | 현재 서버의 90개 경로·권한·요청·응답·실패 조건                        |
| 4. [서버 운영](apps/server/README.md) · [디자인 시스템](packages/design-system/README.md)                                         | 배포·외부 연동·장애 처리, 공통 UI·자산·라이선스                       |

Figma의 API 페이지에는 11월 29일자 59개 경로 표도 남아 있다. 위 링크는 12월 8일자 82개 경로 표를 직접 연다. 고객사 Figma 팀으로 옮길 때는 [편집용 SVG 원본](output/figma/manspick-api-reference.svg)도 사용할 수 있다.

## 프로젝트 아키텍처

맨즈픽 OS는 하나의 Yarn 모노레포에서 개발하고, Cloudflare에는 **화면을 제공하는 Worker 3개와 업무를 처리하는 비공개 API Worker 1개**로 나누어 배포한다.

![브라우저가 랜딩·고객·어드민 화면에 접속하면 각 화면이 서비스 바인딩으로 공통 API를 호출한다. API는 D1에서 업무 데이터를, 비공개 R2에서 첨부 파일을 읽고 쓴다.](docs/assets/architecture.svg)

| 서비스                               | 운영 Worker        | 담당하는 일                                                                      |
| ------------------------------------ | ------------------ | -------------------------------------------------------------------------------- |
| [랜딩](apps/frontend-landing-page/)  | `manspick-landing` | 방문자에게 촬영 상품을 소개하고 상담·결제 진입점을 제공한다.                     |
| [고객](apps/frontend-customer-page/) | `manspick-user`    | 고객이 주문하고, 설문을 입력하고, 촬영 일정과 진행 상태를 확인한다.              |
| [어드민](apps/frontend-admin-page/)  | `manspick-admin`   | 직원이 고객 보드에서 예약을 관리하고 디렉터 배정·일정 확정·촬영 진행을 처리한다. |
| [공통 API](apps/server/)             | `manspick-api`     | NestJS가 인증과 접근 권한을 확인하고 주문·예약·파일을 처리한다.                  |

세 프런트엔드는 **Next.js App Router**로 작성하고 Vinext와 Vite로 빌드한다. 브라우저가 현재 화면 주소의 `/api/…`를 호출하면, 해당 화면의 Worker가 `MANSPICK_API`라는 **서비스 바인딩**으로 API Worker에 요청을 전달한다. 서비스 바인딩은 두 Worker가 Cloudflare 내부에서 직접 통신하는 연결이다. [공통 프록시](packages/web/src/proxy/proxy-request.ts) · [API 운영 설정](infra/wrangler.production.jsonc)

예를 들어 고객이 설문 사진을 올리면 API는 해당 고객의 촬영인지 확인하고, **D1** 데이터베이스(`manspick-db`)에 촬영 ID와 파일의 저장 위치를 기록한다. 이미지 본문은 비공개 **R2** 버킷(`manspick-media`)에 보관한다. 직원이 사진을 열 때도 API가 열람 권한을 확인한 뒤 파일을 반환한다. [파일 처리 코드](apps/server/src/files/uploads.ts) · [DB 구조](docs/database.md)

## 로컬에서 시작

[package.json](package.json)에 지정한 Node.js 24.22.0 이상 24.x 또는 26.12.0 이상 26.x와 Yarn 4.18.1을 사용한다. 저장소 루트에서 실행한다.

```sh
yarn install --immutable
yarn db:init
yarn dev
```

`yarn db:init`은 **빈 로컬 DB**를 준비할 때 한 번 실행한다. 데이터는 `.local/state`에 남는다. 기존 DB는 [로컬 마이그레이션 명령](apps/server/README.md#환경과-검사)으로 갱신하고 테스트 데이터가 필요하면 `yarn db:demo`를 사용한다.

| 서비스   | 로컬 진입                                                                   | 개별 실행                           | 운영 설정의 주소                                                                                                                |
| -------- | --------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 랜딩     | [localhost:3000](http://localhost:3000)                                     | `yarn dev:landing-page`             | [홈페이지](https://www.manspick.co.kr)                                                                                          |
| 고객     | [localhost:3001/order](http://localhost:3001/order)                         | `yarn dev:customer-page`            | [주문](https://manspick-user.manspick.workers.dev/order) · [고객 로그인](https://manspick-user.manspick.workers.dev/user/login) |
| 어드민   | [localhost:3002](http://localhost:3002)                                     | `yarn dev:admin-page`               | [직원 로그인](https://manspick-admin.manspick.workers.dev/)                                                                     |
| 공통 API | [127.0.0.1:8787/api/health](http://127.0.0.1:8787/api/health)               | `yarn dev:server`                   | 비공개 Worker `manspick-api`                                                                                                    |
| UI 개발  | [Storybook](http://127.0.0.1:6006/) · [공통 상단 바](http://localhost:3003) | `yarn storybook` · `yarn dev:empty` | 개발용                                                                                                                          |

GitHub Actions [검사](.github/workflows/check-and-deploy.yml)는 PR과 `main`·`claude/**` 푸시마다 Node 24에서 `yarn install --immutable` 후 `yarn typecheck`, `yarn lint`, `yarn format:check`, `yarn test`, `yarn build`와 `yarn storybook:test`를 실행한다. 어드민·고객·랜딩 브라우저 검사(`yarn test:admin`)는 `yarn dev`를 띄운 뒤 실행하는 별도 job이며, 현재 실패하는 항목이 있어 Actions 탭의 직접 실행(workflow_dispatch)으로만 돌린다. 워크플로는 저장소 읽기 권한만 쓰고 시크릿과 배포 단계가 없다.

로컬 고객 로그인에서 가상 계정 `1001`(설문 대기) 또는 `1002`(촬영 준비)를 선택할 수 있다. 어드민 개발 로그인 화면에는 역할별 초기 체험 계정이 표시된다. 로컬 초기 자격증명 파일은 `.local/staff-credentials.json`이다. 체험 공간에는 다른 체험자에게 보여도 되는 가상 정보만 입력한다. [체험 설정](apps/server/README.md#통합-테스트-환경)

## 검수와 배포

1. 사용한 Git 커밋과 빌드 환경을 기록한다. 저장소 루트에서 `yarn typecheck`, `yarn lint`, `yarn format:check`, `yarn test`, `yarn build`를 실행한다. `yarn dev`를 별도 터미널에서 실행한 상태에서 `yarn test:local`로 화면·API·로컬 D1/R2를 함께 확인한다.
2. 아래 대표 검사는 Playwright 브라우저가 준비된 로컬 환경에서 실행한다. 랜딩 검사의 폼 제출과 어드민의 수기 등록 브라우저 검사는 테스트 응답을 사용한다. SSG·검색 검사는 [빌드 프리뷰 검사](tests/landing-static.browser.test.mjs)에 맞춰 `LANDING_BUILD_ROOT`와 `LANDING_APP_URL`을 지정한다. 검색 허용 빌드 검수에는 `LANDING_INDEXABLE=true`를 사용한다.
3. 운영 배포 전 고객사 계정의 대상 Worker, D1, R2와 미적용 마이그레이션을 대조한다. 서버 CLI는 `yarn wrangler login`, 화면 CLI는 `yarn cf:login`을 사용한다. API와 화면이 같은 스키마를 읽는지 확인한 뒤 `yarn deploy server`와 대상 화면의 `yarn deploy landing-page`, `yarn deploy customer-page`, `yarn deploy admin-page`를 실행한다. GitHub Actions는 검사만 하고 배포하지 않는다. 새 도메인에서는 DNS, 리디렉션, 인증 콜백과 PG 통보 주소도 함께 검수한다. 고객 로그인 쿠키는 주소(호스트)별로 저장되므로, 랜딩 상단바와 결제 화면이 로그인 상태를 알려면 랜딩과 고객 앱(`/user`)을 같은 도메인으로 묶고 랜딩 빌드의 `NEXT_PUBLIC_CUSTOMER_APP_ORIGIN`을 빈 값으로 둔다.
4. 배포 후 랜딩 페이지·모바일 상담, 고객 로그인·설문 저장, 어드민 로그인·보드, 승인된 테스트 고객의 비공개 사진 열람을 확인한다. 실제 결제·환불·카카오톡 도달은 고객사와 합의한 테스트 주문·수신번호로 별도 검수한다.

```powershell
$env:LANDING_APP_URL = 'http://127.0.0.1:3000'
$env:CUSTOMER_APP_URL = 'http://127.0.0.1:3001'
$env:ADMIN_APP_URL = 'http://127.0.0.1:3002'
node --test --test-concurrency=1 tests/landing.browser.test.mjs tests/landing-site.browser.test.mjs tests/landing-media.browser.test.mjs tests/landing-fonts.browser.test.mjs tests/landing-checkout.browser.test.mjs tests/landing-analytics.browser.test.mjs
node --test tests/customer-navigation.browser.test.mjs
node --test tests/manual-registration.browser.test.mjs tests/admin-schedule.browser.test.mjs tests/admin-landing-metrics.browser.test.mjs
```

### 운영 전 결정할 사항

- 저장소의 [운영 설정](infra/wrangler.production.jsonc)에는 `BOOKING_TEST_CHECKOUT=true`(고객 주문 모의 승인), `CUSTOMER_FIXTURE_LOGIN=true`(지정된 가상 고객 로그인), `STAFF_FIXTURE_LOGIN=true`(공유 직원 체험)가 설정돼 있다. 인수자가 실제 배포값을 대조하고 체험 제공 기간과 종료 시점을 정한다. 고객 체험 UI를 끌 때는 `MANSPICK_PRODUCTION_DEMO_LOGIN=false`로 고객 앱을 다시 빌드한다. 운영용 PG 가맹점 연결과 고객 주문 모의 승인 플래그는 별도다.
- 현재 세 직원 역할 모두 일반 직원·디렉터 계정의 등록과 역할·활성 상태 변경이 가능하다. 계약 요약의 ‘지정된 대표만 직원 추가·삭제’와 차이가 있다. 고객사는 실제 직원에게 계정을 배포하기 전에 권한표와 보완 여부를 승인한다. [권한 검사](apps/server/src/security/staff-accounts.ts)
- 자사 고객 주문의 결제는 모의 승인 경로다. 랜딩에는 루시페이먼츠·코밴 결제창 및 통보 처리가 구현돼 있다. 랜딩 PG 승인 한 건만으로 고객 앱의 예약 생성·소셜 로그인까지 완료됐다고 판정할 수 없다. 검수할 두 경로와 실제 OAuth 주문 연결 범위는 [제품·검수 문서](docs/product-requirements.md)에 있다.

## 인계 당일 확인표

아래는 고객사 담당자가 자기 계정으로 확인할 항목이다. 계정 소유권, 운영 시크릿의 설정 여부, 실제 결제·메시지 도달, 복구 리허설 결과는 저장소만으로 확인할 수 없다.

| 대상              | 인수자가 받을 권한·자료                                                                                                                                                                                 | 인수 확인 방법                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| GitHub·Figma      | [소스 저장소](https://github.com/endidj/manspick-os) 관리자 권한, 이전할 조직·팀, 납품 커밋, Figma 원본·DB/API 파일 편집 및 공유 관리 권한                                                              | 고객사 계정에서 저장소 복제·릴리스 열람, Figma 편집·버전 기록 열람                                  |
| Cloudflare·도메인 | Workers, D1, R2, 로그, 결제·갱신 권한, 도메인 등록처와 DNS 관리자, 빌드에 쓰는 계정·환경값. `CLOUDFLARE_ACCOUNT_ID`와 `NEXT_PUBLIC_SITE_ORIGIN`, `NEXT_PUBLIC_{LANDING,CUSTOMER,ADMIN}_APP_ORIGIN` 기록 | 대상 계정의 Worker 버전·바인딩과 DNS 레코드, 인증서, 만료·갱신 담당 확인                            |
| 결제·로그인       | 루시페이먼츠·코밴 가맹점 및 정산 담당, 가맹점 통보·결과 복귀 URL, 카카오·네이버·Google 앱 소유권과 OAuth 콜백, 직원 로그인용 메일 발신 권한                                                             | 승인·통보·취소를 가맹점 기록과 대조하고 고객사 테스트 계정으로 로그인 확인                          |
| 고객 안내·콘텐츠  | 솔라피·카카오 비즈니스 채널, 승인 템플릿 ID·발신 프로필·잔액, 상담 Google 양식·응답, 응대 Notion·WORKS DRIVE 원본과 공유 설정                                                                           | 지정 수신자에게 안내 발송 후 최종 도달 확인, 상담 응답과 결과물 접근 확인                           |
| 개인정보·복구     | D1의 연락처·설문·세션, R2의 업로드, 외부 상담/납품 자료별 접근자·보관·삭제 기준. D1 백업, R2 백업·객체 목록, 누가 복원할 수 있는지와 최근 복구 기록                                                     | 격리 환경에서 같은 시점의 D1·R2를 복원해 예약과 첨부를 열고, 권한 없는 계정에서 파일 접근 차단 확인 |
| 장애·승인         | 고객사 서비스 책임자, 기술·개인정보 담당자, 외부사 연락처·대체 담당, 인수일·미결 항목·조치 기한·검수 승인자                                                                                             | 담당자와 연락 채널을 비공개 인계 기록에 기입하고 장애 접수·환불·복원 승인 경로 확인                 |

비밀번호, 복구 코드, API 키는 고객사가 관리하는 비밀번호 관리자에서 별도로 전달·교체한다. 장애 시 직전 정상 Worker 버전과 대응 커밋, 당시 환경 설정과 DB 버전을 대조한다. 코드만 되돌리면 이미 적용한 D1 마이그레이션과 R2 객체는 그대로이므로 먼저 이전 코드의 스키마 호환성을 확인한다. 데이터 복원이 필요하면 중단 시각·복원 지점·그 후 접수한 주문을 기록하고, 격리 검증과 담당자 승인 후 전환한다.

운영자 교육용 Figma에는 **고객 여정과 직원 업무**를 나란히 놓은 화면 흐름도, **역할별 권한표**, **결제 확인 중·일정 재조율·알림톡 실패 시 대응 예시**가 유용하다. 권한표에는 현재 허용되는 동작과 고객사가 승인한 운영 기준을 두 열로 적고, 화면 예시는 가상 고객 한 명으로 통일한다.

## 저장소 구조

Yarn Workspaces로 여러 앱과 공용 패키지를 한 저장소에서 관리한다. 예를 들어 고객과 어드민에 함께 쓰는 버튼은 `packages/design-system`에서, 촬영 단계 전이 규칙은 `packages/domain`에서 수정한다. [워크스페이스 설정](package.json)

| 경로                                    | 여기서 찾을 수 있는 것                                                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| [apps/](apps/)                          | 랜딩·고객·어드민 프런트엔드와 API 서버. `frontend-empty-page`는 공통 상단 바를 확인하는 개발용 앱이다.                       |
| [packages/](packages/)                  | 여러 앱이 공유하는 UI, 업무 규칙, API 타입과 통신 코드. 아래 표에서 각 패키지의 진입점을 확인할 수 있다.                     |
| [infra/](infra/)                        | API Worker의 Cloudflare 설정, D1 마이그레이션, 초기 데이터. 화면 Worker의 배포 설정은 각 앱의 `cloudflare.config.ts`에 있다. |
| [scripts/](scripts/) · [tests/](tests/) | 로컬 실행·빌드·검사 스크립트와 업무 규칙·API·브라우저 테스트.                                                                |

### 공용 패키지

| 공개 경로                                                      | 쓰임                                              |
| -------------------------------------------------------------- | ------------------------------------------------- |
| [@manspick/design-system](packages/design-system/README.md)    | 컴포넌트·패턴·토큰·아이콘·폰트·이미지 및 라이선스 |
| [@manspick/domain](packages/domain/src/index.ts)               | 촬영 단계·전이, 슬롯, 상품·설문 검증              |
| [@manspick/contracts](packages/contracts/src/index.ts)         | 앱·서버 공통 요청·응답 타입                       |
| [@manspick/web/client](packages/web/src/client/index.ts)       | API 호출·오류 처리·분석 이벤트                    |
| [@manspick/web/format](packages/web/src/format/index.ts)       | 원화·서울 시간 포맷                               |
| [@manspick/web/proxy](packages/web/src/proxy/proxy-request.ts) | 앱별 경계와 공통 API 연결                         |

과거 납품·측정 시점의 참고 자료로 [SEO·GEO 개선 보고서](output/pdf/맨즈픽_SEO_GEO_개선_보고서.pdf)와 [랜딩 성능 비교](output/pdf/맨즈픽_랜딩_성능_비교.pdf)를 보관한다. 현재 검색 노출과 성능을 검수할 때는 인수 시점의 대표 도메인과 배포 버전으로 다시 측정한다.
