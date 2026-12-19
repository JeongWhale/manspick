-- 기록 없이 남은 R2 업로드 객체를 정기적으로 정리할 때 이어서 볼 목록 위치를 저장합니다.
CREATE TABLE storage_sweeps (name TEXT PRIMARY KEY, cursor TEXT, updated_at TEXT NOT NULL);
-- 촬영별·종류별 업로드 개수 상한을 확인하는 조회에 사용합니다.
CREATE INDEX uploads_by_shoot_kind ON uploads(shoot_id, kind);
