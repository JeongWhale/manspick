-- 공통 로그인 화면의 카카오·구글 인증 요청과, 처음 가입한 소셜 계정의 휴대전화 확인 대기를 보관합니다.
CREATE TABLE customer_signin_states (
  state_hash TEXT PRIMARY KEY NOT NULL,
  browser_hash TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('kakao','google')),
  expires_at TEXT NOT NULL
);
CREATE INDEX customer_signin_state_expiry ON customer_signin_states(expires_at);

CREATE TABLE customer_signups (
  token_hash TEXT PRIMARY KEY NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('kakao','google')),
  provider_subject TEXT NOT NULL CHECK (length(provider_subject)>0),
  phone TEXT,
  code_hash TEXT,
  code_expires_at TEXT,
  code_sends INTEGER NOT NULL DEFAULT 0 CHECK (code_sends>=0),
  failures INTEGER NOT NULL DEFAULT 0 CHECK (failures>=0),
  expires_at TEXT NOT NULL
);
CREATE INDEX customer_signup_expiry ON customer_signups(expires_at);
