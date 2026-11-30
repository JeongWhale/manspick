-- 공개 역할 체험에 쓰는 가짜 직원 세 명입니다. 실제 직원 계정에는 접근 권한을 부여하지 않습니다.
INSERT INTO staff_fixture_accounts(username,name,role,password_hash) VALUES
 ('ceo','체험 대표','admin','pbkdf2-sha512$100000$35fe728947c3ec844e16093fbdcb0102$6707bc71e5cf1d8d19a14dea12a93722e949eb4fa2e652293924aefb4ef6865e'),
 ('staff','체험 운영자','staff','pbkdf2-sha512$100000$95ed697fdf2cdb9c573b1a42ed3fdb74$6269707d63ca3b956df82ccf9c4942bd5c94ce16509e181048626330fd15dd03'),
 ('director','체험 디렉터','director','pbkdf2-sha512$100000$8bd3a2b20cf4d929ce6cf53ec4cb67d4$aa1c3f9517783aae650748f1c78afc0ac2b64dafd4c0fd216c8ad777b1cac3ab')
ON CONFLICT(username) DO NOTHING;
INSERT INTO staff_fixture_assignments(booking_id,director_username,version)
SELECT id, CASE WHEN id='demo-page-prep' THEN 'director' END, id='demo-page-prep'
FROM staff_fixture_shoots WHERE 1
ON CONFLICT(booking_id) DO NOTHING;
