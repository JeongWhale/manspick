-- 직원이 직접 확인한 시각을 기록하고, 개인별 미확인 알림 개수를 조회합니다.
ALTER TABLE staff_notifications ADD COLUMN read_at TEXT;
ALTER TABLE staff_demo_staff_notifications ADD COLUMN read_at TEXT;

CREATE INDEX staff_notifications_unread ON staff_notifications(staff_id)
 WHERE read_at IS NULL AND status!='cancelled';
CREATE INDEX staff_demo_staff_notifications_unread ON staff_demo_staff_notifications(staff_id)
 WHERE read_at IS NULL AND status!='cancelled';

CREATE INDEX staff_notifications_recent ON staff_notifications(staff_id,created_at DESC,id DESC)
 WHERE status!='cancelled';
CREATE INDEX staff_demo_staff_notifications_recent ON staff_demo_staff_notifications(staff_id,created_at DESC,id DESC)
 WHERE status!='cancelled';
