-- 운영 고객 화면의 설문(1001)과 촬영 준비(1002)를 위한 가상 예약입니다.
-- D1에서는 이 파일 전체를 한 번에 가져옵니다. 기존 예약에 입력한 설문과 재발급된 링크는 보존합니다.
WITH samples(id, name, phone, package_id) AS (VALUES
  ('demo-page-survey', '정test', '01000011001', 'one'),
  ('demo-page-prep', '강test', '01000011002', 'hybrid')
)
INSERT INTO mutation_guards(id, ok)
SELECT 'seed-production-customer-pages', NOT EXISTS (
  SELECT 1 FROM samples f
  WHERE NOT EXISTS (SELECT 1 FROM packages WHERE id=f.package_id)
     OR EXISTS (SELECT 1 FROM staff WHERE id IN (f.id, f.id||'-customer'))
     OR EXISTS (SELECT 1 FROM customers WHERE phone=f.phone AND id!=f.id||'-customer')
     OR EXISTS (SELECT 1 FROM shoots WHERE customer_id=f.id||'-customer' AND id!=f.id)
     OR EXISTS (SELECT 1 FROM orders WHERE customer_id=f.id||'-customer' AND id!=f.id)
     OR EXISTS (SELECT 1 FROM customer_social_accounts WHERE customer_id=f.id||'-customer')
     OR (
       (EXISTS (SELECT 1 FROM customers WHERE id=f.id||'-customer')
        OR EXISTS (SELECT 1 FROM orders WHERE id=f.id)
        OR EXISTS (SELECT 1 FROM shoots WHERE id=f.id)
        OR EXISTS (SELECT 1 FROM bookings WHERE id=f.id))
       AND NOT EXISTS (
         SELECT 1 FROM shoots s
         JOIN customers c ON c.id=s.customer_id
         JOIN bookings b ON b.id=s.id AND b.order_id=s.id
         JOIN orders o ON o.id=b.order_id AND o.customer_id=c.id
         WHERE s.id=f.id AND c.id=f.id||'-customer' AND c.name=f.name AND c.phone=f.phone
           AND json_extract(s.package_snapshot, '$.customerPageFixture')=f.id
       )
     )
);

INSERT INTO customers(id, name, phone) VALUES
  ('demo-page-survey-customer', '정test', '01000011001'),
  ('demo-page-prep-customer', '강test', '01000011002')
ON CONFLICT(id) DO NOTHING;

-- 전용 체험 로그인으로만 진입합니다. 직원 배정이나 예약 시간 없이 0원 주문 스냅샷만 생성합니다.
WITH samples(id, status, package_id) AS (VALUES
  ('demo-page-survey', 'survey_pending', 'one'),
  ('demo-page-prep', 'preparing', 'hybrid')
)
INSERT INTO shoots(id, customer_id, access_token_hash, status, package_id, package_snapshot, total_amount)
SELECT f.id, f.id||'-customer', lower(hex(randomblob(32))), f.status, p.id,
       json_object('customerPageFixture', f.id, 'id', p.id, 'name', p.name, 'price', 0,
                   'originalPrice', 0, 'duration', p.shoot_duration_minutes,
                   'outfits', p.outfits, 'description', p.description), 0
FROM samples f JOIN packages p ON p.id=f.package_id
WHERE NOT EXISTS (SELECT 1 FROM shoots WHERE id=f.id);

INSERT INTO booking_surveys(booking_id, answers_json, page_done_json, submitted_at) VALUES
  ('demo-page-survey', '{}', '[]', NULL),
  ('demo-page-prep', '{"firstImpression":5,"age":29,"style":"캐주얼","motivation":"프로필 촬영","purposes":["비즈니스"],"referral":"검색","safetyRead":true}', '[1,2,3,4]', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
ON CONFLICT(booking_id) DO NOTHING;

DELETE FROM mutation_guards WHERE id='seed-production-customer-pages';
