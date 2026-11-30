-- 가상 직원 업무를 같은 D1의 별도 테이블에 저장합니다. 운영 데이터는 읽거나 복사하지 않습니다.

-- 생성 원본: scripts/generate-staff-demo-migration.mjs, 업무 스키마 0022 및 합성 시드.

CREATE TABLE staff_demo_staff (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), auth_version INTEGER NOT NULL DEFAULT 0, hired_on TEXT CHECK(hired_on IS NULL OR (date(hired_on) IS NOT NULL AND date(hired_on)=hired_on)), username TEXT COLLATE NOCASE, password_hash TEXT, role TEXT NOT NULL DEFAULT 'staff' CHECK(role IN ('admin','staff','director')), is_ceo INTEGER NOT NULL DEFAULT 0 CHECK(is_ceo IN (0,1) AND (is_ceo=0 OR role='admin')));

CREATE TABLE staff_demo_packages (id TEXT PRIMARY KEY, name TEXT NOT NULL, price_krw INTEGER NOT NULL CHECK(price_krw>=0), original_price_krw INTEGER NOT NULL, shoot_duration_minutes INTEGER NOT NULL, outfits INTEGER NOT NULL, description TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT);

CREATE TABLE "staff_demo_items" (id TEXT PRIMARY KEY, name TEXT NOT NULL, unit_price_krw INTEGER NOT NULL CHECK(unit_price_krw>=0), description TEXT NOT NULL, max_quantity INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT, is_archived INTEGER NOT NULL DEFAULT 0 CHECK(is_archived IN (0,1) AND (is_archived=0 OR active=0)));

CREATE TABLE "staff_demo_director_item_skills" (director_id TEXT NOT NULL REFERENCES staff_demo_staff(id), item_id TEXT NOT NULL REFERENCES "staff_demo_items"(id), PRIMARY KEY(director_id,item_id));

CREATE TABLE staff_demo_director_days_off (director_id TEXT NOT NULL REFERENCES staff_demo_staff(id), date TEXT NOT NULL, PRIMARY KEY(director_id,date));

CREATE TABLE staff_demo_neighborhoods (id TEXT PRIMARY KEY, name TEXT NOT NULL, meeting_point TEXT);

CREATE TABLE staff_demo_settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);

CREATE TABLE staff_demo_customers (id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE staff_demo_shoots (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES staff_demo_customers(id), access_token_hash TEXT NOT NULL UNIQUE,
 token_version INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'payment_pending', package_id TEXT NOT NULL REFERENCES staff_demo_packages(id),
 package_snapshot TEXT NOT NULL, total_amount INTEGER NOT NULL CHECK(total_amount>=0), director_id TEXT REFERENCES staff_demo_staff(id), starts_at TEXT, ends_at TEXT, survey_due_at TEXT, outfit_due_at TEXT, cancelled_at TEXT, cancelled_reason TEXT, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE staff_demo_shoot_addons (shoot_id TEXT NOT NULL REFERENCES staff_demo_shoots(id), addon_id TEXT NOT NULL REFERENCES "staff_demo_items"(id), name TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0), unit_price INTEGER NOT NULL, PRIMARY KEY(shoot_id,addon_id));

CREATE TABLE staff_demo_shoot_places (id TEXT PRIMARY KEY, shoot_id TEXT NOT NULL REFERENCES staff_demo_shoots(id), neighborhood_id TEXT REFERENCES staff_demo_neighborhoods(id), label TEXT NOT NULL, map_url TEXT, visible INTEGER NOT NULL DEFAULT 0);

CREATE TABLE staff_demo_payments (id TEXT PRIMARY KEY, shoot_id TEXT NOT NULL REFERENCES staff_demo_shoots(id), kind TEXT NOT NULL, channel TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>=0), depositor TEXT, state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','confirmed','released')), held_until TEXT, confirmed_at TEXT, confirmed_by TEXT REFERENCES staff_demo_staff(id), order_id TEXT REFERENCES staff_demo_orders(id), provider TEXT, provider_transaction_id TEXT);

CREATE TABLE staff_demo_slots (id TEXT PRIMARY KEY, director_id TEXT NOT NULL REFERENCES staff_demo_staff(id), date TEXT NOT NULL, time TEXT NOT NULL CHECK(time IN ('11:00','13:00','15:00','17:00')), shoot_id TEXT NOT NULL REFERENCES staff_demo_shoots(id), UNIQUE(director_id,date,time));

CREATE TABLE "staff_demo_booking_surveys" (booking_id TEXT PRIMARY KEY REFERENCES staff_demo_shoots(id), answers_json TEXT NOT NULL DEFAULT '{}', page_done_json TEXT NOT NULL DEFAULT '[]', submitted_at TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, revision INTEGER NOT NULL DEFAULT 0);

CREATE TABLE staff_demo_uploads (id TEXT PRIMARY KEY, shoot_id TEXT NOT NULL REFERENCES staff_demo_shoots(id), kind TEXT NOT NULL, object_key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, content_type TEXT NOT NULL, size INTEGER NOT NULL CHECK(size>0), visible INTEGER NOT NULL DEFAULT 0, uploaded_by TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, retry_fingerprint TEXT);

CREATE TABLE staff_demo_guide_checks (shoot_id TEXT NOT NULL REFERENCES staff_demo_shoots(id), guide_key TEXT NOT NULL, checked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(shoot_id,guide_key));

CREATE TABLE staff_demo_access_attempts (token_hash TEXT PRIMARY KEY, failures INTEGER NOT NULL DEFAULT 0, locked_until TEXT, updated_at TEXT NOT NULL);

CREATE TABLE "staff_demo_shoot_briefs" (booking_id TEXT PRIMARY KEY REFERENCES staff_demo_shoots(id), concept TEXT NOT NULL, outfits TEXT NOT NULL, note TEXT NOT NULL, shared_at TEXT NOT NULL);

CREATE TABLE staff_demo_shoot_sessions (shoot_id TEXT PRIMARY KEY REFERENCES staff_demo_shoots(id), steps_json TEXT NOT NULL DEFAULT '[]', outfit_no INTEGER NOT NULL DEFAULT 1, done_at TEXT);

CREATE TABLE staff_demo_requests (id TEXT PRIMARY KEY, shoot_id TEXT NOT NULL REFERENCES staff_demo_shoots(id), state TEXT NOT NULL DEFAULT 'new' CHECK(state IN ('new','processing','complete','rejected')), message TEXT, upload_id TEXT REFERENCES staff_demo_uploads(id), handled_by TEXT REFERENCES staff_demo_staff(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, type TEXT NOT NULL DEFAULT 'deposit' CHECK(type IN ('deposit','review')));

CREATE TABLE staff_demo_message_templates (key TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, auto INTEGER NOT NULL DEFAULT 0);

CREATE TABLE staff_demo_notifications (id TEXT PRIMARY KEY, shoot_id TEXT NOT NULL REFERENCES staff_demo_shoots(id), kind TEXT NOT NULL, body TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'local_pending' CHECK(state IN ('local_pending','cancelled','manually_confirmed')), send_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE "staff_demo_booking_events" (id TEXT PRIMARY KEY, booking_id TEXT NOT NULL REFERENCES staff_demo_shoots(id), from_status TEXT, to_status TEXT, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE "staff_demo_booking_notes" (id TEXT PRIMARY KEY, booking_id TEXT NOT NULL REFERENCES staff_demo_shoots(id), text TEXT NOT NULL, author_staff_id TEXT NOT NULL REFERENCES staff_demo_staff(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT);

CREATE TABLE staff_demo_campaigns (id TEXT PRIMARY KEY, name TEXT NOT NULL, amount INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);

CREATE TABLE staff_demo_campaign_claims (id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL REFERENCES staff_demo_campaigns(id), shoot_id TEXT NOT NULL REFERENCES staff_demo_shoots(id), request_id TEXT NOT NULL UNIQUE REFERENCES staff_demo_requests(id), state TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(campaign_id,shoot_id));

CREATE TABLE staff_demo_sessions (token_hash TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('staff','customer')), staff_id TEXT REFERENCES staff_demo_staff(id), shoot_id TEXT REFERENCES staff_demo_shoots(id), token_version INTEGER, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, social_verified INTEGER NOT NULL DEFAULT 0 CHECK(social_verified IN (0,1)), CHECK((kind='staff' AND staff_id IS NOT NULL AND shoot_id IS NULL) OR (kind='customer' AND shoot_id IS NOT NULL AND staff_id IS NULL)));

CREATE TABLE staff_demo_rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, resets_at TEXT NOT NULL);

CREATE TABLE staff_demo_mutation_guards (id TEXT PRIMARY KEY, ok INTEGER NOT NULL CHECK(ok=1));

CREATE TABLE staff_demo_shoot_workspace (
 shoot_id TEXT PRIMARY KEY REFERENCES staff_demo_shoots(id),
 preparation_json TEXT,
 preparation_confirmed_at TEXT,
 field_memo TEXT NOT NULL DEFAULT '',
 profile_json TEXT
);

CREATE TABLE staff_demo_template_settings (
 template_key TEXT PRIMARY KEY REFERENCES staff_demo_message_templates(key),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 condition_text TEXT NOT NULL DEFAULT ''
, rules_json TEXT);

CREATE TABLE staff_demo_settings_history (
 id TEXT PRIMARY KEY,
 actor_id TEXT NOT NULL REFERENCES staff_demo_staff(id),
 setting_key TEXT NOT NULL,
 previous_json TEXT,
 next_json TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE staff_demo_staff_login_tokens (
  token_hash TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES staff_demo_staff(id),
  expires_at TEXT NOT NULL
, auth_version INTEGER NOT NULL DEFAULT 0);

CREATE TABLE staff_demo_audit_events (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  previous_json TEXT NOT NULL,
  next_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE staff_demo_orders (
 id TEXT NOT NULL PRIMARY KEY,
 customer_id TEXT REFERENCES staff_demo_customers(id),
 package_id TEXT NOT NULL REFERENCES staff_demo_packages(id),
 package_name TEXT,
 package_price_krw INTEGER CHECK(package_price_krw>=0),
 shoot_duration_minutes INTEGER CHECK(shoot_duration_minutes>0),
 total_amount_krw INTEGER NOT NULL CHECK(total_amount_krw>=0),
 sales_channel TEXT,
 platform_nickname TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);

CREATE TABLE staff_demo_order_items (
 order_id TEXT NOT NULL REFERENCES staff_demo_orders(id),
 item_id TEXT NOT NULL REFERENCES "staff_demo_items"(id),
 inclusion_type TEXT NOT NULL CHECK(inclusion_type IN ('included','additional')),
 item_name TEXT NOT NULL,
 quantity INTEGER NOT NULL CHECK(quantity>0),
 unit_price_krw INTEGER NOT NULL CHECK(unit_price_krw>=0),
 PRIMARY KEY(order_id,item_id,inclusion_type),
 CHECK(inclusion_type!='included' OR unit_price_krw=0)
);

CREATE TABLE staff_demo_bookings (
 id TEXT NOT NULL PRIMARY KEY REFERENCES staff_demo_shoots(id),
 order_id TEXT NOT NULL UNIQUE REFERENCES staff_demo_orders(id),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);

CREATE TABLE staff_demo_booking_time_options (
 id TEXT NOT NULL PRIMARY KEY,
 booking_id TEXT NOT NULL REFERENCES staff_demo_bookings(id),
 starts_at TEXT NOT NULL,
 UNIQUE(booking_id,starts_at),
 UNIQUE(booking_id,id)
);

CREATE TABLE staff_demo_booking_staff (
 id INTEGER PRIMARY KEY,
 booking_id TEXT NOT NULL REFERENCES staff_demo_bookings(id),
 staff_id TEXT NOT NULL REFERENCES staff_demo_staff(id),
 assigned_at TEXT NOT NULL,
 released_at TEXT
, role TEXT NOT NULL DEFAULT 'director' CHECK(role IN ('director','cs')));

CREATE TABLE staff_demo_director_availability (
 director_id TEXT NOT NULL REFERENCES staff_demo_staff(id),
 starts_at TEXT NOT NULL,
 ends_at TEXT NOT NULL,
 CHECK(julianday(starts_at) IS NOT NULL AND julianday(ends_at)>julianday(starts_at) AND julianday(ends_at) IS NOT NULL),
 PRIMARY KEY(director_id,starts_at)
);

CREATE TABLE staff_demo_booking_confirmations (
 booking_id TEXT NOT NULL PRIMARY KEY REFERENCES staff_demo_bookings(id),
 option_id TEXT NOT NULL,
 confirmed_by_staff_id TEXT NOT NULL REFERENCES staff_demo_staff(id),
 location TEXT NOT NULL CHECK(length(trim(location))>0),
 confirmed_at TEXT NOT NULL,
 occupancy_starts_at TEXT NOT NULL,
 occupancy_ends_at TEXT NOT NULL CHECK(occupancy_ends_at>occupancy_starts_at),
 FOREIGN KEY(booking_id,option_id) REFERENCES staff_demo_booking_time_options(booking_id,id)
);

CREATE VIEW staff_demo_legacy_order_snapshots AS SELECT s.id,s.customer_id,s.package_id,
 CASE WHEN json_valid(s.package_snapshot) THEN json_extract(s.package_snapshot,'$.name') END AS package_name,
 CASE WHEN json_valid(s.package_snapshot) THEN json_extract(s.package_snapshot,'$.price') END AS package_price_krw,
 CASE WHEN json_valid(s.package_snapshot) THEN json_extract(s.package_snapshot,'$.duration') END AS shoot_duration_minutes,
 s.total_amount AS total_amount_krw,s.created_at,s.created_at AS updated_at
 FROM staff_demo_shoots s;

CREATE TABLE staff_demo_deposit_reports (
 request_id TEXT NOT NULL PRIMARY KEY REFERENCES staff_demo_requests(id),
 payment_id TEXT NOT NULL REFERENCES staff_demo_payments(id)
, reported_depositor TEXT);

CREATE TABLE staff_demo_package_items (
 package_id TEXT NOT NULL REFERENCES staff_demo_packages(id),
 item_id TEXT NOT NULL REFERENCES "staff_demo_items"(id),
 inclusion_type TEXT NOT NULL CHECK(inclusion_type IN ('included','optional')),
 quantity INTEGER NOT NULL CHECK(quantity>0),
 PRIMARY KEY(package_id,item_id)
);

CREATE TABLE staff_demo_customer_social_accounts (
 id TEXT NOT NULL PRIMARY KEY,
 customer_id TEXT NOT NULL REFERENCES staff_demo_customers(id),
 provider TEXT NOT NULL CHECK(provider IN ('kakao','google')),
 provider_subject TEXT NOT NULL CHECK(length(provider_subject)>0),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 last_login_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(provider,provider_subject), UNIQUE(customer_id,provider)
);

CREATE TABLE staff_demo_customer_auth_states (
 state_hash TEXT PRIMARY KEY NOT NULL,
 session_hash TEXT NOT NULL REFERENCES staff_demo_sessions(token_hash) ON DELETE CASCADE,
 booking_id TEXT NOT NULL REFERENCES staff_demo_bookings(id),
 provider TEXT NOT NULL CHECK(provider IN ('kakao','google')),
 expires_at TEXT NOT NULL
);

CREATE TABLE staff_demo_booking_tasks (
 id TEXT PRIMARY KEY NOT NULL, booking_id TEXT NOT NULL REFERENCES staff_demo_bookings(id),
 title TEXT NOT NULL CHECK(length(trim(title))>0), assigned_to_staff_id TEXT REFERENCES staff_demo_staff(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at TEXT
);

CREATE TABLE staff_demo_booking_notices (
 id TEXT PRIMARY KEY NOT NULL, booking_id TEXT NOT NULL REFERENCES staff_demo_bookings(id),
 template_key TEXT REFERENCES staff_demo_message_templates(key), body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE staff_demo_staff_notifications (
 id TEXT PRIMARY KEY NOT NULL, booking_id TEXT NOT NULL REFERENCES staff_demo_bookings(id), event_id TEXT REFERENCES "staff_demo_booking_events"(id),
 staff_id TEXT NOT NULL REFERENCES staff_demo_staff(id), template_key TEXT REFERENCES staff_demo_message_templates(key),
 kind TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','failed','cancelled')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, sent_at TEXT, delivery_payload TEXT, delivery_due_at INTEGER, delivery_attempts INTEGER NOT NULL DEFAULT 0, UNIQUE(event_id,staff_id,kind)
);

CREATE TABLE staff_demo_campaign_entries (
 id TEXT PRIMARY KEY NOT NULL, campaign_id TEXT NOT NULL REFERENCES staff_demo_campaigns(id),booking_id TEXT NOT NULL REFERENCES staff_demo_bookings(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(campaign_id,booking_id)
);

CREATE TABLE staff_demo_analytics_events (
 id TEXT PRIMARY KEY NOT NULL, event_name TEXT NOT NULL, visitor_id TEXT, booking_id TEXT REFERENCES staff_demo_bookings(id),
 sales_channel TEXT, device_type TEXT, section TEXT, duration_ms INTEGER CHECK(duration_ms>=0), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE VIEW staff_demo_addons AS SELECT id,name,unit_price_krw AS price,description,max_quantity,active FROM staff_demo_items;

CREATE VIEW staff_demo_director_skills AS SELECT director_id,item_id AS addon_id FROM staff_demo_director_item_skills;

CREATE VIEW staff_demo_surveys AS SELECT booking_id AS shoot_id,answers_json,page_done_json,submitted_at,updated_at FROM staff_demo_booking_surveys;

CREATE VIEW staff_demo_shoot_plans AS SELECT booking_id AS shoot_id,concept,outfits,note,shared_at FROM staff_demo_shoot_briefs;

CREATE VIEW staff_demo_notes AS SELECT id,booking_id AS shoot_id,text,author_staff_id AS author_id,created_at FROM staff_demo_booking_notes;

CREATE VIEW staff_demo_timeline AS SELECT id,booking_id AS shoot_id,from_status,to_status,actor_id,actor_name,reason,created_at FROM staff_demo_booking_events;

CREATE TABLE staff_demo_booking_photos (
 id TEXT PRIMARY KEY NOT NULL REFERENCES staff_demo_uploads(id), booking_id TEXT NOT NULL REFERENCES staff_demo_bookings(id),
 object_key TEXT NOT NULL UNIQUE, original_filename TEXT NOT NULL, mime_type TEXT NOT NULL,
 size_bytes INTEGER NOT NULL CHECK(size_bytes>0), uploaded_by_staff_id TEXT NOT NULL REFERENCES staff_demo_staff(id), uploaded_at TEXT NOT NULL
);

CREATE TABLE staff_demo_director_package_skills (
 director_id TEXT NOT NULL REFERENCES staff_demo_staff(id),
 package_id TEXT NOT NULL REFERENCES staff_demo_packages(id),
 PRIMARY KEY(director_id,package_id)
);

CREATE TABLE staff_demo_booking_link_notifications (
 shoot_id TEXT PRIMARY KEY REFERENCES staff_demo_shoots(id) ON DELETE CASCADE,
 state TEXT NOT NULL CHECK(state IN ('pending','accepted','failed','cancelled','simulated','unavailable')),
 payload TEXT,
 attempts INTEGER NOT NULL DEFAULT 0,
 next_attempt_at INTEGER NOT NULL DEFAULT 0,
 CHECK ((state='pending') = (payload IS NOT NULL))
);

INSERT INTO staff_demo_message_templates(key,title,body,auto) VALUES
('01-os-link','OS 링크 안내','{고객명}님, 나의 촬영 안내를 확인해주세요.
{OS링크}',0),
('02-survey','설문 작성 안내','{고객명}님, 촬영 준비를 위한 설문을 작성해주세요.
{OS링크}',0),
('03-survey-reminder','설문 리마인드','{고객명}님, 아직 작성하지 않은 설문을 확인해주세요.
{OS링크}',0),
('04-schedule','일정 선택 안내','{고객명}님, 촬영 가능한 일정을 선택해주세요.
{OS링크}',0),
('05-confirmation','촬영 확정 안내','{고객명}님, {촬영일} {촬영시간} 촬영 일정을 확인해주세요.
담당 디렉터 {디렉터}
{OS링크}',0),
('06-preparation','준비물 · 의상','{고객명}님, {촬영일} 촬영 준비 안내드려요 :)

👔 의상 {의상벌수}벌 준비해주세요. 셔츠·니트처럼 단색 위주가 좋아요.
👟 신발은 깨끗한 단색 스니커즈나 로퍼를 추천드려요.
💈 {부가서비스}

자세한 준비 체크리스트는 여기서 확인하실 수 있어요 → {OS링크}',0),
('07-hair','부가서비스 · 헤어','{고객명}님, 선택하신 부가서비스 안내를 확인해주세요.
{부가서비스}
{OS링크}',0),
('08-location','장소 · 주차','{고객명}님, 촬영 장소와 주차 안내를 확인해주세요.
{장소}
{OS링크}',0),
('09-cancellation','변경 · 취소 규정','{고객명}님, 일정 변경·취소 규정을 준비 안내에서 확인해주세요.
{OS링크}',0),
('10-day-before','D-1 리마인드','{고객명}님, 내일 {촬영시간} 촬영 안내를 확인해주세요.
{장소}
{OS링크}',0),
('12-delivery','촬영 결과물 전달 안내','{고객명}님, 네이버 클라우드로 촬영 결과물을 전달드렸습니다.',0),
('13-review','후기 요청','{고객명}님, 촬영 후기를 남겨주세요.',0),
('14-originals','원본 제공 안내','{고객명}님, 안내받은 네이버 클라우드 링크에서 촬영 원본을 확인해주세요.',0),
('15-referral','지인소개 이벤트','운영자 확인이 필요한 지인소개 이벤트 안내 초안입니다.',0);

INSERT INTO staff_demo_template_settings(template_key,active,condition_text,rules_json) VALUES
('01-os-link',0,'운영 문구 확인 전 비활성 초안','{"stages":[1],"packageIds":[],"addonIds":[],"roles":["admin","staff","director"]}'),
('02-survey',0,'운영 문구 확인 전 비활성 초안','{"stages":[3],"packageIds":[],"addonIds":[],"roles":["admin","staff","director"]}'),
('03-survey-reminder',0,'운영 문구 확인 전 비활성 초안','{"stages":[3],"packageIds":[],"addonIds":[],"roles":["admin","staff","director"]}'),
('04-schedule',0,'운영 문구 확인 전 비활성 초안','{"stages":[2],"packageIds":[],"addonIds":[],"roles":["admin","staff","director"]}'),
('05-confirmation',0,'운영 문구 확인 전 비활성 초안','{"stages":[4],"packageIds":[],"addonIds":[],"roles":["admin","staff","director"]}'),
('06-preparation',1,'4 · 촬영 준비','{"stages":[4],"packageIds":[],"addonIds":[],"roles":["admin","staff","director"]}'),
('07-hair',0,'운영 문구 확인 전 비활성 초안','{"stages":[4],"packageIds":[],"addonIds":[],"roles":["admin","staff","director"]}'),
('08-location',0,'운영 문구 확인 전 비활성 초안','{"stages":[4],"packageIds":[],"addonIds":[],"roles":["admin","staff","director"]}'),
('09-cancellation',0,'운영 문구 확인 전 비활성 초안','{"stages":[4],"packageIds":[],"addonIds":[],"roles":["admin","staff","director"]}'),
('10-day-before',0,'운영 문구 확인 전 비활성 초안','{"stages":[4],"packageIds":[],"addonIds":[],"roles":["admin","staff","director"]}'),
('12-delivery',0,'운영 문구 확인 전 비활성 초안','{"stages":[6],"packageIds":[],"addonIds":[],"roles":["admin","staff","director"]}'),
('13-review',0,'운영 문구 확인 전 비활성 초안','{"stages":[7],"packageIds":[],"addonIds":[],"roles":["admin","staff","director"]}'),
('14-originals',0,'운영 문구 확인 전 비활성 초안','{"stages":[7],"packageIds":[],"addonIds":[],"roles":["admin","staff","director"]}'),
('15-referral',0,'운영 문구 확인 전 비활성 초안','{"stages":[7],"packageIds":[],"addonIds":[],"roles":["admin","staff","director"]}');

CREATE INDEX staff_demo_shoots_director ON staff_demo_shoots(director_id,status);

CREATE UNIQUE INDEX staff_demo_one_confirmed_template ON staff_demo_notifications(shoot_id,kind) WHERE substr(kind,1,9)='template:' AND state='manually_confirmed';

CREATE INDEX staff_demo_staff_login_token_expiration ON staff_demo_staff_login_tokens(expires_at);

CREATE INDEX staff_demo_staff_login_email_lookup ON staff_demo_staff(email COLLATE NOCASE) WHERE active=1;

CREATE INDEX staff_demo_audit_events_recent ON staff_demo_audit_events(created_at DESC);

CREATE INDEX staff_demo_sessions_staff ON staff_demo_sessions(staff_id) WHERE kind='staff';

CREATE INDEX staff_demo_staff_login_tokens_staff ON staff_demo_staff_login_tokens(staff_id);

CREATE INDEX staff_demo_confirmation_occupancy ON staff_demo_booking_confirmations(confirmed_by_staff_id,occupancy_starts_at,occupancy_ends_at);

CREATE TRIGGER staff_demo_booking_updated AFTER UPDATE OF version ON staff_demo_shoots WHEN NEW.version!=OLD.version BEGIN
 UPDATE staff_demo_bookings SET updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=NEW.id;
END;

CREATE TRIGGER staff_demo_booking_addon_snapshot AFTER INSERT ON staff_demo_shoot_addons BEGIN
 INSERT INTO staff_demo_order_items VALUES(NEW.shoot_id,NEW.addon_id,'additional',NEW.name,NEW.quantity,NEW.unit_price) ON CONFLICT(order_id,item_id,inclusion_type) DO NOTHING;
END;

CREATE INDEX staff_demo_payment_order_state ON staff_demo_payments(order_id,state);

CREATE TRIGGER staff_demo_payment_order_link AFTER INSERT ON staff_demo_payments BEGIN
 UPDATE staff_demo_payments SET order_id=NEW.shoot_id WHERE id=NEW.id AND order_id IS NULL;
 UPDATE staff_demo_orders SET sales_channel=NEW.channel WHERE id=NEW.shoot_id AND NEW.kind='base' AND sales_channel IS NULL;
END;

CREATE TRIGGER staff_demo_payment_order_scope_insert BEFORE INSERT ON staff_demo_payments WHEN NEW.order_id IS NOT NULL AND NEW.order_id IS NOT NEW.shoot_id
 BEGIN SELECT RAISE(ABORT,'CHECK payment order'); END;

CREATE TRIGGER staff_demo_payment_order_scope_update BEFORE UPDATE OF order_id,shoot_id ON staff_demo_payments WHEN NEW.order_id IS NOT NEW.shoot_id
 BEGIN SELECT RAISE(ABORT,'CHECK payment order'); END;

CREATE INDEX staff_demo_deposit_report_payment ON staff_demo_deposit_reports(payment_id);

CREATE INDEX staff_demo_customer_auth_expiry ON staff_demo_customer_auth_states(expires_at);

CREATE TRIGGER staff_demo_keep_internal_photo_private BEFORE UPDATE OF visible,kind ON staff_demo_uploads WHEN
 (NEW.kind='internal_photo' AND NEW.visible!=0) OR (OLD.kind='internal_photo' AND NEW.kind!='internal_photo')
 BEGIN SELECT RAISE(ABORT,'internal photo access'); END;

CREATE INDEX staff_demo_booking_tasks_by_booking ON staff_demo_booking_tasks(booking_id,completed_at);

CREATE INDEX staff_demo_booking_notices_by_booking ON staff_demo_booking_notices(booking_id,created_at);

CREATE TRIGGER staff_demo_save_manual_notice AFTER INSERT ON staff_demo_notifications WHEN NEW.kind LIKE 'template:%' AND NEW.state='manually_confirmed' BEGIN
 INSERT INTO staff_demo_booking_notices(id,booking_id,template_key,body) VALUES(NEW.id,NEW.shoot_id,substr(NEW.kind,10),NEW.body);
END;

CREATE TRIGGER staff_demo_confirmation_notice_insert AFTER INSERT ON staff_demo_booking_confirmations BEGIN
 INSERT INTO staff_demo_booking_notices(id,booking_id,body) SELECT lower(hex(randomblob(16))),NEW.booking_id,'촬영 일정 확정 · '||o.starts_at||' · '||NEW.location FROM staff_demo_booking_time_options o WHERE o.id=NEW.option_id;
END;

CREATE TRIGGER staff_demo_confirmation_notice_update AFTER UPDATE OF option_id,location ON staff_demo_booking_confirmations
 WHEN NEW.option_id!=OLD.option_id OR NEW.location!=OLD.location BEGIN
 INSERT INTO staff_demo_booking_notices(id,booking_id,body) SELECT lower(hex(randomblob(16))),NEW.booking_id,'촬영 일정 변경 · '||o.starts_at||' · '||NEW.location FROM staff_demo_booking_time_options o WHERE o.id=NEW.option_id;
END;

CREATE INDEX staff_demo_staff_notifications_inbox ON staff_demo_staff_notifications(staff_id,status,created_at);

CREATE TRIGGER staff_demo_notify_assigned_staff AFTER INSERT ON staff_demo_booking_staff WHEN NEW.released_at IS NULL BEGIN
 INSERT INTO staff_demo_staff_notifications(id,booking_id,staff_id,kind,body) VALUES(lower(hex(randomblob(16))),NEW.booking_id,NEW.staff_id,'assignment','새 촬영이 배정되었습니다.');
END;

CREATE TRIGGER staff_demo_cancel_staff_notification AFTER UPDATE OF released_at ON staff_demo_booking_staff WHEN NEW.released_at IS NOT NULL BEGIN
 UPDATE staff_demo_staff_notifications SET status='cancelled' WHERE booking_id=NEW.booking_id AND staff_id=NEW.staff_id AND status='pending' AND NOT EXISTS(SELECT 1 FROM staff_demo_booking_staff WHERE booking_id=NEW.booking_id AND staff_id=NEW.staff_id AND released_at IS NULL);
END;

CREATE TRIGGER staff_demo_notify_confirmed_schedule AFTER INSERT ON "staff_demo_booking_events" WHEN NEW.reason='담당 디렉터가 촬영 일시와 장소 확정' BEGIN
 INSERT INTO staff_demo_staff_notifications(id,booking_id,event_id,staff_id,kind,body)
 SELECT lower(hex(randomblob(16))),NEW.booking_id,NEW.id,s.staff_id,'schedule_confirmed','담당 촬영 일정이 확정되었습니다.'
 FROM (SELECT DISTINCT staff_id FROM staff_demo_booking_staff WHERE booking_id=NEW.booking_id AND released_at IS NULL) s;
END;

CREATE TRIGGER staff_demo_preserve_campaign_entry AFTER INSERT ON staff_demo_campaign_claims BEGIN
 INSERT OR IGNORE INTO staff_demo_campaign_entries(id,campaign_id,booking_id,created_at) VALUES(NEW.id,NEW.campaign_id,NEW.shoot_id,NEW.created_at);
END;

CREATE INDEX staff_demo_analytics_funnel ON staff_demo_analytics_events(event_name,sales_channel,created_at);

CREATE TRIGGER staff_demo_analytics_order_completed AFTER INSERT ON staff_demo_booking_time_options
 WHEN NOT EXISTS(SELECT 1 FROM staff_demo_analytics_events WHERE booking_id=NEW.booking_id AND event_name='order_completed') BEGIN
 INSERT INTO staff_demo_analytics_events(id,event_name,booking_id,sales_channel) SELECT lower(hex(randomblob(16))),'order_completed',NEW.booking_id,o.sales_channel FROM staff_demo_bookings b JOIN staff_demo_orders o ON o.id=b.order_id WHERE b.id=NEW.booking_id;
END;

CREATE TRIGGER staff_demo_analytics_survey_saved AFTER UPDATE ON "staff_demo_booking_surveys" BEGIN
 INSERT INTO staff_demo_analytics_events(id,event_name,booking_id)
 SELECT lower(hex(randomblob(16))),'survey_started',NEW.booking_id WHERE NOT EXISTS(SELECT 1 FROM staff_demo_analytics_events WHERE event_name='survey_started' AND booking_id=NEW.booking_id);
 INSERT INTO staff_demo_analytics_events(id,event_name,booking_id)
 SELECT lower(hex(randomblob(16))),'survey_submitted',NEW.booking_id WHERE OLD.submitted_at IS NULL AND NEW.submitted_at IS NOT NULL;
END;

CREATE TRIGGER staff_demo_legacy_addons_insert INSTEAD OF INSERT ON staff_demo_addons BEGIN
 INSERT INTO staff_demo_items(id,name,unit_price_krw,description,max_quantity,active) VALUES(NEW.id,NEW.name,NEW.price,NEW.description,COALESCE(NEW.max_quantity,1),COALESCE(NEW.active,1));
END;

CREATE TRIGGER staff_demo_legacy_addons_update INSTEAD OF UPDATE ON staff_demo_addons BEGIN
 UPDATE staff_demo_items SET id=NEW.id,name=NEW.name,unit_price_krw=NEW.price,description=NEW.description,max_quantity=NEW.max_quantity,active=NEW.active WHERE id=OLD.id;
END;

CREATE TRIGGER staff_demo_legacy_addons_delete INSTEAD OF DELETE ON staff_demo_addons BEGIN
 DELETE FROM staff_demo_items WHERE id=OLD.id;
END;

CREATE TRIGGER staff_demo_legacy_director_skills_insert INSTEAD OF INSERT ON staff_demo_director_skills BEGIN
 INSERT INTO staff_demo_director_item_skills(director_id,item_id) VALUES(NEW.director_id,NEW.addon_id);
END;

CREATE TRIGGER staff_demo_legacy_director_skills_update INSTEAD OF UPDATE ON staff_demo_director_skills BEGIN
 UPDATE staff_demo_director_item_skills SET director_id=NEW.director_id,item_id=NEW.addon_id WHERE director_id=OLD.director_id AND item_id=OLD.addon_id;
END;

CREATE TRIGGER staff_demo_legacy_director_skills_delete INSTEAD OF DELETE ON staff_demo_director_skills BEGIN
 DELETE FROM staff_demo_director_item_skills WHERE director_id=OLD.director_id AND item_id=OLD.addon_id;
END;

CREATE TRIGGER staff_demo_legacy_surveys_insert INSTEAD OF INSERT ON staff_demo_surveys BEGIN
 INSERT INTO staff_demo_booking_surveys(booking_id,answers_json,page_done_json,submitted_at,updated_at) VALUES(NEW.shoot_id,COALESCE(NEW.answers_json,'{}'),COALESCE(NEW.page_done_json,'[]'),NEW.submitted_at,COALESCE(NEW.updated_at,CURRENT_TIMESTAMP));
END;

CREATE TRIGGER staff_demo_legacy_surveys_update INSTEAD OF UPDATE ON staff_demo_surveys BEGIN
 UPDATE staff_demo_booking_surveys SET booking_id=NEW.shoot_id,answers_json=NEW.answers_json,page_done_json=NEW.page_done_json,submitted_at=NEW.submitted_at,updated_at=NEW.updated_at WHERE booking_id=OLD.shoot_id;
END;

CREATE TRIGGER staff_demo_legacy_surveys_delete INSTEAD OF DELETE ON staff_demo_surveys BEGIN
 DELETE FROM staff_demo_booking_surveys WHERE booking_id=OLD.shoot_id;
END;

CREATE TRIGGER staff_demo_legacy_shoot_plans_insert INSTEAD OF INSERT ON staff_demo_shoot_plans BEGIN
 INSERT INTO staff_demo_shoot_briefs(booking_id,concept,outfits,note,shared_at) VALUES(NEW.shoot_id,NEW.concept,NEW.outfits,NEW.note,NEW.shared_at);
END;

CREATE TRIGGER staff_demo_legacy_shoot_plans_update INSTEAD OF UPDATE ON staff_demo_shoot_plans BEGIN
 UPDATE staff_demo_shoot_briefs SET booking_id=NEW.shoot_id,concept=NEW.concept,outfits=NEW.outfits,note=NEW.note,shared_at=NEW.shared_at WHERE booking_id=OLD.shoot_id;
END;

CREATE TRIGGER staff_demo_legacy_shoot_plans_delete INSTEAD OF DELETE ON staff_demo_shoot_plans BEGIN
 DELETE FROM staff_demo_shoot_briefs WHERE booking_id=OLD.shoot_id;
END;

CREATE TRIGGER staff_demo_legacy_notes_insert INSTEAD OF INSERT ON staff_demo_notes BEGIN
 INSERT INTO staff_demo_booking_notes(id,booking_id,text,author_staff_id,created_at) VALUES(NEW.id,NEW.shoot_id,NEW.text,NEW.author_id,COALESCE(NEW.created_at,CURRENT_TIMESTAMP));
END;

CREATE TRIGGER staff_demo_legacy_notes_update INSTEAD OF UPDATE ON staff_demo_notes BEGIN
 UPDATE staff_demo_booking_notes SET id=NEW.id,booking_id=NEW.shoot_id,text=NEW.text,author_staff_id=NEW.author_id,created_at=NEW.created_at WHERE id=OLD.id;
END;

CREATE TRIGGER staff_demo_legacy_notes_delete INSTEAD OF DELETE ON staff_demo_notes BEGIN
 DELETE FROM staff_demo_booking_notes WHERE id=OLD.id;
END;

CREATE TRIGGER staff_demo_legacy_timeline_insert INSTEAD OF INSERT ON staff_demo_timeline BEGIN
 INSERT INTO staff_demo_booking_events(id,booking_id,from_status,to_status,actor_id,actor_name,reason,created_at) VALUES(NEW.id,NEW.shoot_id,NEW.from_status,NEW.to_status,NEW.actor_id,NEW.actor_name,NEW.reason,COALESCE(NEW.created_at,CURRENT_TIMESTAMP));
END;

CREATE TRIGGER staff_demo_legacy_timeline_update INSTEAD OF UPDATE ON staff_demo_timeline BEGIN
 UPDATE staff_demo_booking_events SET id=NEW.id,booking_id=NEW.shoot_id,from_status=NEW.from_status,to_status=NEW.to_status,actor_id=NEW.actor_id,actor_name=NEW.actor_name,reason=NEW.reason,created_at=NEW.created_at WHERE id=OLD.id;
END;

CREATE TRIGGER staff_demo_legacy_timeline_delete INSTEAD OF DELETE ON staff_demo_timeline BEGIN
 DELETE FROM staff_demo_booking_events WHERE id=OLD.id;
END;

CREATE TRIGGER staff_demo_store_internal_photo AFTER INSERT ON staff_demo_uploads WHEN NEW.kind='internal_photo' BEGIN
 INSERT INTO staff_demo_booking_photos VALUES(NEW.id,NEW.shoot_id,NEW.object_key,NEW.name,NEW.content_type,NEW.size,NEW.uploaded_by,NEW.created_at);
END;

CREATE INDEX staff_demo_booking_photos_by_booking ON staff_demo_booking_photos(booking_id,uploaded_at);

CREATE TRIGGER staff_demo_stamp_package_insert AFTER INSERT ON staff_demo_packages BEGIN
 UPDATE staff_demo_packages SET created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=NEW.id;
END;

CREATE TRIGGER staff_demo_stamp_item_insert AFTER INSERT ON staff_demo_items BEGIN
 UPDATE staff_demo_items SET created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=NEW.id;
END;

CREATE TRIGGER staff_demo_stamp_item_update AFTER UPDATE OF name,unit_price_krw,description,max_quantity,active ON staff_demo_items BEGIN
 UPDATE staff_demo_items SET updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=NEW.id;
END;

CREATE TRIGGER staff_demo_stamp_note_insert AFTER INSERT ON staff_demo_booking_notes BEGIN
 UPDATE staff_demo_booking_notes SET updated_at=NEW.created_at WHERE id=NEW.id;
END;

CREATE TRIGGER staff_demo_stamp_note_update AFTER UPDATE OF text ON staff_demo_booking_notes WHEN NEW.text!=OLD.text BEGIN
 UPDATE staff_demo_booking_notes SET updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=NEW.id;
END;

CREATE UNIQUE INDEX staff_demo_payment_provider_transaction ON staff_demo_payments(provider,provider_transaction_id) WHERE provider IS NOT NULL AND provider_transaction_id IS NOT NULL;

CREATE TRIGGER staff_demo_guard_payment_reference BEFORE UPDATE OF provider,provider_transaction_id ON staff_demo_payments WHEN (NEW.provider IS NULL)!=(NEW.provider_transaction_id IS NULL) BEGIN
 SELECT RAISE(ABORT,'CHECK payment provider transaction');
END;

CREATE TRIGGER staff_demo_guard_payment_reference_insert BEFORE INSERT ON staff_demo_payments WHEN (NEW.provider IS NULL)!=(NEW.provider_transaction_id IS NULL) BEGIN
 SELECT RAISE(ABORT,'CHECK payment provider transaction');
END;

CREATE INDEX staff_demo_payments_shoot_kind ON staff_demo_payments(shoot_id, kind);

CREATE INDEX staff_demo_notifications_pending_shoot ON staff_demo_notifications(shoot_id) WHERE state = 'local_pending';

CREATE INDEX staff_demo_booking_events_booking_created ON staff_demo_booking_events(booking_id, created_at DESC);

CREATE INDEX staff_demo_booking_link_notifications_due ON staff_demo_booking_link_notifications(next_attempt_at) WHERE state='pending';

CREATE TRIGGER staff_demo_cancel_booking_link_notification AFTER UPDATE OF access_token_hash,status ON staff_demo_shoots
WHEN NEW.access_token_hash <> OLD.access_token_hash OR NEW.status='cancelled'
BEGIN
 UPDATE staff_demo_booking_link_notifications SET state='cancelled',payload=NULL WHERE shoot_id=NEW.id AND state='pending';
END;

CREATE UNIQUE INDEX staff_demo_staff_username ON staff_demo_staff(username) WHERE username IS NOT NULL;

CREATE UNIQUE INDEX staff_demo_one_open_request ON staff_demo_requests(shoot_id,type) WHERE state IN ('new','processing');

CREATE TRIGGER staff_demo_deposit_report_scope BEFORE INSERT ON staff_demo_deposit_reports WHEN NOT EXISTS(
 SELECT 1 FROM staff_demo_requests r JOIN staff_demo_payments p ON p.shoot_id=r.shoot_id
 WHERE r.id=NEW.request_id AND r.type='deposit' AND p.id=NEW.payment_id)
 BEGIN SELECT RAISE(ABORT,'CHECK deposit payment'); END;

CREATE UNIQUE INDEX staff_demo_booking_current_staff_role ON staff_demo_booking_staff(booking_id,role) WHERE released_at IS NULL AND role='director';

CREATE UNIQUE INDEX staff_demo_booking_current_staff ON staff_demo_booking_staff(booking_id,staff_id,role) WHERE released_at IS NULL;

CREATE TRIGGER staff_demo_stamp_package_update AFTER UPDATE OF name,price_krw,original_price_krw,shoot_duration_minutes,outfits,description,is_active ON staff_demo_packages BEGIN
 UPDATE staff_demo_packages SET updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=NEW.id;
END;

CREATE TRIGGER staff_demo_booking_snapshot_insert AFTER INSERT ON staff_demo_shoots BEGIN
 INSERT INTO staff_demo_orders(id,customer_id,package_id,package_name,package_price_krw,shoot_duration_minutes,total_amount_krw,created_at,updated_at)
 SELECT * FROM staff_demo_legacy_order_snapshots WHERE id=NEW.id;
 INSERT INTO staff_demo_bookings VALUES(NEW.id,NEW.id,NEW.created_at,NEW.created_at);
 INSERT INTO staff_demo_booking_staff(booking_id,staff_id,role,assigned_at) SELECT NEW.id,NEW.director_id,'director',NEW.created_at WHERE NEW.director_id IS NOT NULL;
END;

CREATE TRIGGER staff_demo_booking_staff_director_update AFTER UPDATE OF director_id ON staff_demo_shoots WHEN OLD.director_id IS NOT NEW.director_id BEGIN
 UPDATE staff_demo_booking_staff SET released_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE booking_id=NEW.id AND role='director' AND released_at IS NULL;
 INSERT INTO staff_demo_booking_staff(booking_id,staff_id,role,assigned_at) SELECT NEW.id,NEW.director_id,'director',strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE NEW.director_id IS NOT NULL;
END;

CREATE UNIQUE INDEX staff_demo_one_active_shoot_per_customer ON staff_demo_shoots(customer_id) WHERE status NOT IN
 ('cancelled','shoot_complete','delivered','review_requested','review_pending','review_confirmed','originals_pending','originals_delivered','follow_up');

CREATE TRIGGER staff_demo_item_default_packages AFTER INSERT ON staff_demo_items BEGIN
 INSERT INTO staff_demo_package_items SELECT id,NEW.id,'optional',MAX(CASE WHEN id='allday' AND NEW.id='shopping' THEN 2 ELSE 1 END,NEW.max_quantity) FROM staff_demo_packages;
END;

CREATE TRIGGER staff_demo_package_default_items AFTER INSERT ON staff_demo_packages BEGIN
 INSERT INTO staff_demo_package_items SELECT NEW.id,id,'optional',MAX(CASE WHEN NEW.id='allday' AND id='shopping' THEN 2 ELSE 1 END,max_quantity) FROM staff_demo_items WHERE active=1;
END;

CREATE UNIQUE INDEX staff_demo_staff_single_ceo ON staff_demo_staff(is_ceo) WHERE is_ceo=1;

CREATE TRIGGER staff_demo_enforce_internal_photo BEFORE INSERT ON staff_demo_uploads WHEN NEW.kind='internal_photo' AND
 (NEW.visible!=0 OR NOT EXISTS(SELECT 1 FROM staff_demo_staff WHERE id=NEW.uploaded_by AND active=1 AND role IN ('admin','staff','director')))
 BEGIN SELECT RAISE(ABORT,'internal photo access'); END;

CREATE TRIGGER staff_demo_booking_survey_revision AFTER UPDATE OF answers_json,page_done_json,submitted_at ON staff_demo_booking_surveys
WHEN OLD.answers_json IS NOT NEW.answers_json OR OLD.page_done_json IS NOT NEW.page_done_json OR OLD.submitted_at IS NOT NEW.submitted_at
BEGIN
  UPDATE staff_demo_booking_surveys SET revision=OLD.revision+1 WHERE booking_id=NEW.booking_id;
END;

CREATE INDEX staff_demo_staff_kakao_due ON staff_demo_staff_notifications(delivery_due_at,id)
  WHERE status='pending' AND delivery_due_at IS NOT NULL;

CREATE TRIGGER staff_demo_queue_staff_kakao AFTER INSERT ON staff_demo_staff_notifications
WHEN NEW.status='pending' AND NEW.kind IN ('assignment','schedule_confirmed') BEGIN
  UPDATE staff_demo_staff_notifications SET status='cancelled'
    WHERE NEW.kind='schedule_confirmed' AND id!=NEW.id AND booking_id=NEW.booking_id
      AND staff_id=NEW.staff_id AND kind=NEW.kind AND status='pending' AND delivery_due_at IS NOT NULL;
  UPDATE staff_demo_staff_notifications SET delivery_due_at=0,
    delivery_payload=CASE NEW.kind WHEN 'assignment' THEN
      json_object('template',NEW.kind,'staffId',NEW.staff_id,'bookingId',NEW.booking_id)
    ELSE (SELECT json_object('template',NEW.kind,'staffId',NEW.staff_id,'bookingId',NEW.booking_id,
                             'startsAt',t.starts_at,'location',c.location)
          FROM staff_demo_booking_confirmations c JOIN staff_demo_booking_time_options t ON t.id=c.option_id
          WHERE c.booking_id=NEW.booking_id) END
    WHERE id=NEW.id;
END;

CREATE TRIGGER staff_demo_finish_staff_kakao AFTER UPDATE OF status ON staff_demo_staff_notifications
WHEN NEW.status!='pending' AND NEW.delivery_due_at IS NOT NULL BEGIN
  UPDATE staff_demo_staff_notifications SET delivery_due_at=NULL,delivery_payload=NULL WHERE id=NEW.id;
END;

-- seed.sql
-- LOCAL DEMONSTRATION DATA ONLY. No real people, external messages or payments.
INSERT INTO staff_demo_staff(id,name,email,role) VALUES
 ('demo-admin','데모 대표','demo-admin@manspick.co.kr','admin'),
 ('demo-staff','데모 운영 담당','demo-staff@manspick.co.kr','staff'),
 ('demo-director','정디렉터','demo-director@manspick.co.kr','director');
UPDATE staff_demo_staff SET hired_on='2024-01-01' WHERE id='demo-director';
INSERT INTO staff_demo_packages(id,name,price_krw,original_price_krw,shoot_duration_minutes,outfits,description) VALUES
 ('one','원',95000,135000,90,1,'한 벌의 스타일과 자연스러운 첫인상 · iPhone 야외 촬영'),
 ('hybrid','하이브리드',160000,210000,120,2,'두 가지 스타일로 넓히는 나의 이미지'),
 ('allday','올데이',500000,890000,300,4,'스타일링부터 촬영까지 하루를 온전히');
INSERT INTO staff_demo_director_package_skills(director_id,package_id) SELECT 'demo-director',id FROM staff_demo_packages;
INSERT INTO staff_demo_addons(id,name,price,description,max_quantity) VALUES
 ('hair','헤어',70000,'촬영 전 제휴샵 · 디렉터 미동행',1),
 ('rental','의상 대여',25000,'1벌 기준',4),
 ('outfit','1코디 제작',50000,'1코디 기준',4),
 ('shopping','동행 쇼핑',100000,'촬영 두 시간 전 디렉터와 쇼핑',1);
INSERT INTO staff_demo_director_skills(director_id,addon_id) SELECT 'demo-director',id FROM staff_demo_addons;
INSERT INTO staff_demo_campaigns(id,name,amount) VALUES('review-demo','로컬 후기 확인 혜택 · 실제 지급 없음',5000);
INSERT INTO staff_demo_settings(key,value_json) VALUES('local_notice','"로컬 시연입니다. 실제 발송·송금·배포 없음"'),('timezone','"Asia/Seoul"');
INSERT INTO staff_demo_neighborhoods(id,name,meeting_point) VALUES('demo-neighborhood','데모 촬영 동네','실제 장소가 아닌 시연 안내입니다.');
INSERT INTO staff_demo_customers(id,name,phone) VALUES
 ('demo-customer-1','김test','01000001001'),
 ('demo-customer-2','박test','01000001002'),
 ('demo-customer-3','이test','01000001003'),
 ('demo-customer-4','최test','01000001004');
INSERT INTO staff_demo_shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount,director_id,starts_at,ends_at,survey_due_at,outfit_due_at) VALUES
 ('demo-payment','demo-customer-1','b2f5dd3cfc19384b83bd56dd2852daa8ae625169ae7f5fae61f7fc94b661d362','payment_pending','one','{"id":"one","name":"원","price":95000,"originalPrice":135000,"duration":90,"outfits":1,"description":"한 벌의 스타일과 자연스러운 첫인상"}',95000,'demo-director',strftime('%Y-%m-%dT04:00:00.000Z','now','+3 days'),strftime('%Y-%m-%dT05:30:00.000Z','now','+3 days'),strftime('%Y-%m-%dT11:00:00.000Z','now'),strftime('%Y-%m-%dT11:00:00.000Z','now','+1 day')),
 ('demo-preparation','demo-customer-2','2dd3de591dc4261d584ab0f0ee9422dfa837821ed0350322a2cbf68a4e3956d3','preparing','hybrid','{"id":"hybrid","name":"하이브리드","price":160000,"originalPrice":210000,"duration":120,"outfits":2,"description":"두 가지 스타일의 이미지"}',185000,'demo-director',strftime('%Y-%m-%dT04:00:00.000Z','now','+5 days'),strftime('%Y-%m-%dT06:00:00.000Z','now','+5 days'),strftime('%Y-%m-%dT11:00:00.000Z','now','+2 days'),strftime('%Y-%m-%dT11:00:00.000Z','now','+3 days')),
 ('demo-selection','demo-customer-3','91ef7c57197628c54ecf860649cc567de0f7f69ae12e1e1b7f62c0e670f51d68','shoot_complete','hybrid','{"id":"hybrid","name":"하이브리드","price":160000,"originalPrice":210000,"duration":120,"outfits":2,"description":"두 가지 스타일의 이미지"}',160000,'demo-director',strftime('%Y-%m-%dT04:00:00.000Z','now','+7 days'),strftime('%Y-%m-%dT06:00:00.000Z','now','+7 days'),strftime('%Y-%m-%dT11:00:00.000Z','now','+4 days'),strftime('%Y-%m-%dT11:00:00.000Z','now','+5 days')),
 ('demo-result','demo-customer-4','9605d11dd380ff0ec346b4dd0c158de8ab85c9b317c17254ec15361cf92791a9','delivered','one','{"id":"one","name":"원","price":95000,"originalPrice":135000,"duration":90,"outfits":1,"description":"한 벌의 스타일과 자연스러운 첫인상"}',95000,'demo-director',strftime('%Y-%m-%dT04:00:00.000Z','now','+9 days'),strftime('%Y-%m-%dT05:30:00.000Z','now','+9 days'),strftime('%Y-%m-%dT11:00:00.000Z','now','+6 days'),strftime('%Y-%m-%dT11:00:00.000Z','now','+7 days'));
INSERT INTO staff_demo_shoot_addons(shoot_id,addon_id,name,quantity,unit_price) VALUES('demo-preparation','rental','의상 대여',1,25000);
INSERT INTO staff_demo_slots(id,director_id,date,time,shoot_id) SELECT 'slot-'||id,'demo-director',substr(starts_at,1,10),'13:00',id FROM staff_demo_shoots;
INSERT INTO staff_demo_payments(id,shoot_id,kind,channel,amount,state,held_until,confirmed_at,confirmed_by) VALUES
 ('demo-payment-base','demo-payment','base','bank',95000,'pending',strftime('%Y-%m-%dT%H:%M:%fZ','now','+20 hours'),NULL,NULL),
 ('demo-preparation-base','demo-preparation','base','bank',185000,'confirmed',NULL,strftime('%Y-%m-%dT%H:%M:%fZ','now'),'demo-staff'),
 ('demo-selection-base','demo-selection','base','bank',160000,'confirmed',NULL,strftime('%Y-%m-%dT%H:%M:%fZ','now'),'demo-staff'),
 ('demo-result-base','demo-result','base','bank',95000,'confirmed',NULL,strftime('%Y-%m-%dT%H:%M:%fZ','now'),'demo-staff');
INSERT INTO staff_demo_surveys(shoot_id,answers_json,page_done_json,submitted_at) VALUES
 ('demo-payment','{}','[]',NULL),
 ('demo-preparation','{"age":29,"occupation":"데모 직업","style":"캐주얼","purposes":["비즈니스"],"marketingConsent":false}','[1,2,3,4]',strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 ('demo-selection','{}','[1,2,3,4]',strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 ('demo-result','{}','[1,2,3,4]',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO staff_demo_shoot_plans(shoot_id,concept,outfits,note,shared_at) VALUES('demo-preparation','편안하지만 선명한 첫인상','네이비 재킷 + 밝은 이너 / 자연스러운 캐주얼','고객 준비 의상 사진 한 장을 올려주세요. 실제 장소·일정이 아닌 데모 안내입니다.',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<8)
INSERT INTO staff_demo_uploads(id,shoot_id,kind,object_key,name,content_type,size,visible,uploaded_by) SELECT 'demo-selection-upload-'||i,'demo-selection','internal_photo','demo/selection/'||i,'촬영 사진 '||i,'image/svg+xml',1000,0,'demo-director' FROM n;
INSERT INTO staff_demo_notes(id,shoot_id,text,author_id) VALUES('demo-note','demo-preparation','이 메모는 직원에게만 보입니다. 실제 고객 기록이 아닌 시연 데이터입니다.','demo-staff');
INSERT INTO staff_demo_timeline(id,shoot_id,to_status,actor_id,actor_name,reason) SELECT 'demo-timeline-'||id,id,status,'demo-staff','데모 운영 담당','로컬 시연 상태 생성 · 실제 업무 진행 이력 아님' FROM staff_demo_shoots;
INSERT INTO staff_demo_notifications(id,shoot_id,kind,body,send_at) VALUES('demo-outbox','demo-payment','booking','로컬 대기 알림입니다. 실제 고객·이메일·알림톡으로 발송되지 않습니다.',strftime('%Y-%m-%dT%H:%M:%fZ','now'));

-- seed-customer-pages.sql
-- 고객 진입 화면의 가상 예약 두 건을 추가합니다. 기존 입력과 재발급된 링크는 보존합니다.
INSERT INTO staff_demo_customers(id,name,phone) VALUES
 ('demo-page-survey-customer','정test','01000011001'),
 ('demo-page-prep-customer','강test','01000011002')
ON CONFLICT(id) DO NOTHING;

WITH samples(id,token_hash,status,package_id) AS (VALUES
 ('demo-page-survey','6d3f8e534761396b479ce5853b695752d6e042422c8c1c19e4f18ee7032b0cf0','survey_pending','one'),
 ('demo-page-prep','121077c14a03e40ccd5871e4442d1e0bc71eb01bc9080ee694fb5ae11f12f332','preparing','hybrid'))
INSERT INTO staff_demo_shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount,director_id,starts_at,ends_at)
SELECT s.id,s.id||'-customer',s.token_hash,s.status,p.id,
 json_object('id',p.id,'name',p.name,'price',p.price_krw,'originalPrice',p.original_price_krw,
             'duration',p.shoot_duration_minutes,'outfits',p.outfits,'description',p.description),
 p.price_krw,CASE WHEN s.status='preparing' THEN 'demo-director' END,
 CASE WHEN s.status='preparing' THEN strftime('%Y-%m-%dT02:00:00.000Z','now','+14 days') END,
 CASE WHEN s.status='preparing' THEN strftime('%Y-%m-%dT%H:%M:%fZ',date('now','+14 days'),'2 hours',p.shoot_duration_minutes||' minutes') END
FROM samples s JOIN staff_demo_packages p ON p.id=s.package_id WHERE 1
ON CONFLICT(id) DO NOTHING;

INSERT INTO staff_demo_payments(id,shoot_id,kind,channel,amount,state,confirmed_at,provider,provider_transaction_id)
SELECT id||'-payment',id,'base','pg',total_amount,'confirmed',created_at,'test_checkout',id||'-checkout'
FROM staff_demo_shoots WHERE id IN ('demo-page-survey','demo-page-prep')
ON CONFLICT(id) DO NOTHING;

INSERT INTO staff_demo_booking_surveys(booking_id,answers_json,page_done_json,submitted_at) VALUES
 ('demo-page-survey','{}','[]',NULL),
 ('demo-page-prep','{"firstImpression":5,"age":29,"style":"캐주얼","motivation":"프로필 촬영","purposes":["비즈니스"],"referral":"검색","safetyRead":true}','[1,2,3,4]',strftime('%Y-%m-%dT%H:%M:%fZ','now'))
ON CONFLICT(booking_id) DO NOTHING;

INSERT INTO staff_demo_booking_time_options(id,booking_id,starts_at)
SELECT id||'-option',id,COALESCE(starts_at,strftime('%Y-%m-%dT04:00:00.000Z',created_at,'+7 days'))
FROM staff_demo_shoots WHERE id IN ('demo-page-survey','demo-page-prep')
ON CONFLICT(id) DO NOTHING;

INSERT INTO staff_demo_booking_confirmations(booking_id,option_id,confirmed_by_staff_id,location,confirmed_at,occupancy_starts_at,occupancy_ends_at)
SELECT id,id||'-option',director_id,'데모 스튜디오 입구',created_at,starts_at,ends_at
FROM staff_demo_shoots WHERE id='demo-page-prep'
ON CONFLICT(booking_id) DO NOTHING;

-- fixtures/board-customers.sql
-- 고객 보드 수동 테스트용 예약 10건. 기본 로컬 시드 적용 후 이 파일만 별도로 실행합니다.
-- 일정은 처음 실행한 날의 한국 날짜 기준이며 다시 실행해도 기존 일정과 입력값을 보존합니다.
INSERT INTO staff_demo_staff(id,name,email,role,hired_on)
VALUES ('demo-board-director-2','김디렉터','board-director-2@example.invalid','director','2024-04-01')
ON CONFLICT(id) DO NOTHING;

INSERT INTO staff_demo_director_package_skills(director_id,package_id)
SELECT 'demo-board-director-2',id FROM staff_demo_packages WHERE id IN ('one','hybrid','allday')
ON CONFLICT(director_id,package_id) DO NOTHING;

-- 전화번호의 가입자 국번 0000은 시연 전용입니다.
WITH customers_to_add(no,name) AS (VALUES
 ('01','한test'), ('02','윤test'), ('03','장test'), ('04','임test'), ('05','오test'),
 ('06','신test'), ('07','서test'), ('08','권test'), ('09','송test'), ('10','조test'))
INSERT INTO staff_demo_customers(id,name,phone,created_at)
SELECT 'demo-board-customer-'||no,name,'010000061'||no,strftime('%Y-%m-%dT%H:%M:%fZ','now','-28 days')
FROM customers_to_add WHERE 1
ON CONFLICT(id) DO NOTHING;

WITH samples(no,status,package_id,director_id,days,hour) AS (VALUES
 ('01','survey_pending',   'one',   'demo-director',         NULL,NULL),
 ('02','survey_submitted', 'hybrid',NULL,                    NULL,NULL),
 ('03','preparing',        'allday','demo-board-director-2',   4,  2),
 ('04','preparing',        'one',   'demo-director',           2,  6),
 ('05','shoot_day',        'hybrid','demo-director',           0,  2),
 ('06','shooting',         'one',   'demo-board-director-2',   0,  6),
 ('07','shoot_complete',   'allday','demo-board-director-2',  -2,  2),
 ('08','delivered',        'one',   'demo-director',          -5,  4),
 ('09','review_pending',   'hybrid','demo-board-director-2',  -8,  6),
 ('10','review_confirmed', 'hybrid','demo-director',         -11,  4)),
scheduled AS (
 SELECT s.*,c.id AS customer_id,
   strftime('%Y-%m-%dT%H:%M:%fZ',date(c.created_at,'+9 hours','+28 days'),s.days||' days',s.hour||' hours') AS start,
   strftime('%Y-%m-%dT01:00:00.000Z',date(c.created_at,'+9 hours','+28 days'),(COALESCE(s.days,4)-14)||' days') AS booked
 FROM samples s JOIN staff_demo_customers c ON c.id='demo-board-customer-'||s.no AND c.phone='010000061'||s.no)
INSERT INTO staff_demo_shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount,director_id,starts_at,ends_at,created_at)
SELECT 'demo-board-'||s.no,s.customer_id,lower(hex(randomblob(32))),s.status,p.id,
 json_object('id',p.id,'name',p.name,'price',p.price_krw,'originalPrice',p.original_price_krw,
             'duration',p.shoot_duration_minutes,'outfits',p.outfits,'description',p.description),
 p.price_krw,s.director_id,s.start,strftime('%Y-%m-%dT%H:%M:%fZ',s.start,p.shoot_duration_minutes||' minutes'),s.booked
FROM scheduled s JOIN staff_demo_packages p ON p.id=s.package_id WHERE 1
ON CONFLICT(id) DO NOTHING;

INSERT INTO staff_demo_payments(id,shoot_id,kind,channel,amount,state,confirmed_at,provider,provider_transaction_id)
SELECT id||'-payment',id,'base','pg',total_amount,'confirmed',created_at,'test_checkout',id||'-checkout'
FROM staff_demo_shoots WHERE id GLOB 'demo-board-[0-9][0-9]' AND customer_id='demo-board-customer-'||substr(id,-2)
  AND substr(id,-2) BETWEEN '01' AND '10'
ON CONFLICT(id) DO NOTHING;

INSERT INTO staff_demo_booking_time_options(id,booking_id,starts_at)
SELECT s.id||'-option',s.id,COALESCE(s.starts_at,strftime('%Y-%m-%dT04:00:00.000Z',s.created_at,'+17 days'))
FROM staff_demo_shoots s JOIN staff_demo_payments p ON p.id=s.id||'-payment' AND p.shoot_id=s.id
WHERE s.id GLOB 'demo-board-[0-9][0-9]' AND substr(s.id,-2) BETWEEN '01' AND '10'
ON CONFLICT(id) DO NOTHING;

WITH locations(no,place) AS (VALUES
 ('03','시연 스튜디오 A 입구'), ('04','시연 공원 정문'), ('05','시연 스튜디오 B 입구'), ('06','시연 산책로 입구'),
 ('07','시연 스튜디오 A 입구'), ('08','시연 광장'), ('09','시연 공원 정문'), ('10','시연 스튜디오 B 입구'))
INSERT INTO staff_demo_booking_confirmations(booking_id,option_id,confirmed_by_staff_id,location,confirmed_at,occupancy_starts_at,occupancy_ends_at)
SELECT s.id,t.id,s.director_id,l.place,strftime('%Y-%m-%dT03:00:00.000Z',s.created_at,'+1 day'),s.starts_at,s.ends_at
FROM locations l JOIN staff_demo_shoots s ON s.id='demo-board-'||l.no
JOIN staff_demo_booking_time_options t ON t.id=s.id||'-option' AND t.booking_id=s.id
WHERE s.starts_at IS NOT NULL ON CONFLICT(booking_id) DO NOTHING;

WITH profiles(no,age,occupation,style,purpose,motivation,referral,concerns,done) AS (VALUES
 ('01',25,'대학원생','캐주얼',NULL,NULL,NULL,NULL,0),
 ('02',32,'개발자','댄디','데이팅','소개팅 프로필을 바꾸고 싶어요','네이버 검색','웃을 때 표정이 어색해요.',1),
 ('03',28,'도예가','기타','SNS','작업 소개 페이지를 준비해요','지인 소개','앞치마와 작업복을 가져갈게요.',1),
 ('04',30,'요리사','캐주얼',NULL,NULL,NULL,NULL,0),
 ('05',36,'강사','댄디','비즈니스','강연 소개 사진을 바꾸고 싶어요','네이버 검색','안경 반사가 걱정돼요.',1),
 ('06',27,'영상 편집자','캐주얼','카카오','자연스러운 야외 사진을 남기고 싶어요','인스타그램','걷는 장면도 찍고 싶어요.',1),
 ('07',33,'건축사','댄디','추억','생일 기념으로 기록해요','지인 소개','포즈를 조금씩 알려주세요.',1),
 ('08',26,'일러스트레이터','캐주얼','SNS','취미 계정 소개에 사용할 거예요','인스타그램','밝은 색 상의를 준비했어요.',1),
 ('09',38,'기획자','댄디','비즈니스','회사 소개 페이지를 개편해요','크몽 · 숨고 · 프립','재킷을 입고 한 컷 부탁드려요.',1),
 ('10',29,'디자이너','기타','비즈니스','이직을 준비하고 있어요','지인 소개','측면보다 정면이 편해요.',1))
INSERT INTO staff_demo_booking_surveys(booking_id,answers_json,page_done_json,submitted_at,updated_at)
SELECT s.id,CASE WHEN p.done THEN
 json_object('firstImpression',4,'age',p.age,'occupation',p.occupation,'style',p.style,'purposes',json_array(p.purpose),
             'motivation',p.motivation,'referral',p.referral,'concerns',p.concerns,'safetyRead',json('true'))
 ELSE json_object('age',p.age,'occupation',p.occupation,'style',p.style) END,
 CASE WHEN p.done THEN '[1,2,3,4]' ELSE '[]' END,
 CASE WHEN p.done THEN strftime('%Y-%m-%dT05:00:00.000Z',s.created_at,'+2 days') END,
 strftime('%Y-%m-%dT05:00:00.000Z',s.created_at,'+2 days')
FROM profiles p JOIN staff_demo_shoots s ON s.id='demo-board-'||p.no AND s.customer_id='demo-board-customer-'||p.no
WHERE 1 ON CONFLICT(booking_id) DO NOTHING;

-- 수동 발송 체크만 재현합니다. 실제 전송 큐나 외부 서비스에는 등록하지 않습니다.
WITH notices(no,template,state,body) AS (VALUES
 ('01','02-survey','local_pending','시연용 설문 작성 안내'),
 ('01','04-schedule','local_pending','시연용 일정 선택 안내'),
 ('02','02-survey','manually_confirmed','시연용 설문 안내 확인'),
 ('03','06-preparation','local_pending','시연용 준비물 안내'),
 ('04','03-survey-reminder','local_pending','시연용 설문 리마인드'),
 ('05','08-location','manually_confirmed','시연용 장소 안내 확인'),
 ('08','12-delivery','manually_confirmed','시연용 결과 전달 안내 확인'),
 ('09','13-review','manually_confirmed','시연용 후기 요청 안내 확인'))
INSERT INTO staff_demo_notifications(id,shoot_id,kind,state,body,send_at)
SELECT s.id||'-notice-'||n.template,s.id,
 CASE WHEN n.state='manually_confirmed' THEN 'template:'||n.template ELSE 'booking' END,n.state,n.body,
 CASE WHEN n.template IN ('12-delivery','13-review') THEN strftime('%Y-%m-%dT04:00:00.000Z',s.starts_at,'+2 days')
 ELSE strftime('%Y-%m-%dT04:00:00.000Z',s.created_at,'+1 day') END
FROM notices n JOIN staff_demo_shoots s ON s.id='demo-board-'||n.no AND s.customer_id='demo-board-customer-'||n.no
WHERE 1 ON CONFLICT(id) DO NOTHING;

WITH reviews(no,state,message) AS (VALUES
 ('09','new','시연 후기입니다. 촬영 분위기가 편안했어요.'),
 ('10','complete','시연 후기입니다. 의상별 안내와 촬영 결과에 만족해요.'))
INSERT INTO staff_demo_requests(id,shoot_id,type,state,message,handled_by,created_at)
SELECT s.id||'-review',s.id,'review',r.state,r.message,CASE WHEN r.state='complete' THEN 'demo-staff' END,
 strftime('%Y-%m-%dT05:00:00.000Z',s.starts_at,'+3 days')
FROM reviews r JOIN staff_demo_shoots s ON s.id='demo-board-'||r.no AND s.customer_id='demo-board-customer-'||r.no
WHERE 1 ON CONFLICT(id) DO NOTHING;

UPDATE staff_demo_booking_surveys SET answers_json=(SELECT answers_json FROM staff_demo_booking_surveys WHERE booking_id='demo-board-02'),page_done_json='[1,2,3,4]',submitted_at=CURRENT_TIMESTAMP WHERE booking_id='demo-board-01';

UPDATE staff_demo_shoots SET status='survey_submitted',version=version+1 WHERE id='demo-board-01';

UPDATE staff_demo_booking_time_options SET starts_at=strftime('%Y-%m-%dT02:00:00.000Z',date('now','+9 hours','+10 days')) WHERE id='demo-board-01-option';

UPDATE staff_demo_staff SET username='ceo',password_hash='pbkdf2-sha512$100000$35fe728947c3ec844e16093fbdcb0102$6707bc71e5cf1d8d19a14dea12a93722e949eb4fa2e652293924aefb4ef6865e',email='ceo@example.invalid',is_ceo=1 WHERE id='demo-admin';

UPDATE staff_demo_staff SET username='director',password_hash='pbkdf2-sha512$100000$8bd3a2b20cf4d929ce6cf53ec4cb67d4$aa1c3f9517783aae650748f1c78afc0ac2b64dafd4c0fd216c8ad777b1cac3ab',email='director@example.invalid',is_ceo=0 WHERE id='demo-director';

UPDATE staff_demo_staff SET username='staff',password_hash='pbkdf2-sha512$100000$95ed697fdf2cdb9c573b1a42ed3fdb74$6269707d63ca3b956df82ccf9c4942bd5c94ce16509e181048626330fd15dd03',email='staff@example.invalid',is_ceo=0 WHERE id='demo-staff';

CREATE TABLE staff_demo_file_chunks (object_key TEXT NOT NULL, part INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(object_key,part));

INSERT INTO staff_demo_file_chunks(object_key,part,bytes) SELECT object_key,0,X'3c73766720786d6c6e733d22687474703a2f2f7777772e77332e6f72672f323030302f737667222076696577426f783d223020302036303020383030223e3c726563742077696474683d2236303022206865696768743d22383030222066696c6c3d2223323833633532222f3e3c7265637420783d2234302220793d223430222077696474683d2235323022206865696768743d22373230222072783d2236222066696c6c3d222361656336646622206f7061636974793d222e32222f3e3c636972636c652063783d22333030222063793d223237352220723d223930222066696c6c3d2223616563366466222f3e3c7061746820643d224d3133352036393063302d3139302036352d323830203136352d323830733136352039302031363520323830222066696c6c3d2223616563366466222f3e3c7465787420783d223330302220793d223734352220666f6e742d66616d696c793d2273616e732d73657269662220666f6e742d73697a653d223230222066696c6c3d22236666662220746578742d616e63686f723d226d6964646c65223e544553542044454d4f3c2f746578743e3c2f7376673e3c212d2d20202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202020202d2d3e' FROM staff_demo_uploads WHERE object_key LIKE 'demo/selection/%';

CREATE TABLE staff_demo_workspace (id INTEGER PRIMARY KEY CHECK(id=1));

INSERT INTO staff_demo_workspace(id) VALUES(1);
