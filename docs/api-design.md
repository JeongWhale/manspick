# 맨즈픽 API 명세

2026-12-19 저장소 기준. HTTP 메서드와 경로 조합은 91개다. NestJS 컨트롤러 89개와 이전 직원 체험 세션 전용 경로 2개를 포함한다. 표의 경로 앞에는 모두 `/api`가 붙는다. 운영 환경에서 활성화되는 결제·로그인·발송 기능은 해당 환경의 설정에 따른다. [서비스 인수인계](../README.md) · [서버 모듈](../apps/server/src/app.module.ts) · [공용 요청·응답 타입](../packages/contracts/src/index.ts)

## 호출 방법

- 랜딩·고객·어드민 앱은 각 앱 주소의 `/api`로 요청한다. 앱의 프록시가 호출 화면을 지정하고 배포 환경에서는 서비스 바인딩으로 API Worker에 전달한다. 로컬 개발 서버는 `http://127.0.0.1:8787/api/health`에서 점검할 수 있다. 랜딩 프록시는 상품·상태 확인, 이벤트 수집 및 결제 경로만 허용한다. [공용 프록시](../packages/web/src/proxy/proxy-request.ts)
- 로그인은 `HttpOnly` 쿠키를 사용한다. 고객은 `manspick_customer`, 직원은 `manspick_staff`를 사용한다. 변경 요청에는 기본적으로 같은 출처의 `Origin`이 필요하다. 결제사 통보·복귀와 로컬 개발에 별도 예외가 있다. [출처 검사](../apps/server/src/http/origin.ts) · [세션 처리](../apps/server/src/security/sessions.ts)
- 현재 `admin`, `staff`, `director` 세 직원 역할 모두 운영·관리 가드를 통과한다. 고객은 자기 촬영만 조회한다. 개인 알림함·휴무, 대표 계정의 변경, 배정 디렉터의 일정 확정 등은 각 업무에서 대상을 다시 확인한다. [역할 정의](../apps/server/src/security/permissions.ts) · [촬영 조회 범위](../apps/server/src/shoots/access.ts)
- 표의 응답 열은 기본적으로 성공 JSON의 `data` 값이다. 별도 표기가 없으면 성공 상태는 200이다. 오류는 `{"error":{"code":"…","message":"…"}}`로 반환한다. 결제사 통보는 `{"ok":true}`, 코밴 복귀는 303 이동, 파일 다운로드는 파일 본문을 반환한다. 401은 재로그인, 403은 권한·출처, 409는 최신 버전·상태 재조회, 413은 크기 제한, 503은 바인딩·외부 연동 설정을 우선 확인한다. [공통 응답](../apps/server/src/http/responses.ts)

## 예약·결제를 연동할 때

1. 고객 앱은 `GET /catalog`와 `GET /availability`에서 상품과 시간을 조회한다. `POST /bookings`에 `name`, `phone`, `packageId`, `timeOptions: [{date, time}]`, `paymentChannel`을 보낸다. `privacyConsent`와 `serviceNotificationConsent`는 모두 `true`여야 한다. 외부 선결제 경로(`kmong`, `frip`, `soomgo`, `smartstore`)는 `platformNickname`이 필요하다. 고객 예약의 `pg` 경로는 테스트 승인 기능이 활성화되어야 하며 서버가 `testCheckoutAmountKrw`와 상품 총액을 비교한다. [예약 접수](../apps/server/src/booking/start.ts)
2. 공개 랜딩 결제는 별도 경로다. `GET /pay/providers`로 사용 가능한 공급자를 확인한 뒤 `POST /pay/checkout`에 선택 상품·옵션, 고객 이름과 휴대전화 번호, 이용약관·개인정보 필수 동의를 보낸다. 서버는 발급한 주문의 구매자와 구성을 `landing_orders`에 저장하고, 루시는 결제 URL을, 코밴은 결제창에 제출할 폼을 반환한다. 발급한 주문과 구성·금액이 일치하는 서명된 최초 승인 통보만 비회원 고객, 주문, 일정 미정 예약(`survey_pending`), 확인된 기본 결제를 한 번 만든다. 디렉터는 배정하지 않으며 직원 화면의 보드와 고객 검색에 바로 보인다. 같은 연락처에 진행 중인 예약이 있으면 예약을 만들지 않고 주문에 `ACTIVE_BOOKING`을 표시한다. 주문번호는 한국 날짜 기준 `MP-YYYYMMDD-NNN`(날짜별 일련번호)이다. 랜딩과 같은 주소에서 로그인한 회원이 결제하면 서버가 계정의 이름·휴대전화 번호로 구매자를 다시 채우고 주문을 그 회원에 연결한다. 비회원은 서비스 알림(알림톡·문자) 수신 동의를 함께 보내고 주문에 남긴다. 결제사 취소 통보는 서명·원거래 번호를 확인한 뒤 통보마다 한 번만 기록한다. 결제 금액 전체가 취소되면 예약을 취소(`결제사 취소 통보`)하고 일정 칸·대기 알림·담당 디렉터를 비우며 결제에 취소 금액과 시각을 남긴다. 부분 취소는 금액만 기록하고 예약 타임라인에 확인 필요를 남긴다. 승인보다 취소가 먼저 오면 그 주문으로 예약을 만들지 않는다. [랜딩 계약](../packages/contracts/src/landing-payment.ts) · [승인 예약 접수](../apps/server/src/booking/landing-booking.ts) · [결제 유입 기록](../apps/server/src/booking/landing-attribution.ts)
3. 고객은 `GET /bookings/:id/survey`로 읽은 설문 버전을 `revision`에 넣어 저장하거나 제출한다. 배정 디렉터는 설문 제출 후 후보 ID와 장소를 보내 일정을 확정한다. 기존 확정 변경 시에는 이전 후보 ID와 확정 시각도 보낸다. 미확정 예약에서 기존 후보가 모두 불가능해지면 고객이 `previousOptionIds`와 새 후보를 함께 제출한다. [설문·확정](../apps/server/src/shoots/booking-resources.ts) · [후보 교체](../apps/server/src/booking/replace-time-options.ts)
4. 직원이 안내 메시지를 보내려면 먼저 `preview`로 본문·수신자를 확인하고 반환된 `previewToken`으로 `send`를 호출한다. `complete`는 수동 처리 이력을 남긴다. 내부 메모에는 16~100자 `Idempotency-Key`가 필수다. 사진 업로드에는 재시도를 위해 UUID 형식의 같은 키를 쓸 수 있다. 사진은 JPEG·PNG·WebP, 장당 최대 10MB다. 촬영당 종류별 최대 장수와 세션당 업로드 빈도 제한은 [업로드 상한](../packages/domain/src/uploads.ts)에 있고 넘으면 `UPLOAD_LIMIT`(409)·`UPLOAD_RATE_LIMITED`(429)로 거부한다. 업로드와 삭제는 촬영 버전(`revision`)을 올리지 않는다. 고객은 본인 촬영에 본인이 올린 설문·의상 사진만, 직원은 기획 참고 사진과 본인이 올린 내부 사진(관리자는 모든 내부 사진)만 지울 수 있다. 제출한 설문의 마지막 본인 사진은 지울 수 없다(`FACE_PHOTO_REQUIRED`). [안내 처리](../apps/server/src/activity/shoot-messages.ts) · [파일 처리](../apps/server/src/files/uploads.ts)

## 경로별 계약

입력 열에는 경로의 ID 외에 사용하는 본문·쿼리·헤더를 표시했다. 입력값이 많은 명령은 표 아래의 공용 타입과 처리 함수를 함께 본다.

### 접속과 인증

| 메서드·경로                                   | 권한      | 동작                              | 주요 입력                                                     | 성공 응답                                                    |
| --------------------------------------------- | --------- | --------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------ |
| `GET /health`                                 | 공개      | API 상태 및 D1 연결 확인          | —                                                             | ok, storage, demo, externalMessages                          |
| `GET /statuses`                               | 공개      | 상태 코드와 단계명                | —                                                             | statuses, stages                                             |
| `GET /session`                                | 로그인    | 현재 세션                         | 세션 쿠키                                                     | SessionDTO                                                   |
| `POST /auth/logout`                           | 공개      | 로그아웃(랜딩은 고객 쿠키만 만료) | 현재 쿠키                                                     | ok, 만료 쿠키                                                |
| `POST /auth/customer`                         | 공개      | 개인 링크 로그인                  | token, last4                                                  | 세션 정보와 고객 쿠키                                        |
| `POST /auth/customer/resume`                  | 고객      | 기존 링크와 로그인한 예약 대조    | token                                                         | shootId 또는 null                                            |
| `GET /auth/customer/social`                   | 고객      | 소셜 계정 연결 상태               | —                                                             | providers, verified                                          |
| `POST /auth/customer/social/:provider/start`  | 고객      | 소셜 인증 시작                    | provider = kakao·naver·google                                 | 인증 URL                                                     |
| `POST /auth/customer/social/:provider/finish` | 고객      | 소셜 계정 연결 완료               | state, code                                                   | verified                                                     |
| `GET /auth/customer/signin`                   | 공개      | 공통 로그인에 연결된 소셜 제공자  | —                                                             | providers                                                    |
| `POST /auth/customer/signin/:provider/start`  | 공개      | 소셜 가입·로그인 시작             | provider = kakao·naver·google                                 | 인증 URL, 브라우저 확인 쿠키                                 |
| `POST /auth/customer/signin/:provider/finish` | 공개      | 소셜 가입·로그인 완료             | state, code                                                   | 기존 회원: 세션과 쿠키 · 신규: verify-phone과 가입 대기 쿠키 |
| `POST /auth/customer/signup/email`            | 공개      | 이메일 회원가입 시작              | —                                                             | started, 가입 대기 쿠키                                      |
| `POST /auth/customer/signup/code`             | 가입 대기 | 가입할 휴대전화로 인증번호 발송   | phone                                                         | sent, expiresAt                                              |
| `POST /auth/customer/signup/verify`           | 가입 대기 | 인증번호 확인 후 회원 가입        | code, name, 필수 동의, 마케팅 (이메일 가입은 email, password) | 예약 있으면 예약 세션, 없으면 계정 세션과 고객 쿠키          |
| `POST /auth/customer/login`                   | 공개      | 이메일·비밀번호 로그인            | email, password                                               | signed-in과 세션, 고객 쿠키                                  |
| `POST /auth/customer/booking`                 | 회원      | 계정 세션을 최근 예약 세션으로    | —                                                             | shootId 또는 null, 예약이 있으면 새 고객 쿠키                |
| `GET /auth/staff/options`                     | 공개      | 사용 가능한 직원 로그인 방식      | —                                                             | StaffLoginOptionsDTO                                         |
| `POST /auth/staff/login`                      | 공개      | 아이디와 비밀번호로 로그인        | username, password                                            | 직원 세션 정보와 쿠키                                        |
| `POST /auth/staff/request`                    | 공개      | 이메일 로그인 링크 신청           | email                                                         | 202 · accepted                                               |
| `POST /auth/staff/confirm`                    | 공개      | 이메일 링크로 로그인              | token                                                         | 직원 세션 정보와 쿠키                                        |
| `POST /auth/staff/password`                   | 직원 본인 | 비밀번호 변경                     | currentPassword, newPassword                                  | ok, 기존 쿠키 만료                                           |
| `POST /auth/customer-link/:shootId`           | 직원      | 고객 링크 재발급                  | 대상 촬영 ID                                                  | url, recipientPhone                                          |

[로그인 및 소셜 연결](../apps/server/src/security/authentication.controller.ts)

### 예약 접수·고객 진행

| 메서드·경로                                   | 권한      | 동작                    | 주요 입력                                        | 성공 응답                                                  |
| --------------------------------------------- | --------- | ----------------------- | ------------------------------------------------ | ---------------------------------------------------------- |
| `GET /catalog`                                | 공개      | 상품과 옵션 조회        | —                                                | packages, items, addons, packageItems, testCheckoutEnabled |
| `GET /availability`                           | 공개      | 신규 예약 가능 시간     | 쿼리 packageId, shopping, addons                 | 날짜별 가능 시간                                           |
| `GET /calendar`                               | 공개·호환 | 예약 가능 시간 조회     | availability와 동일                              | 날짜별 가능 시간                                           |
| `POST /bookings`                              | 공개      | 신규 예약 접수          | 이름·전화번호·상품·희망 일시·결제 경로·필수 동의 | 201 · BookingResultDTO                                     |
| `POST /staff/bookings`                        | 직원      | 고객 예약 수기 접수     | 신규 예약 입력값, 직원용 bank 허용               | 201 · BookingResultDTO                                     |
| `GET /bookings/:id/overview`                  | 고객 본인 | 예약 진행 요약          | —                                                | BookingOverviewDTO                                         |
| `GET /bookings/:id/survey`                    | 고객 본인 | 설문과 현재 버전        | —                                                | BookingSurveyDTO                                           |
| `PUT /bookings/:id/survey`                    | 고객 본인 | 설문 임시 저장          | revision, answers, pageDone                      | BookingSurveyDTO                                           |
| `POST /bookings/:id/survey/submit`            | 고객 본인 | 설문 제출               | revision, answers, pageDone                      | BookingSurveyDTO                                           |
| `GET /bookings/:id/time-options/availability` | 고객 본인 | 희망 시간 재선택용 달력 | 미확정 예약 ID                                   | ReplacementCalendarDTO                                     |
| `PUT /bookings/:id/time-options`              | 고객 본인 | 희망 시간 교체          | previousOptionIds, timeOptions                   | saved                                                      |

구형 단일 시간 접수는 `date`와 `time`을 최상위 본문에 담는다. 공개 접수의 기본 응답은 `accepted`와 `message`다. [고객 예약 및 업무별 응답 타입](../packages/contracts/src/booking-resources.ts)

### 랜딩 결제

| 메서드·경로              | 권한             | 동작                    | 주요 입력                             | 성공 응답                              |
| ------------------------ | ---------------- | ----------------------- | ------------------------------------- | -------------------------------------- |
| `GET /pay/providers`     | 랜딩             | 사용 가능한 결제사 조회 | —                                     | buttons, ready                         |
| `GET /pay/viewer`        | 랜딩             | 결제 화면 로그인 확인   | 현재 고객 쿠키                        | signedIn, member(name, phone)          |
| `POST /pay/checkout`     | 랜딩             | 결제창 발급             | LandingCheckoutRequestDTO             | orderNo, amount, 결제 URL 또는 POST 폼 |
| `POST /pay/notify`       | 루시 통보·랜딩   | 승인·취소 통보 처리     | 루시 통보 본문, 가맹점·서명·금액 검증 | 200 · {ok: true}                       |
| `POST /pay/kovan-notify` | 코밴 통보·랜딩   | 거래 결과 통보 처리     | 코밴 통보 필드, 검증된 승인만 반영    | 200 · {ok: true}                       |
| `POST /pay/kovan-return` | 코밴 결제창·랜딩 | 결제 결과 페이지 복귀   | 코밴 복귀 필드                        | 303 · /pay-result로 이동               |

결제사 통보는 JSON 또는 URL 인코딩 폼을 받는다. 코밴은 검증된 승인만 기록하며 브라우저 복귀 결과는 `success`, `pending`, `fail` 중 하나다. [PG 통보 및 복귀](../apps/server/src/booking/landing-payment.controller.ts)

### 고객·촬영·일정 운영

| 메서드·경로                                              | 권한             | 동작                         | 주요 입력                                                             | 성공 응답                     |
| -------------------------------------------------------- | ---------------- | ---------------------------- | --------------------------------------------------------------------- | ----------------------------- |
| `GET /customers`                                         | 직원             | 고객 검색 및 페이지 조회     | q, limit, cursor, packageId, shootDate, includePackages               | CustomerListPageDTO           |
| `GET /customers/:customerId`                             | 직원             | 고객 상세 조회               | 선택 쿼리 shoot                                                       | CustomerDetailDTO             |
| `GET /shoots`                                            | 로그인·촬영 범위 | 촬영 목록과 검색             | q, mine, group, cursor, limit 등                                      | ShootListPageDTO              |
| `GET /shoots/board`                                      | 직원             | 고객 보드와 집계             | scope, search, director, packageId, addonId, pending, kanban, page 등 | ShootBoardDTO                 |
| `GET /shoots/:shootId`                                   | 로그인·촬영 범위 | 촬영 상세                    | 선택 쿼리 assignment=deferred                                         | ShootDetail                   |
| `POST /shoots/:shootId/actions`                          | 명령별 권한      | 단계 변경과 촬영 업무 처리   | type 및 명령별 입력값                                                 | 변경 후 ShootDetail           |
| `GET /shoots/:shootId/customer-bookings`                 | 직원             | 같은 고객의 예약 이력        | cursor, limit                                                         | CustomerBookingHistoryPageDTO |
| `GET /shoots/:shootId/timeline`                          | 직원             | 촬영 변경 이력               | cursor                                                                | ShootTimelinePageDTO          |
| `GET /shoots/:shootId/customer-preview`                  | 직원·어드민      | 고객 화면 미리보기           | 촬영 ID                                                               | CustomerPreviewDTO            |
| `GET /shoots/:shootId/customer-preview/photos/:uploadId` | 직원·어드민      | 고객에게 보이는 사진 확인    | 촬영과 업로드 ID                                                      | 이미지 본문                   |
| `GET /shoots/:shootId/schedule-calendar`                 | 직원·일정 권한   | 선택한 촬영의 일정 변경 달력 | 촬영 ID                                                               | StaffScheduleCalendarDTO      |
| `GET /shoots/:shootId/assignment-options`                | 직원             | 배정 후보 조회               | 촬영 ID                                                               | AssignmentOptionsDTO          |
| `POST /bookings/:id/assignments`                         | 직원             | 담당자 변경                  | revision, reason, directorId 또는 csId, 선택 쿼리 candidates=true     | BookingAssignmentDTO          |
| `PUT /bookings/:id/confirmation`                         | 배정 디렉터      | 후보 일정 및 장소 확정       | optionId, location, 변경 시 previousOptionId와 previousConfirmedAt    | ShootDetail                   |
| `POST /bookings/:id/notes`                               | 직원             | 촬영 내부 메모 생성          | text, 헤더 Idempotency-Key                                            | BookingNoteDTO                |
| `GET /schedule`                                          | 직원             | 주간 일정과 배정 현황        | 쿼리 week                                                             | ScheduleDTO                   |

촬영 목록은 `q`로, 보드는 `search`로 검색한다. 보드의 `page`는 1부터 시작하며 한 페이지는 50건이다. `pendingTemplates`는 미처리 안내 수, `pendingTemplateShoots`는 해당 촬영 수다. 촬영 상세의 `capabilities`와 현재 상태를 기준으로 가능한 명령을 노출한다. [촬영 명령 입력 타입](../packages/contracts/src/contracts.ts)

### 파일·현장 안내

| 메서드·경로                                            | 권한               | 동작                    | 주요 입력                                                    | 성공 응답                                |
| ------------------------------------------------------ | ------------------ | ----------------------- | ------------------------------------------------------------ | ---------------------------------------- |
| `GET /uploads`                                         | 로그인·촬영 범위   | 볼 수 있는 파일 목록    | 쿼리 shootId 필수                                            | items                                    |
| `POST /uploads`                                        | 로그인·파일 종류별 | 사진 업로드             | multipart의 shootId, kind, file, 선택 헤더 Idempotency-Key   | 201 · AssetDTO                           |
| `GET /uploads/:uploadId/blob`                          | 로그인·파일 권한   | 보호된 파일 내려받기    | 업로드 ID                                                    | 파일 본문                                |
| `DELETE /uploads/:uploadId`                            | 로그인·파일 권한   | 사진 기록과 파일 삭제   | 업로드 ID                                                    | id, deleted                              |
| `GET /shoots/:shootId/messages`                        | 직원               | 촬영 안내와 템플릿 조회 | 촬영 ID                                                      | ShootMessagesDTO                         |
| `POST /shoots/:shootId/messages/:templateKey/preview`  | 직원               | 발송할 안내 미리보기    | variables                                                    | recipient, renderedBody, previewToken 등 |
| `POST /shoots/:shootId/messages/:templateKey/send`     | 직원               | 미리본 안내 발송 요청   | variables, previewToken                                      | 발송 ID와 처리 상태                      |
| `POST /shoots/:shootId/messages/:templateKey/complete` | 직원               | 안내 수동 완료 표시     | 선택 본문 variables                                          | 안내 ID와 처리 상태                      |
| `GET /notifications`                                   | 직원               | 최근 운영 알림 조회     | —                                                            | items, externalMessages                  |
| `POST /notifications/:id/complete`                     | 직원               | 운영 알림 수동 완료     | 알림 ID                                                      | id, state, externalMessages              |
| `GET /templates`                                       | 직원               | 안내 템플릿과 설정 조회 | —                                                            | items (MessageTemplateDTO 배열)          |
| `POST /templates/:key`                                 | 직원·관리 권한     | 안내 템플릿 저장        | title, body, active, 선택 condition, rules, solapiTemplateId | 갱신된 템플릿 목록                       |

고객 파일 종류는 `survey`, `outfit`이고 직원 파일 종류는 `plan_ref`, `internal_photo`다. 파일 ID를 알고 있어도 다운로드 권한을 다시 검사한다. [사진 목록·업로드·다운로드](../apps/server/src/files/files.controller.ts)

### 직원·정책·분석

| 메서드·경로                       | 권한           | 동작                       | 주요 입력                                                      | 성공 응답                               |
| --------------------------------- | -------------- | -------------------------- | -------------------------------------------------------------- | --------------------------------------- |
| `GET /staff`                      | 직원·관리 권한 | 직원 계정 목록             | —                                                              | StaffAccountDTO 배열                    |
| `POST /staff`                     | 직원·관리 권한 | 직원 계정 등록             | name, email, role, username, password                          | 201 · StaffAccountDTO                   |
| `POST /staff/:id`                 | 직원·관리 권한 | 직원 역할과 활성 상태 변경 | version, role, active                                          | StaffAccountDTO                         |
| `POST /staff/:id/revoke-sessions` | 직원·관리 권한 | 직원 세션 회수             | version                                                        | StaffAccountDTO                         |
| `GET /staff/inbox`                | 직원 본인      | 개인 알림함                | cursor, unread=1                                               | StaffInboxDTO                           |
| `GET /staff/inbox/unread-count`   | 직원 본인      | 읽지 않은 알림 수          | —                                                              | unreadCount                             |
| `POST /staff/inbox/:id/read`      | 직원 본인      | 개인 알림 읽음 처리        | 알림 ID                                                        | readAt, unreadCount                     |
| `GET /me/days-off`                | 직원 본인      | 개인 휴무와 배정일 조회    | month=YYYY-MM                                                  | StaffDaysOffDTO                         |
| `PUT /me/days-off/:date`          | 직원 본인      | 하루 휴무 설정·해제        | date=YYYY-MM-DD, unavailable                                   | 갱신된 StaffDaysOffDTO                  |
| `GET /settings`                   | 직원·관리 권한 | 통합 운영 설정 조회        | —                                                              | OperationsSettingsDTO                   |
| `POST /settings`                  | 직원·관리 권한 | 통합 설정 명령 저장        | type 및 설정별 본문                                            | OperationsSettingsDTO                   |
| `GET /settings/history`           | 직원·관리 권한 | 설정 변경 이력             | —                                                              | items (SettingsHistoryEntryDTO 배열)    |
| `GET /settings/:section`          | 직원·관리 권한 | 영역별 설정 조회           | operations 또는 catalog                                        | 영역별 설정                             |
| `POST /settings/:section`         | 직원·관리 권한 | 영역별 설정 저장           | operations, catalog, staffing, days-off, campaigns와 해당 type | 영역별 갱신 값 또는 saved               |
| `GET /campaigns`                  | 직원           | 캠페인 목록                | —                                                              | campaigns                               |
| `GET /followups`                  | 직원           | 후속 관리 대상 조회        | —                                                              | campaigns, items(후기 요청)             |
| `POST /analytics/events`          | 공개·화면 제한 | 랜딩·주문 분석 이벤트 수집 | id, visitorId, event, device 및 이벤트별 필드                  | 202 · accepted                          |
| `GET /analytics/metrics`          | 직원·관리 권한 | 운영 지표와 랜딩 기간 비교 | 선택 쿼리 days=7 또는 30, device=all, mobile 또는 desktop      | MetricsDTO 또는 LandingMetricsReportDTO |

설정 읽기 영역은 `operations`, `catalog`다. 쓰기에는 `staffing`, `days-off`, `campaigns`도 있다. 고객 보드·알림의 업무 집계와 랜딩 방문 분석은 서로 다른 지표다. [정책 저장 명령 처리](../apps/server/src/settings/commands.ts)

### 테스트·이전 체험 경로

| 메서드·경로                                    | 권한                  | 동작                  | 주요 입력                     | 성공 응답                     |
| ---------------------------------------------- | --------------------- | --------------------- | ----------------------------- | ----------------------------- |
| `POST /auth/customer/demo`                     | 허용된 고객 체험 환경 | 테스트 고객 로그인    | last4                         | 고객 세션 정보와 쿠키         |
| `GET /demo`                                    | 로컬 체험             | 로컬 시연 데이터 조회 | —                             | staffRoles, customers, notice |
| `POST /demo/session`                           | 허용된 직원 체험 환경 | 체험 역할 세션 발급   | role (directorId 지정 시 403) | 세션 정보와 쿠키              |
| `PUT /fixture/assignments/:bookingId`          | 구형 직원 체험 세션   | 체험 예약 배정 변경   | version, directorId           | StaffFixtureAssignmentDTO     |
| `POST /fixture/assignments/:bookingId/confirm` | 구형 체험 디렉터      | 체험 예약 배정 확인   | version                       | StaffFixtureAssignmentDTO     |

현재 직원 체험 작업공간과 이전 배정 전용 세션은 별도로 처리한다. 아래 두 `fixture/assignments` 경로는 이전 세션과 지정된 체험 예약에서만 동작한다. [이전 체험 세션 허용 범위](../apps/server/src/http/staff-fixture-routes.ts)

## 촬영 명령

`POST /shoots/:shootId/actions`의 `type`은 17개다. 모든 명령은 촬영 접근 범위와 현재 상태를 확인하고, 명령별로 역할과 입력값을 추가 검증한다. 경합 시 409를 받으면 상세를 다시 읽는다. [서버 명령 분기](../apps/server/src/shoots/actions.ts) · [촬영 상세 및 명령 타입](../packages/contracts/src/contracts.ts)

- 운영·배정 및 일정 — `assign_staff`, `confirm_schedule`, `set_staff_schedule`, `change_status`, `advance_board_stage`, `cancel`
- 촬영 준비·현장 — `save_survey`, `share_plan`, `save_preparation`, `mark_preparation_read`, `confirm_preparation`, `save_field_checklist`, `complete_field`
- 기타 업무 — `add_task`, `complete_task`, `enter_campaign`, `note`
