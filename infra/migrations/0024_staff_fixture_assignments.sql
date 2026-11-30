-- 체험 직원 간 배정과 확인은 운영 배정·일정·알림 테이블과 별도로 저장합니다.
CREATE TABLE staff_fixture_assignments (
 booking_id TEXT PRIMARY KEY NOT NULL REFERENCES bookings(id)
   CHECK (booking_id IN ('demo-page-survey','demo-page-prep')),
 director_username TEXT REFERENCES staff_fixture_accounts(username) ON DELETE CASCADE
   CHECK (director_username IS NULL OR director_username='director'),
 confirmed_at TEXT,
 version INTEGER NOT NULL CHECK (version>=0),
 CHECK (confirmed_at IS NULL OR director_username IS 'director')
);

CREATE VIEW staff_fixture_board AS
SELECT f.id,f.customer_name,f.phone,f.status,f.package_id,f.package_snapshot,f.created_at,
 f.addons_json,f.total_amount,f.starts_at,f.payment_state,f.pending_requests,f.pending_notifications,
 'fixture-'||a.director_username AS director_id,d.name AS director_name,
 a.confirmed_at AS fixture_confirmed_at,a.version AS fixture_assignment_version
FROM staff_fixture_shoots f JOIN staff_fixture_assignments a ON a.booking_id=f.id
LEFT JOIN staff_fixture_accounts d ON d.username=a.director_username;

-- 0023과 두 체험 시드가 이미 적용된 DB도 같은 초기 배정으로 전환합니다.
INSERT INTO staff_fixture_assignments(booking_id,director_username,version)
SELECT id, CASE WHEN id='demo-page-prep' THEN 'director' END, id='demo-page-prep'
FROM staff_fixture_shoots WHERE EXISTS (SELECT 1 FROM staff_fixture_accounts WHERE username='director');
