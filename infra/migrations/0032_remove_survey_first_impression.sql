-- 운영 및 직원 체험 설문에서 첫인사 평가만 제거하고 응답 시각, 버전, 분석 기록을 보존합니다.
-- UPDATE 트리거가 고객의 편집으로 집계하지 않도록 같은 행을 기존 식별자와 버전으로 교체합니다.
INSERT OR REPLACE INTO booking_surveys(rowid, booking_id, answers_json, page_done_json, submitted_at, updated_at, revision)
SELECT rowid, booking_id, json_remove(answers_json, '$.firstImpression'), page_done_json, submitted_at, updated_at, revision
FROM booking_surveys
WHERE json_valid(answers_json) AND json_type(answers_json, '$.firstImpression') IS NOT NULL;

INSERT OR REPLACE INTO staff_demo_booking_surveys(rowid, booking_id, answers_json, page_done_json, submitted_at, updated_at, revision)
SELECT rowid, booking_id, json_remove(answers_json, '$.firstImpression'), page_done_json, submitted_at, updated_at, revision
FROM staff_demo_booking_surveys
WHERE json_valid(answers_json) AND json_type(answers_json, '$.firstImpression') IS NOT NULL;
