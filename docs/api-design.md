# 맨즈픽 예약 API

고객이 예약을 접수하고 희망 시간을 제출하면, 배정된 디렉터가 설문을 확인한 뒤 시간과 장소를 확정한다. 고객 앱은 로그인한 고객 세션의 예약 한 건을 다루고 운영 앱은 담당 범위 안에서 여러 예약을 검색한다. 경로 앞에는 모두 `/api`가 붙는다. [제품 요구사항](product-requirements.md) · [Figma 업무 흐름](https://www.figma.com/design/cDXVLqZAaWwZeyIo5pqnNl/?node-id=56-2)

## 고객 접수와 일정

| 화면 동작                       | 요청                                                                                       | 계약                                                                                                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 상품과 신규 예약 가능 시간 조회 | `GET /catalog`, `GET /availability`                                                        | 선택한 상품과 옵션 기준으로 서버가 시간을 계산한다.                                                                                                                                |
| 예약 신청                       | `POST /bookings`                                                                           | 고객이 희망 일정과 결제 경로를 명시한다. 총액, 자격과 배정 가능 여부는 서버가 확인한다.                                                                                            |
| 테스트 계정 로그인              | `POST /auth/customer/demo`, `GET /session`                                                 | 로컬 및 공개 고객 테스트 환경에서 `last4`로 지정된 가상 고객 세션을 만들고 서버에서 현재 촬영 ID를 확인한다.                                                                       |
| 직원 수기 등록                  | `POST /staff/bookings`                                                                     | 직원이 공용 접수 함수를 사용한다. 이력의 접수자는 로그인한 직원이다.                                                                                                               |
| 고객 홈 갱신                    | `GET /bookings/:id/overview`                                                               | 고객 본인의 진행 상태·결제 안내·희망 일정·확정 장소·설문 진행률을 반환한다.                                                                                                        |
| 설문 작성                       | `GET /bookings/:id/survey`, `PUT /bookings/:id/survey`, `POST /bookings/:id/survey/submit` | 받은 설문 버전을 저장할 때 함께 보낸다. 오래된 화면에서 내용을 덮어쓰면 409를 반환한다. 제출 시 필수 답변과 사진을 확인한다. 사진 목록은 기존 `GET /uploads?shootId=…`를 사용한다. |
| 희망 일정 재제출                | `GET /bookings/:id/time-options/availability`, `PUT /bookings/:id/time-options`            | 미확정 예약의 기존 후보가 모두 불가능할 때 고객이 교체한다. 서버가 기존 후보 ID와 담당자의 현재 가능 시간을 재검사하고 주문·결제·설문을 보존한다.                                  |
| 일정 확정·변경                  | `PUT /bookings/:id/confirmation`                                                           | 배정된 디렉터가 후보 ID와 장소를 제출한다. 변경할 때 이전 후보와 확정 시각을 함께 보낸다. 동일 요청을 재시도해도 슬롯과 이력은 한 번만 기록한다.                                   |

## 운영 화면

- 디렉터 담당 목록은 `GET /shoots?mine=true`를 사용한다. 서버가 조회 권한과 검색·기간·상태 조건을 적용한 뒤 커서로 페이지를 나눈다. 단계별 집계와 칸반은 `GET /shoots/board`, 주간 시간 점유는 `GET /schedule`에서 읽는다.
- 고객 검색은 `GET /customers?limit=20`에서 고객 ID와 가입일을 조회한다. 첫 소셜 계정 연결 시각이 최근인 회원부터 표시하고 미가입 예약 고객은 그 뒤에 표시한다. `q`로 이름 일부 또는 전화번호 뒤 4자리를 찾고, `packageId`와 `shootDate`로 예약을 좁힌다. 고객별로 조건에 맞는 최신 예약의 상세를 열 수 있다. 다음 페이지는 `cursor`, 패키지 선택지는 `includePackages=true`로 요청한다.
- 촬영 상세는 `?assignment=deferred`로 배정 후보 계산을 미룰 수 있다. 배정창을 열 때 `GET /shoots/:id/assignment-options`로 후보를 읽고, `POST /bookings/:id/assignments`로 담당자와 변경 사유를 저장한다. 기본 응답에는 담당 디렉터, 변경 버전과 이력이 담긴다.
- 내부 메모는 `POST /bookings/:id/notes`에 `Idempotency-Key`를 보낸다. 같은 직원·예약·키로 재전송하면 작성된 메모와 이력을 반환한다. 같은 키에 다른 본문을 보내면 409를 반환한다.
- 운영 정책과 상품 구성은 각각 `GET /settings/operations`, `GET /settings/catalog`로 읽는다. 저장은 `POST /settings/:section`으로 운영 정책·상품·근무/자격·휴무·캠페인에 필요한 값만 변경한다. 캠페인 목록은 `GET /campaigns`에서 읽는다.

## 호환성과 운영 연동

기존 고객 링크와 파일 URL, 구형 단일 시간 접수를 처리하는 `POST /start`, `GET /calendar`, 전체 촬영 상세·명령 및 통합 설정 경로를 지원한다. 현재 앱에서 쓰지 않는 `GET /statuses` 등은 외부 호출 여부를 확인한 뒤 폐기할 수 있다. 결과물 전달은 네이버 클라우드로 진행하며 내부 보정 작업과 셀렉 API는 제품 범위에서 제외한다. [기존 접수 처리](../apps/server/src/booking/start.ts) · [제품 요구사항](product-requirements.md)

직접결제 PG와 직원 카카오톡 발송사는 미정이다. PG 연동 전에는 운영 API에 `BOOKING_TEST_CHECKOUT=true`를 설정하면 고객 주문에서 모의 결제를 승인할 수 있다. 직원 알림은 배정·확정 시 수신자별로 기록하며, 운영용 발송 어댑터와 시작 시각이 설정되면 발송 전에 현재 배정을 확인하고 일시적인 실패를 같은 알림 키로 재시도한다. [운영 연결 방법](../apps/server/README.md)
