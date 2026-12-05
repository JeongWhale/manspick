# 예약과 운영 데이터

한 고객이 ‘하이브리드 + 의상 대여’를 고르고 화요일과 토요일을 희망하면 주문 1건, 예약 1건, 희망 일정 2건이 생긴다. 디렉터가 토요일을 확정해도 주문 금액과 처음 제출한 두 후보를 보존한다. 아래는 이 흐름에서 함께 읽고 쓰는 데이터다. 컬럼·외래키·인덱스·트리거의 정의는 [D1 스키마](../infra/migrations/)에서 확인한다.

## 주문과 수납

```mermaid
erDiagram
    packages ||--o{ package_items : "구성"
    items ||--o{ package_items : "포함 또는 선택 판매"
    packages ||--o{ orders : "판매"
    customers |o--o{ orders : "인증 후 연결"
    customers ||--o{ customer_social_accounts : "소셜 계정"
    orders ||--o{ order_items : "구매 내역"
    items ||--o{ order_items : "구매한 아이템"
    orders ||--o{ payments : "결제 기록"
    orders ||--o| bookings : "촬영 예약"
```

- `package_items`는 패키지에 포함된 수량과 선택 가능한 아이템을 정한다. 주문에는 구매 당시 패키지명·금액·소요 시간과 아이템별 이름·수량·단가를 저장한다. 상품을 편집해도 기존 주문의 구매 내역은 유지된다.
- 판매 경로와 외부 플랫폼 닉네임은 주문에, 카카오·구글 계정은 고객에 연결한다. 인증 전에는 주문의 `customer_id`가 비어 있을 수 있다.
- 크몽·숨고·프립·스마트스토어에서 이미 결제한 고객은 플랫폼 닉네임과 희망 일시를 제출하면 예약이 완료된다. 주문에는 상품 구성의 총액과 판매 경로·닉네임을 보관한다. 고객이 외부 플랫폼에서 지불한 금액을 입력하면 새 결제 기록에 그 금액을 저장한다. 이때의 `confirmed_at`은 맨즈픽의 예약 처리 시각이다. 외부 플랫폼 선결제는 맨즈픽 자체 수납 건수에서 제외한다.
- 직접결제의 완료 시점은 결제 승인이다. 고객이 모의 결제를 승인하면 서버가 표시 금액을 주문 총액과 대조하고, 거래 번호와 승인 시각을 기록하면서 예약을 설문 단계로 전환한다. 결제 기록의 `provider`는 `test_checkout`이며, 결제사와 거래 번호의 조합은 유일하다. 촬영 일정은 설문 제출 후 담당 디렉터가 확정한다.
- 이미 결제한 고객의 예약은 기본 결제 내역과 함께 설문 대기 상태로 저장한다. 선결제 접수로 작성한 내역은 결제사의 새 승인이나 추가 수납으로 집계하지 않는다. 기존 입금 신고와 처리 이력은 보존한다.

## 배정과 일정 확정

고객보드와 내 스케줄은 수납, 확정 일정의 서울 날짜, 촬영 상태로 같은 여섯 단계를 계산한다. 일정 대기 → 촬영 준비 → 촬영 당일 → 촬영 완료 → 전달 완료 → 후기 및 설문 완료 순서다. 확정 촬영일 다음 날 서울 자정부터 ‘촬영 완료’로 표시한다. 전달과 후기 처리는 직원이 기록한 단계를 따른다. 취소와 결제 대기는 단계 밖에 표시한다. 안내 템플릿의 단계 조건도 이 번호를 사용한다. [단계 조건 마이그레이션](../infra/migrations/0031_six_shoot_stages.sql)

미확정 예약의 후보를 교체할 때는 기존 후보 ID와 담당자의 가용성을 같은 트랜잭션에서 확인한다. 설문에는 별도의 `booking_surveys.revision`을 둔다. 답변·완료 페이지·제출 상태가 변경될 때 버전이 올라가며 최초 제출 시각은 유지한다. [후보 교체](../apps/server/src/booking/replace-time-options.ts) · [설문 버전](../infra/migrations/0021_survey_revision.sql)

```mermaid
erDiagram
    bookings ||--o{ booking_time_options : "희망 일정"
    bookings ||--o{ booking_staff : "담당 이력"
    staff ||--o{ booking_staff : "배정"
    staff ||--o{ director_item_skills : "아이템 자격"
    items ||--o{ director_item_skills : "수행 요건"
    staff ||--o{ director_availability : "근무 가능 구간"
    staff ||--o{ director_days_off : "직원별 근무 불가일"
    bookings ||--o| booking_confirmations : "현재 확정"
    booking_time_options ||--o| booking_confirmations : "채택된 후보"
```

1. 희망 일정은 예약 안에서 중복될 수 없고 제출만으로 슬롯을 점유하지 않는다. 서버는 신청 아이템 자격이 있고 후보 중 한 곳에서 필요한 시간 전체를 확보할 수 있는 디렉터를 찾는다. 입사일이 빠른 순서로 배정하며 동률이면 직원 ID로 결정한다. [예약 접수](../apps/server/src/booking/start.ts) · [디렉터 조회](../apps/server/src/booking/directors.ts)
2. `booking_staff.released_at`이 비어 있는 행이 현재 배정이다. 한 예약의 현재 담당 디렉터는 최대 한 명이다. 변경 전 담당자는 해제 시각과 함께 남는다.
3. 설문 제출 후 담당 디렉터가 예약에 속한 미래 후보 하나와 장소를 확정한다. 같은 트랜잭션에서 현재 담당자, 이전 확정, 자격·가능 시간·점유 충돌을 다시 확인하고 확정·슬롯·안내·이력을 기록한다. 후보 시작 시각이 달라도 점유 구간이 겹치면 확정할 수 없다. [일정 확정](../apps/server/src/shoots/commands/schedule-confirmation.ts)

직원의 로그인 아이디, 개별 salt를 포함한 비밀번호 해시, 대표 권한은 `staff`에 보관한다. 직원 한 명이 여러 날짜를 근무 불가일로 지정할 수 있고, 배정 시 디렉터의 해당 날짜를 제외한다.

## 촬영 운영

| 데이터                                             | 용도                                                                                                                                                                                      |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shoots`, `bookings`, `orders`                     | 촬영 상태·버전, 예약, 주문. 현재 서버는 세 행에 같은 ID를 부여한다. `bookings.order_id`는 유일하고 `bookings.id`는 촬영 ID를 참조한다.                                                    |
| `booking_surveys`, `shoot_briefs`, `booking_tasks` | 예약별 설문 응답과 제출 시각, 디렉터의 촬영 기획, 담당자별 할 일.                                                                                                                         |
| `booking_notes`, `booking_events`, `audit_events`  | 직원 메모, 촬영 상태 변경 이력, 계정·설정·템플릿 변경 전후 값과 행위자.                                                                                                                   |
| `uploads`, `booking_photos`                        | 파일 본문은 비공개 R2에 둔다. 내부 사진을 업로드하면 D1에 사진의 예약·객체 키·원래 이름·크기·업로더를 함께 기록한다.                                                                      |
| `booking_notices`, `staff_notifications`           | 고객 안내 이력과 직원별 담당 알림. 직원의 최초 확인 시각은 `read_at`에 기록한다. 담당 해제 시 남은 배정을 확인해 발송 대기를 취소하며, 미확인 개수는 취소된 알림을 제외한다.              |
| `booking_link_notifications`                       | 이전 주문에서 대기 중인 개인 링크 알림톡의 상태와 재시도 시각. 전송 대기에 필요한 번호와 URL은 암호화하고 발송사 접수·취소 시 지운다.                                                     |
| `campaigns`, `campaign_entries`                    | 캠페인 정의와 예약별 참여. 같은 예약은 동일 캠페인에 한 번 참여할 수 있다.                                                                                                                |
| `analytics_events`                                 | 랜딩 행동을 익명 30분 세션과 페이지 조회 ID로 연결하고 주문·인증·설문 이벤트를 기록한다. 이전 랜딩 기록의 세션 ID는 비어 있다. [지표 집계 기준](product-requirements.md#지표-확인-페이지) |
| `landing_checkout_attributions`                    | 운영 결제창 발급 시 주문 번호·구성·금액과 랜딩 세션을 연결한다. 서명을 검증한 최초 승인 통보에 거래 번호와 승인 시점을 기록한다.                                                          |

기존 SQL에서 사용하는 `addons`, `surveys`, `shoot_plans`, `notes`, `timeline`, `director_skills`는 현재 테이블을 가리키는 호환 뷰다. 뷰와 트리거를 변경할 때는 기존 촬영과 업로드가 새 경로에서도 조회·저장되는지 확인한다. [예약 DB 테스트](../tests/booking-operations.test.ts)

외부 알림을 처음 시도할 때 대기열의 `delivery_provider`를 고정한다. 솔라피에 보내는 건은 `solapi_deliveries.delivery_key`로 한 번만 선점하고, 요청 내용의 해시와 접수 결과·메시지 ID를 기록한다. 전화번호와 템플릿 변수의 원문은 이 테이블에 저장하지 않는다. [솔라피 마이그레이션](../infra/migrations/0030_solapi_deliveries.sql)

서비스 매뉴얼의 문구는 `message_templates`에 저장하고 노출 단계와 사용 조건은 `template_settings`에서 관리한다. 승인된 정보성 문구에 `solapi_template_id`를 연결하면 직원이 고객 상세에서 발송할 수 있다. `shoot_kakao_messages`는 촬영·템플릿 조합별 발송 시도와 담당자, 미리보기 확인값 및 접수 시각을 보관한다. 발송 결과는 같은 키의 `solapi_deliveries`와 연결된다. 채널로 직접 보낸 문구는 기존 `notifications`의 수동 확인 이력에 남는다. [서비스 카카오톡 마이그레이션](../infra/migrations/0033_service_kakao_templates.sql)
