-- 외부 요청 전에 업무 알림을 선점하고, 재시도해도 최초 발송사를 유지합니다.
CREATE TABLE solapi_deliveries (
  delivery_key TEXT PRIMARY KEY NOT NULL,
  request_hash TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('submitting','accepted','rejected','unknown','retryable')),
  group_id TEXT,
  message_id TEXT,
  code TEXT,
  updated_at INTEGER NOT NULL,
  CHECK ((state='accepted') = (group_id IS NOT NULL AND message_id IS NOT NULL))
);

ALTER TABLE staff_notifications ADD COLUMN delivery_provider TEXT CHECK (delivery_provider IN ('gateway','solapi'));
ALTER TABLE booking_link_notifications ADD COLUMN delivery_provider TEXT CHECK (delivery_provider IN ('gateway','solapi'));
ALTER TABLE staff_demo_staff_notifications ADD COLUMN delivery_provider TEXT CHECK (delivery_provider IN ('gateway','solapi'));
ALTER TABLE staff_demo_booking_link_notifications ADD COLUMN delivery_provider TEXT CHECK (delivery_provider IN ('gateway','solapi'));

-- 기존 어댑터가 수락했을 수 있는 건은 새 공급자로 다시 보내지 않습니다.
UPDATE staff_notifications SET delivery_provider='gateway' WHERE status='pending' AND delivery_attempts>0;
UPDATE booking_link_notifications SET delivery_provider='gateway' WHERE state='pending' AND attempts>0;
