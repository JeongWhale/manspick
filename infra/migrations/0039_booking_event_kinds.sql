-- 예약 이벤트에 종류 값을 저장하고, 직원 일정 확정 알림을 사유 문구가 아니라 이벤트 종류로 만듭니다.
ALTER TABLE booking_events ADD COLUMN event_kind TEXT;
ALTER TABLE staff_demo_booking_events ADD COLUMN event_kind TEXT;
UPDATE booking_events SET event_kind='director_schedule_confirmed'
 WHERE event_kind IS NULL AND reason='담당 디렉터가 촬영 일시와 장소 확정';
UPDATE staff_demo_booking_events SET event_kind='director_schedule_confirmed'
 WHERE event_kind IS NULL AND reason='담당 디렉터가 촬영 일시와 장소 확정';

-- 기존 서버 코드가 쓰는 timeline 뷰에도 종류 값을 열어 같은 INSERT로 저장합니다. 뷰를 지우면 대체 트리거도 함께 지워집니다.
DROP VIEW timeline;
CREATE VIEW timeline AS SELECT id,booking_id AS shoot_id,from_status,to_status,actor_id,actor_name,reason,created_at,event_kind FROM booking_events;
CREATE TRIGGER legacy_timeline_insert INSTEAD OF INSERT ON timeline BEGIN
 INSERT INTO booking_events(id,booking_id,from_status,to_status,actor_id,actor_name,reason,created_at,event_kind) VALUES(NEW.id,NEW.shoot_id,NEW.from_status,NEW.to_status,NEW.actor_id,NEW.actor_name,NEW.reason,COALESCE(NEW.created_at,CURRENT_TIMESTAMP),NEW.event_kind);
END;
CREATE TRIGGER legacy_timeline_update INSTEAD OF UPDATE ON timeline BEGIN
 UPDATE booking_events SET id=NEW.id,booking_id=NEW.shoot_id,from_status=NEW.from_status,to_status=NEW.to_status,actor_id=NEW.actor_id,actor_name=NEW.actor_name,reason=NEW.reason,created_at=NEW.created_at,event_kind=NEW.event_kind WHERE id=OLD.id;
END;
CREATE TRIGGER legacy_timeline_delete INSTEAD OF DELETE ON timeline BEGIN
 DELETE FROM booking_events WHERE id=OLD.id;
END;

DROP VIEW staff_demo_timeline;
CREATE VIEW staff_demo_timeline AS SELECT id,booking_id AS shoot_id,from_status,to_status,actor_id,actor_name,reason,created_at,event_kind FROM staff_demo_booking_events;
CREATE TRIGGER staff_demo_legacy_timeline_insert INSTEAD OF INSERT ON staff_demo_timeline BEGIN
 INSERT INTO staff_demo_booking_events(id,booking_id,from_status,to_status,actor_id,actor_name,reason,created_at,event_kind) VALUES(NEW.id,NEW.shoot_id,NEW.from_status,NEW.to_status,NEW.actor_id,NEW.actor_name,NEW.reason,COALESCE(NEW.created_at,CURRENT_TIMESTAMP),NEW.event_kind);
END;
CREATE TRIGGER staff_demo_legacy_timeline_update INSTEAD OF UPDATE ON staff_demo_timeline BEGIN
 UPDATE staff_demo_booking_events SET id=NEW.id,booking_id=NEW.shoot_id,from_status=NEW.from_status,to_status=NEW.to_status,actor_id=NEW.actor_id,actor_name=NEW.actor_name,reason=NEW.reason,created_at=NEW.created_at,event_kind=NEW.event_kind WHERE id=OLD.id;
END;
CREATE TRIGGER staff_demo_legacy_timeline_delete INSTEAD OF DELETE ON staff_demo_timeline BEGIN
 DELETE FROM staff_demo_booking_events WHERE id=OLD.id;
END;

-- 종류가 없는 행의 사유 비교는 마이그레이션 직후 아직 교체되지 않은 이전 Worker의 확정만 받기 위한 임시 경로입니다.
-- 새 서버는 항상 종류를 저장하므로 문구를 바꿔도 알림이 유지됩니다. 배포가 끝나면 이후 마이그레이션에서 제거할 수 있습니다.
DROP TRIGGER IF EXISTS notify_confirmed_schedule;
CREATE TRIGGER notify_confirmed_schedule AFTER INSERT ON booking_events
 WHEN NEW.event_kind='director_schedule_confirmed'
  OR (NEW.event_kind IS NULL AND NEW.reason='담당 디렉터가 촬영 일시와 장소 확정') BEGIN
 INSERT INTO staff_notifications(id,booking_id,event_id,staff_id,kind,body)
 SELECT lower(hex(randomblob(16))),NEW.booking_id,NEW.id,s.staff_id,'schedule_confirmed','담당 촬영 일정이 확정되었습니다.'
 FROM (SELECT DISTINCT staff_id FROM booking_staff WHERE booking_id=NEW.booking_id AND released_at IS NULL) s;
END;
DROP TRIGGER IF EXISTS staff_demo_notify_confirmed_schedule;
CREATE TRIGGER staff_demo_notify_confirmed_schedule AFTER INSERT ON staff_demo_booking_events
 WHEN NEW.event_kind='director_schedule_confirmed'
  OR (NEW.event_kind IS NULL AND NEW.reason='담당 디렉터가 촬영 일시와 장소 확정') BEGIN
 INSERT INTO staff_demo_staff_notifications(id,booking_id,event_id,staff_id,kind,body)
 SELECT lower(hex(randomblob(16))),NEW.booking_id,NEW.id,s.staff_id,'schedule_confirmed','담당 촬영 일정이 확정되었습니다.'
 FROM (SELECT DISTINCT staff_id FROM staff_demo_booking_staff WHERE booking_id=NEW.booking_id AND released_at IS NULL) s;
END;
