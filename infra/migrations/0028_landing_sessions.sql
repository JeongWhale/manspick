-- 랜딩 세션과 결제창 발급을 연결하며 체험 업무 데이터는 별도로 보관합니다.
ALTER TABLE analytics_events ADD COLUMN session_id TEXT;
ALTER TABLE staff_demo_analytics_events ADD COLUMN session_id TEXT;
CREATE INDEX analytics_landing_time ON analytics_events(created_at) WHERE device_type IS NOT NULL;
CREATE INDEX analytics_session_time ON analytics_events(session_id, created_at, event_name) WHERE session_id IS NOT NULL;
CREATE INDEX staff_demo_analytics_landing_time ON staff_demo_analytics_events(created_at) WHERE device_type IS NOT NULL;
CREATE INDEX staff_demo_analytics_session_time ON staff_demo_analytics_events(session_id, created_at, event_name) WHERE session_id IS NOT NULL;

CREATE TABLE landing_checkout_attributions (
  order_no TEXT PRIMARY KEY, session_id TEXT NOT NULL, order_code TEXT NOT NULL, amount INTEGER NOT NULL,
  transaction_id TEXT UNIQUE, approved_at TEXT
);
CREATE INDEX landing_checkout_session ON landing_checkout_attributions(session_id);
CREATE TABLE staff_demo_landing_checkout_attributions (
  order_no TEXT PRIMARY KEY, session_id TEXT NOT NULL, order_code TEXT NOT NULL, amount INTEGER NOT NULL,
  transaction_id TEXT UNIQUE, approved_at TEXT
);
CREATE INDEX staff_demo_landing_checkout_session ON staff_demo_landing_checkout_attributions(session_id);
