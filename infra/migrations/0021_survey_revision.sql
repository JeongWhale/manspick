-- 다른 탭에서 수정한 설문을 덮어쓰지 않도록 실제 답변 변경에 버전을 부여합니다.
ALTER TABLE booking_surveys ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER booking_survey_revision AFTER UPDATE OF answers_json,page_done_json,submitted_at ON booking_surveys
WHEN OLD.answers_json IS NOT NEW.answers_json OR OLD.page_done_json IS NOT NEW.page_done_json OR OLD.submitted_at IS NOT NEW.submitted_at
BEGIN
  UPDATE booking_surveys SET revision=OLD.revision+1 WHERE booking_id=NEW.booking_id;
END;
