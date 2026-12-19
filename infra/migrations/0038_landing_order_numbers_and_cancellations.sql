-- 랜딩 주문번호를 날짜별 일련번호(MP-YYYYMMDD-NNN)로 발급하고, 결제사 취소 통보와 비회원 서비스 알림 동의를 저장합니다.

-- 한국 날짜별 마지막 일련번호입니다. 결제창 발급 전에 한 문장으로 1씩 올려 받습니다.
CREATE TABLE landing_order_sequences (
  order_date TEXT PRIMARY KEY NOT NULL CHECK(length(order_date)=8),
  last_no INTEGER NOT NULL CHECK(last_no>0)
);

-- 결제사가 보낸 취소 통보를 한 건씩 남깁니다. 같은 통보가 다시 오면 event_key로 한 번만 반영합니다.
CREATE TABLE landing_order_cancellations (
  event_key TEXT PRIMARY KEY NOT NULL,
  order_no TEXT NOT NULL REFERENCES landing_orders(order_no),
  amount INTEGER NOT NULL CHECK(amount>0),
  cancelled_on TEXT,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX landing_order_cancellations_order ON landing_order_cancellations(order_no);

-- 누적 취소 금액과 전액 취소 시각, 비회원 서비스 알림(예약 접수·촬영 준비 링크) 동의입니다.
ALTER TABLE landing_orders ADD COLUMN cancelled_amount INTEGER NOT NULL DEFAULT 0 CHECK(cancelled_amount>=0);
ALTER TABLE landing_orders ADD COLUMN cancelled_at TEXT;
ALTER TABLE landing_orders ADD COLUMN service_notification_consent INTEGER NOT NULL DEFAULT 0 CHECK(service_notification_consent IN (0,1));

-- 결제 기록에도 결제사에서 취소된 금액과 전액 취소 시각을 남깁니다. 결제 상태 값(confirmed)은 승인 이력으로 유지합니다.
ALTER TABLE payments ADD COLUMN cancelled_amount INTEGER NOT NULL DEFAULT 0 CHECK(cancelled_amount>=0);
ALTER TABLE payments ADD COLUMN cancelled_at TEXT;

-- 직원 체험 영역도 같은 이름 규칙으로 조회할 수 있게 사본을 둡니다.
CREATE TABLE staff_demo_landing_order_sequences (
  order_date TEXT PRIMARY KEY NOT NULL CHECK(length(order_date)=8),
  last_no INTEGER NOT NULL CHECK(last_no>0)
);
CREATE TABLE staff_demo_landing_order_cancellations (
  event_key TEXT PRIMARY KEY NOT NULL,
  order_no TEXT NOT NULL REFERENCES staff_demo_landing_orders(order_no),
  amount INTEGER NOT NULL CHECK(amount>0),
  cancelled_on TEXT,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX staff_demo_landing_order_cancellations_order ON staff_demo_landing_order_cancellations(order_no);
ALTER TABLE staff_demo_landing_orders ADD COLUMN cancelled_amount INTEGER NOT NULL DEFAULT 0 CHECK(cancelled_amount>=0);
ALTER TABLE staff_demo_landing_orders ADD COLUMN cancelled_at TEXT;
ALTER TABLE staff_demo_landing_orders ADD COLUMN service_notification_consent INTEGER NOT NULL DEFAULT 0 CHECK(service_notification_consent IN (0,1));
ALTER TABLE staff_demo_payments ADD COLUMN cancelled_amount INTEGER NOT NULL DEFAULT 0 CHECK(cancelled_amount>=0);
ALTER TABLE staff_demo_payments ADD COLUMN cancelled_at TEXT;
