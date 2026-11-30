-- 운영 직원과 분리된 체험 계정·세션을 저장하고 두 가상 예약의 공개 목록 필드만 제공합니다.
CREATE TABLE staff_fixture_accounts (
 username TEXT PRIMARY KEY NOT NULL,
 name TEXT NOT NULL,
 role TEXT NOT NULL,
 password_hash TEXT NOT NULL,
 CHECK ((username='ceo' AND role='admin') OR (username='staff' AND role='staff') OR (username='director' AND role='director'))
);
CREATE TABLE staff_fixture_sessions (
 token_hash TEXT PRIMARY KEY NOT NULL,
 username TEXT NOT NULL REFERENCES staff_fixture_accounts(username) ON DELETE CASCADE,
 expires_at TEXT NOT NULL
);
CREATE INDEX staff_fixture_session_expiry ON staff_fixture_sessions(expires_at);

CREATE VIEW staff_fixture_shoots AS
SELECT s.id, c.name AS customer_name, c.phone, s.status, s.package_id,
 json_object('name', p.name) AS package_snapshot, s.created_at,
 '[]' AS addons_json, 0 AS total_amount, NULL AS starts_at,
 CASE WHEN s.id='demo-page-prep' THEN '체험 디렉터' END AS director_name,
 'confirmed' AS payment_state, 0 AS pending_requests, 0 AS pending_notifications
FROM shoots s JOIN customers c ON c.id=s.customer_id JOIN packages p ON p.id=s.package_id
WHERE ((s.id='demo-page-survey' AND c.name='정test' AND c.phone='01000011001')
    OR (s.id='demo-page-prep' AND c.name='강test' AND c.phone='01000011002'))
 AND c.id=s.id||'-customer'
 AND CASE WHEN json_valid(s.package_snapshot) THEN json_extract(s.package_snapshot,'$.customerPageFixture') END=s.id
 AND s.director_id IS NULL AND s.total_amount=0
 AND NOT EXISTS (SELECT 1 FROM payments WHERE shoot_id=s.id)
 AND NOT EXISTS (SELECT 1 FROM requests WHERE shoot_id=s.id)
 AND NOT EXISTS (SELECT 1 FROM shoot_addons WHERE shoot_id=s.id)
 AND NOT EXISTS (SELECT 1 FROM booking_staff WHERE booking_id=s.id)
 AND NOT EXISTS (SELECT 1 FROM booking_confirmations WHERE booking_id=s.id);
