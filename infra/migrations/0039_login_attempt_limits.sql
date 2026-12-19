-- 고객 링크의 누적 실패 횟수와 직원 아이디별 로그인 잠금을 기록합니다.
ALTER TABLE access_attempts ADD COLUMN total_failures INTEGER NOT NULL DEFAULT 0;
UPDATE access_attempts SET total_failures=failures;
ALTER TABLE staff_demo_access_attempts ADD COLUMN total_failures INTEGER NOT NULL DEFAULT 0;
UPDATE staff_demo_access_attempts SET total_failures=failures;

CREATE TABLE staff_login_locks (identity_hash TEXT PRIMARY KEY, failures INTEGER NOT NULL DEFAULT 0, locked_until TEXT, attempt_id TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE staff_demo_staff_login_locks (identity_hash TEXT PRIMARY KEY, failures INTEGER NOT NULL DEFAULT 0, locked_until TEXT, attempt_id TEXT NOT NULL, updated_at TEXT NOT NULL);
