-- 직원 체험 고객 세 명의 재주문 기록을 만듭니다. 재실행해도 기존 예약과 메모는 보존합니다.
INSERT INTO staff_demo_customers(id,name,phone) VALUES
  ('demo-repeat-customer-2','2번째 주문유저','01000009202'),
  ('demo-repeat-customer-3','3번째 주문유저','01000009203'),
  ('demo-repeat-customer-4','4번째 주문유저','01000009204'),
  ('demo-repeat-contact-3-2','3번째 주문유저','01000009302')
ON CONFLICT(id) DO UPDATE SET name=excluded.name
WHERE staff_demo_customers.name=replace(excluded.name,'번째 주문유저','번주문유저');

INSERT INTO staff_demo_customer_social_accounts(id,customer_id,provider,provider_subject,created_at)
SELECT id||'-account',id,'google','fixture-'||id,created_at FROM staff_demo_customers
WHERE id IN ('demo-repeat-customer-2','demo-repeat-customer-3','demo-repeat-customer-4')
ON CONFLICT(id) DO NOTHING;

-- 고객 생성일 기준 상대 날짜를 고정하여 각 주문의 접수일과 촬영일 순서를 유지합니다.
WITH samples(total,sequence,status,package_id,ordered_days,shoot_days) AS (VALUES
  (2,1,'review_confirmed','one',   -65,-52),
  (2,2,'preparing',       'hybrid', -4,  8),
  (3,1,'review_confirmed','one',   -72,-59),
  (3,2,'preparing',       'hybrid',-12,  6),
  (3,3,'survey_pending',  'allday', -1,NULL),
  (4,1,'review_confirmed','one',  -100,-82),
  (4,2,'delivered',       'hybrid',-48,-34),
  (4,3,'shoot_complete',  'allday',-18, -3),
  (4,4,'preparing',       'one',    -2, 11)
), bookings_to_add AS (
  SELECT 'demo-repeat-'||s.total||'-'||s.sequence AS id,
         CASE WHEN s.total=3 AND s.sequence=2 THEN 'demo-repeat-contact-3-2' ELSE c.id END AS customer,
         s.status,s.package_id,
         strftime('%Y-%m-%dT02:00:00.000Z',c.created_at,'+9 hours',s.ordered_days||' days') AS ordered_at,
         strftime('%Y-%m-%dT04:00:00.000Z',c.created_at,'+9 hours',s.shoot_days||' days') AS starts_at
  FROM samples s JOIN staff_demo_customers c
    ON c.id='demo-repeat-customer-'||s.total AND c.phone IN ('0100000920'||s.total,'0100000620'||s.total)
)
INSERT INTO staff_demo_shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,
                              total_amount,director_id,starts_at,ends_at,created_at)
SELECT s.id,s.customer,lower(hex(randomblob(32))),s.status,p.id,
       json_object('repeatOrderFixture',s.id,'id',p.id,'name',p.name,'price',p.price_krw,
                   'originalPrice',p.original_price_krw,'duration',p.shoot_duration_minutes,
                   'outfits',p.outfits,'description',p.description),
       p.price_krw,'demo-director',s.starts_at,
       strftime('%Y-%m-%dT%H:%M:%fZ',s.starts_at,p.shoot_duration_minutes||' minutes'),s.ordered_at
FROM bookings_to_add s JOIN staff_demo_packages p ON p.id=s.package_id
WHERE 1 ON CONFLICT(id) DO NOTHING;

-- 한 계정이 다른 연락처로도 예약할 수 있습니다. 두 번째 촬영은 별도 연락처, 같은 주문자입니다.
UPDATE staff_demo_orders SET customer_id='demo-repeat-customer-3'
WHERE id='demo-repeat-3-2' AND customer_id='demo-repeat-contact-3-2'
  AND EXISTS(SELECT 1 FROM staff_demo_shoots WHERE id='demo-repeat-3-2'
             AND json_extract(package_snapshot,'$.repeatOrderFixture')=id);

-- 촬영 INSERT 트리거가 같은 고객에 주문·예약·담당자를 연결합니다. 결제는 모의 결제로 구분합니다.
INSERT INTO staff_demo_payments(id,shoot_id,kind,channel,amount,state,confirmed_at,provider,provider_transaction_id)
SELECT id||'-payment',id,'base','pg',total_amount,'confirmed',created_at,'test_checkout',id||'-checkout'
FROM staff_demo_shoots WHERE id GLOB 'demo-repeat-[2-4]-[1-4]' AND json_extract(package_snapshot,'$.repeatOrderFixture')=id
ON CONFLICT(id) DO NOTHING;

INSERT INTO staff_demo_booking_events(id,booking_id,to_status,actor_id,actor_name,reason,created_at)
SELECT id||'-booked',id,'booking_confirmed','demo-staff','운영 직원','예약 접수',created_at
FROM staff_demo_shoots WHERE id GLOB 'demo-repeat-[2-4]-[1-4]' AND json_extract(package_snapshot,'$.repeatOrderFixture')=id
ON CONFLICT(id) DO NOTHING;

WITH memos(sequence,body,minutes) AS (VALUES
  (1,'세 번째 주문입니다. 이전 촬영과 다른 배경을 희망합니다.',5),
  (2,'촬영 일정이 확정되면 준비할 의상을 안내하기로 했습니다.',20)
)
INSERT INTO staff_demo_booking_notes(id,booking_id,text,author_staff_id,created_at)
SELECT s.id||'-note-'||m.sequence,s.id,m.body,'demo-staff',
       strftime('%Y-%m-%dT%H:%M:%fZ',s.created_at,m.minutes||' minutes')
FROM memos m CROSS JOIN staff_demo_shoots s
WHERE s.id='demo-repeat-3-3' AND json_extract(s.package_snapshot,'$.repeatOrderFixture')=s.id
ON CONFLICT(id) DO NOTHING;

INSERT INTO staff_demo_booking_events(id,booking_id,actor_id,actor_name,reason,created_at)
SELECT id||'-created',booking_id,author_staff_id,'운영 직원','내부 메모 추가',created_at
FROM staff_demo_booking_notes WHERE id IN ('demo-repeat-3-3-note-1','demo-repeat-3-3-note-2')
ON CONFLICT(id) DO NOTHING;
