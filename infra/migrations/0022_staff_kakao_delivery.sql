-- 직원 수신함에 새로 기록된 배정·일정 확정 알림만 외부 발송 대상으로 보관합니다.
ALTER TABLE staff_notifications ADD COLUMN delivery_payload TEXT;
ALTER TABLE staff_notifications ADD COLUMN delivery_due_at INTEGER;
ALTER TABLE staff_notifications ADD COLUMN delivery_attempts INTEGER NOT NULL DEFAULT 0;
CREATE INDEX staff_kakao_due ON staff_notifications(delivery_due_at,id)
  WHERE status='pending' AND delivery_due_at IS NOT NULL;

CREATE TRIGGER queue_staff_kakao AFTER INSERT ON staff_notifications
WHEN NEW.status='pending' AND NEW.kind IN ('assignment','schedule_confirmed') BEGIN
  UPDATE staff_notifications SET status='cancelled'
    WHERE NEW.kind='schedule_confirmed' AND id!=NEW.id AND booking_id=NEW.booking_id
      AND staff_id=NEW.staff_id AND kind=NEW.kind AND status='pending' AND delivery_due_at IS NOT NULL;
  UPDATE staff_notifications SET delivery_due_at=0,
    delivery_payload=CASE NEW.kind WHEN 'assignment' THEN
      json_object('template',NEW.kind,'staffId',NEW.staff_id,'bookingId',NEW.booking_id)
    ELSE (SELECT json_object('template',NEW.kind,'staffId',NEW.staff_id,'bookingId',NEW.booking_id,
                             'startsAt',t.starts_at,'location',c.location)
          FROM booking_confirmations c JOIN booking_time_options t ON t.id=c.option_id
          WHERE c.booking_id=NEW.booking_id) END
    WHERE id=NEW.id;
END;

CREATE TRIGGER finish_staff_kakao AFTER UPDATE OF status ON staff_notifications
WHEN NEW.status!='pending' AND NEW.delivery_due_at IS NOT NULL BEGIN
  UPDATE staff_notifications SET delivery_due_at=NULL,delivery_payload=NULL WHERE id=NEW.id;
END;
