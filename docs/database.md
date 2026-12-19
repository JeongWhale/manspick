# 맨즈픽 DB 인수인계

2026년 12월 8일 저장소 기준이다. [D1 마이그레이션](../infra/migrations/)의 SQL 파일 34개를 파일명 순서대로 빈 SQLite에 적용하면 애플리케이션 테이블 118개와 뷰 16개가 생긴다. 번호가 같은 두 `0033` 파일은 선결제 예약 전환과 서비스 알림톡 도입을, 마지막 `0034`는 공통 로그인의 소셜 가입을 추가한다. 실제 환경에 적용된 버전은 해당 D1의 마이그레이션 이력에서 확인한다.

| 데이터 영역      | 테이블 |  뷰 | 범위                                                                   |
| ---------------- | -----: | --: | ---------------------------------------------------------------------- |
| 운영 업무·공용   |     58 |   7 | 주문, 촬영, 직원·고객, 발송 결과, 지표                                 |
| 직원 체험 업무   |     57 |   7 | `staff_demo_` 접두사. 업무 데이터 사본, 체험 파일 조각, 공간 준비 표식 |
| 체험 로그인·배정 |      3 |   2 | `staff_fixture_` 접두사. 체험 계정·세션·배정과 전용 보드 조회          |

## 주문·예약·일정의 차이

**주문**은 무엇을 얼마에 구매했는지 기록한다. **예약**은 그 촬영의 희망 일정, 담당자, 확정 일정을 연결한다. 예를 들어 하이브리드 패키지와 의상 대여를 사고 화·토요일을 희망하면 주문 1건, 예약 1건, 후보 2건이 생긴다. 토요일로 확정하면 선택된 후보와 장소를 별도로 저장하므로 구매 금액과 처음 제출한 후보를 확인할 수 있다.

```mermaid
erDiagram
    customers |o--o{ orders : "인증 후 연결"
    packages ||--o{ orders : "구매 당시 상품"
    orders ||--o{ order_items : "구매 구성"
    orders |o--o{ payments : "수납 기록"
    orders ||--o| bookings : "예약당 주문 하나"
    shoots ||--o| bookings : "촬영 ID 공유"
    bookings ||--o{ booking_staff : "담당 이력"
    bookings ||--o{ booking_time_options : "희망 후보"
    bookings ||--o| booking_confirmations : "선택한 일정과 장소"
    booking_time_options ||--o| booking_confirmations : "이 예약의 후보"
```

- 현재 앱이 촬영(`shoots`)을 생성할 때 DB 트리거가 같은 ID의 주문과 예약을 함께 생성한다. DB 제약만 보면 주문당 예약은 최대 1건이다. 보드의 ‘일정 대기’도 예약은 이미 있고 확정 일정이 비어 있는 상태다. [주문·예약 생성 트리거](../infra/migrations/0020_remove_retouch_workflow.sql) · [일정 확정](../apps/server/src/shoots/commands/schedule-confirmation.ts)
- `orders`와 `order_items`에는 구매 당시 상품명, 수량, 가격을 보관한다. 고객이 외부 플랫폼에서 실제 지불했다고 입력한 금액은 `payments.amount`에 보관하므로 카탈로그 주문 금액과 다를 수 있다. 외부 판매 경로와 플랫폼 닉네임은 주문에, 인증한 소셜 계정은 고객에 연결한다. 인증 전에는 주문의 `customer_id`가 비어 있을 수 있다. [예약 접수](../apps/server/src/booking/start.ts)
- 접수 경로에 따라 외부 플랫폼 선결제, 직원이 등록한 선결제(`prepaid_registration`), 모의 결제 승인(`test_checkout`)을 구분한다. 이 경로로 접수한 신규 예약은 기본 결제 확인과 설문 대기 상태로 저장된다. 운영 랜딩 결제창의 발급·승인 연결은 별도의 `landing_checkout_attributions`에서 확인한다. 랜딩 결제는 발급 시 구매자·주문 구성·필수 동의를 `landing_orders`에 저장하고, 검증된 최초 승인으로 만든 예약을 `shoot_id`로 연결한다. 승인 시 예약한 고객을 `landing_orders.customer_id`에 남기고, 결제 번호가 휴대전화 인증을 마친 회원이면 주문의 `customer_id`도 그 회원으로 채운다. 회원이 아니면 비회원 주문으로 비워 둔다. 판매 목록에 없는 랜딩 옵션은 예약 프로필의 주문 구성에 남긴다. 로그인한 회원의 결제는 발급 때부터 `landing_orders.customer_id`를 채우고, 비회원의 서비스 알림 수신 동의는 `service_notification_consent`에 남긴다. 주문번호(`MP-YYYYMMDD-NNN`)는 `landing_order_sequences`가 한국 날짜별로 한 문장에서 번호를 올려 겹치지 않게 한다. 결제사 취소 통보는 `landing_order_cancellations`에 통보 키(루시 서명, 코밴 취소 거래 번호)별로 한 번만 쌓고, 누적 금액을 `landing_orders.cancelled_amount`·`cancelled_at`에 둔다. 전액 취소면 예약을 취소하고 `payments.cancelled_amount`·`cancelled_at`을 채운다. [랜딩 주문](../infra/migrations/0035_landing_orders.sql) · [주문번호·취소 기록](../infra/migrations/0038_landing_order_numbers_and_cancellations.sql) [선결제 전환](../infra/migrations/0033_prepaid_bookings.sql) · [랜딩 결제 연결](../apps/server/src/booking/landing-attribution.ts)

## 업무별 테이블 찾기

아래는 운영·공용 테이블 56개 전체다. 외래키와 인덱스의 정확한 정의는 [마이그레이션](../infra/migrations/)에서 확인할 수 있다.

| 찾는 데이터      | 테이블                                                                                                                                                                                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 고객·직원·인증   | `customers`, `customer_social_accounts`, `customer_credentials`, `customer_auth_states`, `customer_signin_states`, `customer_signups`, `staff`, `staff_login_tokens`, `staff_login_locks`, `sessions`, `access_attempts`, `rate_limits`                     |
| 상품·주문·결제   | `packages`, `items`, `package_items`, `orders`, `order_items`, `payments`, `requests`, `deposit_reports`                                                                                                                                                    |
| 촬영 예약·배정   | `shoots`, `bookings`, `booking_time_options`, `booking_confirmations`, `booking_staff`, `slots`, `director_availability`, `director_days_off`, `director_item_skills`, `director_package_skills`                                                            |
| 준비·현장        | `booking_surveys`, `shoot_workspace`, `shoot_briefs`, `booking_tasks`, `booking_notes`, `shoot_places`, `neighborhoods`, `shoot_addons`, `shoot_sessions`, `guide_checks`, `uploads`, `booking_photos`                                                      |
| 안내·변경 이력   | `message_templates`, `notifications`, `booking_notices`, `booking_link_notifications`, `staff_notifications`, `shoot_kakao_messages`, `solapi_deliveries`, `booking_events`, `audit_events`                                                                 |
| 설정·캠페인·분석 | `settings`, `settings_history`, `template_settings`, `campaigns`, `campaign_entries`, `campaign_claims`, `analytics_events`, `landing_checkout_attributions`, `landing_orders`, `landing_order_sequences`, `landing_order_cancellations`, `mutation_guards` |

## 운영 시 확인할 관계

- **배정과 일정.** 패키지·아이템 자격, 휴무와 근무 시간, 다른 예약의 점유 구간을 확인한다. 후보가 여러 명이면 입사일, 직원 ID 순으로 배정한다. `booking_staff.released_at`이 비어 있는 행이 현재 담당이다. 설문 제출 후 담당 디렉터가 같은 예약의 미래 후보와 장소를 확정한다. 후보 제출만으로는 슬롯을 점유하지 않는다. [디렉터 자격과 순서](../apps/server/src/booking/directors.ts) · [후보 교체](../apps/server/src/booking/replace-time-options.ts) · [확정 처리](../apps/server/src/shoots/commands/schedule-confirmation.ts)
- **보드와 설문.** 보드의 여섯 단계는 기본 결제 상태, 서울 기준 확정 촬영일, `shoots.status`에서 계산한다. 촬영 다음 날부터 ‘촬영 완료’로 표시하며, 보정·전달과 후기·설문 단계의 현재 표시 기한은 촬영 후 10일이다. 고객의 사전 설문은 `booking_surveys`에 저장하고 수정 버전과 최초 제출 시각을 보존한다. [단계 판정](../apps/server/src/shoots/access.ts) · [단계 문구](../packages/domain/src/status.ts) · [설문 버전](../infra/migrations/0021_survey_revision.sql)
- **고객 가입.** 공통 로그인 화면의 카카오·네이버·구글 인증 요청은 `customer_signin_states`에 시작한 브라우저의 쿠키 해시와 함께 10분간 보관하고 한 번만 사용한다. 처음 보는 소셜 계정은 `customer_signups`에 30분간 대기시키고, 가입할 휴대전화로 보낸 6자리 인증번호와 이름·필수 동의를 확인한 뒤에만 `customer_social_accounts`에 연결한다. 예약이 없어도 가입할 수 있다. 처음 보는 번호는 `customers`를 새로 만들고, 주문으로 이미 있던 번호는 이름을 그대로 두고 그 번호의 비회원 주문을 회원 주문으로 연결한다. 약관·개인정보 동의 시각은 `customers.member_terms_agreed_at`, 선택 마케팅 수신은 `marketing_consent`·`marketing_consent_at`에 남긴다. 인증번호는 원문 대신 해시로 저장하고 5회 틀리면 대기를 지운다. 이메일 회원가입도 같은 대기(`provider='email'`, 제공자 식별값 없음)와 휴대전화 인증을 거친 뒤 `customer_credentials`에 소문자로 맞춘 이메일과 PBKDF2-SHA512 비밀번호 해시를 남긴다. 이메일은 대소문자 구분 없이 한 번만 쓸 수 있다. 고객 한 명(휴대전화)은 소셜 계정 하나 또는 이메일 계정 하나로만 가입하며, 가입 묶음의 마지막 확인(`mutation_guards`)이 동시에 들어온 다른 방법의 가입을 막는다. 이메일 로그인은 주소별 15분 10회로 제한하고 없는 계정도 같은 비밀번호 계산을 거친다. [가입 처리](../apps/server/src/security/customer-signup.ts) · [가입 스키마](../infra/migrations/0034_customer_social_signup.sql) · [회원 계정](../infra/migrations/0036_customer_member_accounts.sql) · [이메일 계정](../infra/migrations/0037_customer_email_accounts.sql)
- **고객 세션.** 고객 세션은 촬영 예약(`sessions.shoot_id`)이나 회원 계정(`sessions.customer_id`) 중 하나 이상에 묶인다. 소셜 로그인한 회원은 최근 예약이 있으면 그 예약과 계정에 함께 묶이고, 없으면 계정에만 묶여 어떤 촬영도 볼 수 없다. 계정 세션은 결제 후 `POST /auth/customer/booking`으로 최근 예약 세션으로 바뀐다.
- **로그인 시도 제한.** 고객 링크 로그인은 IP별 10분 30회로 제한하고, 실제 촬영 링크에만 `access_attempts`를 남긴다. 시도를 먼저 기록한 같은 문장의 결과로 허용 여부를 정해 병렬 요청도 링크별 5회 실패 뒤 10분 잠금을 넘지 못한다. 누적 20회 실패하면 `shoots.access_token_hash`를 알 수 없는 값으로 바꿔 링크를 무효화하고, 어드민이 새 링크를 발급해야 한다. 성공하면 기록을 지운다. 직원 비밀번호 로그인은 기존 IP·아이디별 15분 제한에 더해 `staff_login_locks`에 아이디 해시별로 실패를 세고 5회마다 15분에서 두 배씩 최대 4시간 잠근다. 없는 아이디도 같은 규칙으로 잠겨 계정 존재 여부가 드러나지 않는다. 대표는 `POST /staff/:id/unlock-login`으로 잠금을 풀 수 있다. 크론이 만료된 `rate_limits`, 30일 지난 쓰지 않는 링크의 `access_attempts`, 잠금이 끝나고 30일 지난 `staff_login_locks`를 지운다. [시도 제한](../apps/server/src/security/login-attempts.ts) · [스키마](../infra/migrations/0039_login_attempt_limits.sql)
- **알림톡.** 직원 알림은 `staff_notifications`의 발송 상태와 최초 확인 시각(`read_at`)을 각각 본다. 고객용 개인 링크는 `booking_link_notifications`가 관리한다. 고객 안내 발송은 `shoot_kakao_messages`와 `solapi_deliveries`에서 시도한 직원, 발송사 접수 여부, 메시지 ID를 확인한다. `accepted`는 솔라피 접수 상태다. [솔라피 접수 처리](../apps/server/src/notifications/send-alimtalk.ts) · [서비스 알림톡 스키마](../infra/migrations/0033_service_kakao_templates.sql)
- **사진과 파일.** 운영 업로드는 D1에 파일 정보와 객체 키를, 비공개 R2에 파일 본문을 저장한다. 직원 체험은 파일 본문까지 `staff_demo_file_chunks`에 나누어 저장한다. 데이터 이관 범위를 정할 때는 운영 D1과 R2를 함께 확인한다. [업로드 처리](../apps/server/src/files/uploads.ts) · [체험 저장소](../apps/server/src/database/staff-demo-storage.ts)
- **랜딩 지표.** `analytics_events`에 익명 세션, 페이지 조회, 클릭 대상을 기록한다. 이 열을 도입하기 전의 기록은 값이 비어 있을 수 있다. 결제창 발급 시 저장한 랜딩 세션과 주문 번호로 승인 통보를 연결한다. [세션·결제 스키마](../infra/migrations/0028_landing_sessions.sql) · [지표 집계](../apps/server/src/analytics/landing-comparison.ts)

## 스키마를 수정할 때

운영 영역에는 이전 SQL이 계속 사용하는 뷰 7개가 있다. `addons`, `surveys`, `shoot_plans`, `notes`, `timeline`, `director_skills`는 이름이 바뀐 테이블을 읽고, `legacy_order_snapshots`는 주문 생성 트리거가 구매 당시 값을 읽는 데 쓴다. 뷰와 트리거의 쓰기 경로를 함께 확인한다.

직원 체험은 같은 D1 안에서 대상 업무 테이블 이름에 `staff_demo_`를 붙여 읽고 쓴다. 운영 테이블을 바꾸면 그 테이블을 쓰는 체험 기능과 대응 사본도 확인한다. 체험 전용 `staff_demo_workspace`와 `staff_demo_file_chunks`, 그리고 `staff_fixture_`의 계정·세션·배정은 역할이 각각 다르다. [체험 스키마](../infra/migrations/0025_staff_demo_workspace.sql) · [체험 SQL 분리](../apps/server/src/database/staff-demo-storage.ts) · [스키마 격리 테스트](../tests/staff-demo-schema.test.ts)

예약·결제 변경은 [예약 운영 테스트](../tests/booking-operations.test.ts)와 [선결제 마이그레이션 테스트](../tests/prepaid-migration.test.ts)로 확인할 수 있다. 전체 적용 여부를 볼 때는 번호가 같은 두 `0033` 파일을 포함해 **파일명 전체**로 비교한다.
