# 맨즈픽 OS

맨즈픽 OS는 남성 스타일링·프로필 촬영 서비스의 주문, 설문, 디렉터 배정과 일정 확정을 관리합니다. 고객은 희망 일정을 제출하고, 배정된 디렉터는 그중 하나를 골라 촬영 시간과 장소를 확정합니다.

## 로컬 실행

Node.js 24.22.0 이상인 24.x 또는 26.12.0 이상인 26.x와 Yarn 4.18.1을 사용합니다. 저장소 루트에서 실행합니다.

```sh
yarn install --immutable
yarn db:init
yarn dev
```

`yarn db:init`은 빈 로컬 D1에 스키마와 체험 데이터를 넣는 최초 1회 명령입니다. 이후에는 `yarn dev`로 세 화면 앱과 API를 함께 시작합니다. 기본 로컬 설정은 Cloudflare 계정이나 환경 변수 없이 동작하며 데이터는 `.local/state`에 저장됩니다. 기존 DB에 스키마 변경을 적용하는 명령은 [서버 README](apps/server/README.md#환경과-검사)에 있습니다.

| 서비스                                        | 로컬 주소                                                     | 개별 실행                | 담당 기능                             |
| --------------------------------------------- | ------------------------------------------------------------- | ------------------------ | ------------------------------------- |
| [랜딩](apps/frontend-landing-page/README.md)  | [localhost:3000](http://localhost:3000)                       | `yarn dev:landing-page`  | 서비스 소개, 패키지 추천, 상담        |
| [고객](apps/frontend-customer-page/README.md) | [localhost:3001/start](http://localhost:3001/start)           | `yarn dev:customer-page` | 주문·결제, 설문, 촬영 안내            |
| [어드민](apps/frontend-admin-page/README.md)  | [localhost:3002](http://localhost:3002)                       | `yarn dev:admin-page`    | 고객·직원 관리, 배정, 일정 확정, 지표 |
| [공통 API](apps/server/README.md)             | [127.0.0.1:8787/api/health](http://127.0.0.1:8787/api/health) | `yarn dev:server`        | 로그인·권한, 예약 처리, D1·R2 접근    |
| [Empty](apps/frontend-empty-page/)            | [localhost:3003](http://localhost:3003)                       | `yarn dev:empty`         | 공통 상단 바를 보는 정적 앱           |
| [Storybook](packages/design-system/README.md) | [127.0.0.1:6006](http://127.0.0.1:6006/)                      | `yarn storybook`         | 공용 UI 예제와 상호작용 검사          |

화면 앱을 개별 실행할 때는 `yarn dev:server`도 함께 실행합니다. Empty와 Storybook은 단독으로 실행할 수 있습니다. 앱 간 이동과 세션을 확인할 때는 세 화면 모두 `localhost`로 접속합니다.

## 체험 데이터

[고객 로그인](http://localhost:3001/user/login)에서 카카오톡이나 구글을 누른 후 테스트 계정의 전화번호 뒤 4자리를 선택합니다. `1001`은 설문 대기, `1002`는 촬영 준비 계정입니다. [로컬 어드민](http://localhost:3002)에서는 대표 `ceo`, 운영 직원 `staff`, 디렉터 `director1`과 `director2`로 로그인합니다. 초기 비밀번호는 각 아이디와 같습니다.

기존 로컬 DB에는 `yarn db:demo`로 테스트 계정과 가상 고객 일정을 추가합니다. 진행 보드에서 고객을 보고, 내 스케줄의 ‘내 알림’에서 로그인한 직원의 촬영 배정과 일정 확정 알림을 확인할 수 있습니다.

## 저장소 구조

![세 화면 앱이 공통 API Worker를 통해 D1과 비공개 R2에 접근하는 구조](docs/assets/architecture.svg)

랜딩·고객·어드민은 Next.js App Router를 Vinext/Vite로 빌드합니다. 각 화면의 `/api`는 Cloudflare Service Binding인 `MANSPICK_API`를 통해 NestJS Worker에 요청을 전달합니다. 서버는 세션과 촬영별 권한을 확인하고 예약·설문은 D1에, 사진 파일은 비공개 R2에 저장합니다.

### 공용 패키지

| 공개 경로                                                      | 언제 사용하는가                                                                                                                                                                                                         |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [@manspick/design-system](packages/design-system/README.md)    | 화면을 만들 때 공통 컴포넌트·패턴·토큰과 아이콘·폰트·이미지를 가져옵니다.                                                                                                                                               |
| [@manspick/domain](packages/domain/src/index.ts)               | 앱과 서버가 촬영 단계·전이(`statusInfo`, `assertTransition`), 예약 슬롯(`requiredSlots`), 상품 수량·설문 응답을 같은 규칙으로 검사합니다. 새 예약에는 현재 `OperationsPolicy`를 전달하고, 생략하면 기본값을 사용합니다. |
| [@manspick/contracts](packages/contracts/src/index.ts)         | 앱과 서버가 `import type`으로 예약·촬영·세션·지표 DTO를 공유합니다. `BookingResultDTO`는 예약 접수 결과를, `SessionDTO`는 인증된 고객의 촬영을 식별합니다.                                                              |
| [@manspick/web/client](packages/web/src/client/index.ts)       | 브라우저에서 `api`·`action`으로 같은 앱의 `/api`를 호출하고 `ApiError`로 실패를 처리합니다. `visitId`와 `trackEvent`는 탭별 방문과 행동을 기록합니다.                                                                   |
| [@manspick/web/format](packages/web/src/format/index.ts)       | 브라우저와 서버에서 `money`로 원화를, `dateTime`으로 서울 시간을 표시합니다. 좁은 카드에는 `dateTime(value, 'compact')`를 씁니다.                                                                                       |
| [@manspick/web/proxy](packages/web/src/proxy/proxy-request.ts) | Next 서버의 Route Handler가 앱 종류를 고정해 요청을 전달합니다. 고객 앱은 `proxyRequest(request, 'user')`를 사용합니다.                                                                                                 |

랜딩 프록시는 상품·상태 조회와 방문 지표 전송, 결제사 조회(`GET /api/pay/providers`)와 결제창 발급(`POST /api/pay/checkout`)을 허용합니다. 루시페이먼츠 결제 통보와 코밴 결과·통보는 각 결제사의 전용 POST 경로로 받습니다. [결제 서버 설정](apps/server/README.md)

로컬 Worker도 서비스 바인딩을 사용하며, Worker 밖의 Node 테스트는 `MANSPICK_LOCAL_API=true`로 `127.0.0.1:8787`에 연결할 수 있습니다.

## Cloudflare 배포

카카오톡 업무 알림은 API Worker의 공용 함수 `sendAlimtalk`로 발송합니다. 직원 배정·일정 확정에 사용하는 승인 템플릿과 새 업무에서의 호출 예시는 [솔라피 알림톡 설정과 사용법](apps/server/README.md#솔라피-카카오-알림톡)에 있습니다.

[운영 API 설정](infra/wrangler.production.jsonc)은 맨즈픽 계정의 D1 `manspick-db`와 비공개 R2 `manspick-media`를 사용합니다. 세 화면 앱의 `MANSPICK_API` 바인딩은 운영 빌드에서 비공개 Worker `manspick-api`에 연결됩니다. 회사 이메일과 알림톡을 연결할 때는 [운영 설정 예시](infra/wrangler.production.example.jsonc)를 참고합니다.

세 화면을 맨즈픽 계정의 Workers 기본 주소로 배포할 때는 빌드와 배포를 실행하는 PowerShell에서 다음 값을 설정합니다.

```powershell
$env:CLOUDFLARE_ACCOUNT_ID = '80146ad5cbca5e9bfc8da0b50fe4ff8b'
$env:NEXT_PUBLIC_SITE_ORIGIN = 'https://www.manspick.co.kr'
$env:NEXT_PUBLIC_LANDING_APP_ORIGIN = $env:NEXT_PUBLIC_SITE_ORIGIN
$env:NEXT_PUBLIC_CUSTOMER_APP_ORIGIN = 'https://manspick-user.manspick.workers.dev'
$env:NEXT_PUBLIC_ADMIN_APP_ORIGIN = 'https://manspick-admin.manspick.workers.dev'
```

운영 배포 시 서버는 `yarn wrangler login`, 화면 앱은 `yarn cf:login`으로 인증합니다. 대상 DB에 스키마를 적용하고 `yarn deploy server`를 실행한 뒤 필요한 화면 앱을 배포합니다. 랜딩은 `yarn deploy landing-page`, 어드민은 `yarn deploy admin-page`를 사용합니다. [서버의 통합 테스트 환경](apps/server/README.md#통합-테스트-환경)

고객 앱은 `yarn deploy customer-page`로 [운영 고객 앱](https://manspick-user.manspick.workers.dev)에 배포합니다. 주문과 설문 테스트는 [로컬 고객 앱](apps/frontend-customer-page/README.md#수정할-곳과-검증)에서 실행합니다.

운영 화면은 [홈페이지](https://www.manspick.co.kr), [고객 로그인](https://manspick-user.manspick.workers.dev/user/login), [주문](https://manspick-user.manspick.workers.dev/order), [어드민](https://manspick-admin.manspick.workers.dev/)에서 확인합니다. 운영용 가상 예약과 직원 계정은 같은 D1에 등록합니다. [체험 계정 설정](apps/server/README.md#통합-테스트-환경)

## 개발 문서

- [제품 요구사항](docs/product-requirements.md) — 고객 흐름, 계약 범위, 지표와 검수 기준
- [DB 설계](docs/database.md) — 예약·설문·촬영 데이터의 관계와 제약
- [AI 작업 규칙](AGENTS.md) — 패키지 재사용 순서, 코드 경계, 검증 방법

저장소 전체 검사는 루트의 `yarn typecheck`, `yarn lint`, `yarn test`, `yarn build`로 실행합니다. 화면별 브라우저 검사 방법은 각 앱 README에 있습니다.
