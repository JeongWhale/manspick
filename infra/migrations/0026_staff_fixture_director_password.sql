-- 기존 체험 디렉터 계정에 남아 있는 초기 비밀번호 오타를 바로잡습니다.
UPDATE staff_fixture_accounts
SET password_hash='pbkdf2-sha512$100000$8bd3a2b20cf4d929ce6cf53ec4cb67d4$aa1c3f9517783aae650748f1c78afc0ac2b64dafd4c0fd216c8ad777b1cac3ab'
WHERE username='director' AND role='director'
 AND password_hash='pbkdf2-sha512$100000$6f0151e1feb21b6db0d050bb97f5ce31$b4b988a24bd5bb3945771714567f7d16bf4903acf9258798bd3a60cd9bd83067';

UPDATE staff_demo_staff
SET password_hash='pbkdf2-sha512$100000$8bd3a2b20cf4d929ce6cf53ec4cb67d4$aa1c3f9517783aae650748f1c78afc0ac2b64dafd4c0fd216c8ad777b1cac3ab'
WHERE id='demo-director' AND username='director' AND role='director'
 AND password_hash='pbkdf2-sha512$100000$6f0151e1feb21b6db0d050bb97f5ce31$b4b988a24bd5bb3945771714567f7d16bf4903acf9258798bd3a60cd9bd83067';
