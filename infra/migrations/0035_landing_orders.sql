-- 랜딩 결제창을 발급할 때 구매자와 주문 구성을 보관하고, 검증된 최초 승인으로 만든 예약을 연결합니다.
CREATE TABLE landing_orders (
  order_no TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK(provider IN ('lucy','kovan')),
  order_code TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>0),
  buyer_name TEXT NOT NULL,
  buyer_phone TEXT NOT NULL,
  terms_consent INTEGER NOT NULL CHECK(terms_consent=1),
  privacy_consent INTEGER NOT NULL CHECK(privacy_consent=1),
  issued_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  transaction_id TEXT UNIQUE,
  approved_at TEXT,
  shoot_id TEXT UNIQUE REFERENCES shoots(id),
  booking_error TEXT
);
CREATE INDEX landing_orders_phone ON landing_orders(buyer_phone, issued_at);

-- 직원 체험 영역도 같은 이름 규칙으로 조회할 수 있게 사본을 둡니다.
CREATE TABLE staff_demo_landing_orders (
  order_no TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK(provider IN ('lucy','kovan')),
  order_code TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>0),
  buyer_name TEXT NOT NULL,
  buyer_phone TEXT NOT NULL,
  terms_consent INTEGER NOT NULL CHECK(terms_consent=1),
  privacy_consent INTEGER NOT NULL CHECK(privacy_consent=1),
  issued_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  transaction_id TEXT UNIQUE,
  approved_at TEXT,
  shoot_id TEXT UNIQUE REFERENCES staff_demo_shoots(id),
  booking_error TEXT
);
CREATE INDEX staff_demo_landing_orders_phone ON staff_demo_landing_orders(buyer_phone, issued_at);
