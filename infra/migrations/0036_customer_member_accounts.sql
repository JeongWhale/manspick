-- 예약이 없어도 카카오·네이버·구글로 가입한 고객 계정을 유지하도록 세션·소셜 계정·동의 기록을 넓힙니다.
-- SQLite는 CHECK 제약을 바꿀 수 없어 새 표를 만들어 복사한 뒤 이름을 바꿉니다.
-- 세션 표를 지우면 연결 대기(customer_auth_states)가 함께 지워지므로 먼저 보관했다가 되돌립니다.
PRAGMA defer_foreign_keys = true;
CREATE TABLE migration_0036_auth_states AS SELECT * FROM customer_auth_states;

-- 고객 세션은 촬영 예약(shoot_id) 또는 회원 계정(customer_id) 중 하나 이상에 묶입니다.
CREATE TABLE sessions_next (
 token_hash TEXT PRIMARY KEY,
 kind TEXT NOT NULL CHECK(kind IN ('staff','customer')),
 staff_id TEXT REFERENCES staff(id),
 shoot_id TEXT REFERENCES shoots(id),
 customer_id TEXT REFERENCES customers(id),
 token_version INTEGER,
 created_at TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 social_verified INTEGER NOT NULL DEFAULT 0 CHECK(social_verified IN (0,1)),
 CHECK((kind='staff' AND staff_id IS NOT NULL AND shoot_id IS NULL AND customer_id IS NULL)
  OR (kind='customer' AND staff_id IS NULL AND (shoot_id IS NOT NULL OR customer_id IS NOT NULL)))
);
INSERT INTO sessions_next(token_hash,kind,staff_id,shoot_id,customer_id,token_version,created_at,expires_at,social_verified)
 SELECT token_hash,kind,staff_id,shoot_id,NULL,token_version,created_at,expires_at,social_verified FROM sessions;
DROP TABLE sessions;
ALTER TABLE sessions_next RENAME TO sessions;
CREATE INDEX sessions_staff ON sessions(staff_id) WHERE kind='staff';
CREATE INDEX sessions_customer ON sessions(customer_id) WHERE customer_id IS NOT NULL;

CREATE TABLE customer_auth_states_next (
 state_hash TEXT PRIMARY KEY NOT NULL,
 session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
 booking_id TEXT NOT NULL REFERENCES bookings(id),
 provider TEXT NOT NULL CHECK(provider IN ('kakao','naver','google')),
 expires_at TEXT NOT NULL
);
INSERT INTO customer_auth_states_next SELECT state_hash,session_hash,booking_id,provider,expires_at FROM migration_0036_auth_states;
DROP TABLE customer_auth_states;
DROP TABLE migration_0036_auth_states;
ALTER TABLE customer_auth_states_next RENAME TO customer_auth_states;
CREATE INDEX customer_auth_expiry ON customer_auth_states(expires_at);

-- 한 고객 계정에는 소셜 계정 하나를 연결하고, 같은 소셜 계정은 한 고객에게만 연결합니다.
CREATE TABLE customer_social_accounts_next (
 id TEXT NOT NULL PRIMARY KEY,
 customer_id TEXT NOT NULL REFERENCES customers(id),
 provider TEXT NOT NULL CHECK(provider IN ('kakao','naver','google')),
 provider_subject TEXT NOT NULL CHECK(length(provider_subject)>0),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 last_login_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(provider,provider_subject), UNIQUE(customer_id,provider)
);
INSERT INTO customer_social_accounts_next SELECT id,customer_id,provider,provider_subject,created_at,last_login_at FROM customer_social_accounts;
DROP TABLE customer_social_accounts;
ALTER TABLE customer_social_accounts_next RENAME TO customer_social_accounts;

CREATE TABLE customer_signin_states_next (
 state_hash TEXT PRIMARY KEY NOT NULL,
 browser_hash TEXT NOT NULL,
 provider TEXT NOT NULL CHECK (provider IN ('kakao','naver','google')),
 expires_at TEXT NOT NULL
);
INSERT INTO customer_signin_states_next SELECT state_hash,browser_hash,provider,expires_at FROM customer_signin_states;
DROP TABLE customer_signin_states;
ALTER TABLE customer_signin_states_next RENAME TO customer_signin_states;
CREATE INDEX customer_signin_state_expiry ON customer_signin_states(expires_at);

CREATE TABLE customer_signups_next (
 token_hash TEXT PRIMARY KEY NOT NULL,
 provider TEXT NOT NULL CHECK (provider IN ('kakao','naver','google')),
 provider_subject TEXT NOT NULL CHECK (length(provider_subject)>0),
 phone TEXT,
 code_hash TEXT,
 code_expires_at TEXT,
 code_sends INTEGER NOT NULL DEFAULT 0 CHECK (code_sends>=0),
 failures INTEGER NOT NULL DEFAULT 0 CHECK (failures>=0),
 expires_at TEXT NOT NULL
);
INSERT INTO customer_signups_next SELECT token_hash,provider,provider_subject,phone,code_hash,code_expires_at,code_sends,failures,expires_at FROM customer_signups;
DROP TABLE customer_signups;
ALTER TABLE customer_signups_next RENAME TO customer_signups;
CREATE INDEX customer_signup_expiry ON customer_signups(expires_at);

-- 회원 가입 때 받은 약관·개인정보 동의 시각과 선택 마케팅 수신 동의를 고객에 남깁니다.
ALTER TABLE customers ADD COLUMN member_terms_agreed_at TEXT;
ALTER TABLE customers ADD COLUMN marketing_consent INTEGER NOT NULL DEFAULT 0 CHECK(marketing_consent IN (0,1));
ALTER TABLE customers ADD COLUMN marketing_consent_at TEXT;

-- 랜딩 결제가 승인되어 예약된 고객을 주문에 남깁니다.
ALTER TABLE landing_orders ADD COLUMN customer_id TEXT REFERENCES customers(id);
CREATE INDEX landing_orders_customer ON landing_orders(customer_id) WHERE customer_id IS NOT NULL;

-- 직원 체험 영역은 소셜 가입을 쓰지 않지만 같은 SQL이 실행되도록 열을 맞춥니다.
ALTER TABLE staff_demo_sessions ADD COLUMN customer_id TEXT REFERENCES staff_demo_customers(id);
ALTER TABLE staff_demo_customers ADD COLUMN member_terms_agreed_at TEXT;
ALTER TABLE staff_demo_customers ADD COLUMN marketing_consent INTEGER NOT NULL DEFAULT 0 CHECK(marketing_consent IN (0,1));
ALTER TABLE staff_demo_customers ADD COLUMN marketing_consent_at TEXT;
ALTER TABLE staff_demo_landing_orders ADD COLUMN customer_id TEXT REFERENCES staff_demo_customers(id);
