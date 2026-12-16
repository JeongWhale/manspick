-- 고객이 이메일·비밀번호로도 회원 가입하고 로그인할 수 있게 합니다.
-- 한 고객(휴대전화)은 소셜 계정 하나 또는 이메일 계정 하나로만 가입합니다. 이 규칙은 서버의 가입 처리에서 지킵니다.
CREATE TABLE customer_credentials (
 customer_id TEXT PRIMARY KEY NOT NULL REFERENCES customers(id),
 email TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK(length(email) BETWEEN 3 AND 254),
 password_hash TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 last_login_at TEXT
);

-- 가입 대기에 이메일 가입을 더합니다. 이메일 가입은 소셜 제공자의 식별값이 없습니다.
CREATE TABLE customer_signups_next (
 token_hash TEXT PRIMARY KEY NOT NULL,
 provider TEXT NOT NULL CHECK (provider IN ('kakao','naver','google','email')),
 provider_subject TEXT CHECK ((provider='email' AND provider_subject IS NULL) OR (provider!='email' AND length(provider_subject)>0)),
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

-- 직원 체험 영역은 이메일 가입을 쓰지 않지만 계정 세션 조회 SQL이 같은 표 이름으로 실행되도록 사본을 둡니다.
CREATE TABLE staff_demo_customer_credentials (
 customer_id TEXT PRIMARY KEY NOT NULL REFERENCES staff_demo_customers(id),
 email TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK(length(email) BETWEEN 3 AND 254),
 password_hash TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 last_login_at TEXT
);
