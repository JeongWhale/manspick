-- 로컬 디렉터와 CS 담당자별로 확정된 가상 촬영을 추가합니다.
INSERT INTO customers(id,name,phone) VALUES
 ('demo-schedule-customer-1','문test','01000006201'),
 ('demo-schedule-customer-2','백test','01000006202')
ON CONFLICT(id) DO NOTHING;

WITH samples(no,director,days,time) AS (VALUES
 ('1','demo-director',1,'02:00'), ('2','demo-board-director-2',2,'06:00')),
scheduled AS (
 SELECT 'demo-schedule-'||no AS id,c.id AS customer_id,director,
   date('now','+9 hours',days||' days')||'T'||time||':00.000Z' AS starts_at
 FROM samples JOIN customers c ON c.id='demo-schedule-customer-'||no AND c.phone='0100000620'||no)
INSERT INTO shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount,director_id,starts_at,ends_at)
SELECT s.id,s.customer_id,lower(hex(randomblob(32))),'preparing',p.id,
 json_object('id',p.id,'name',p.name,'price',p.price_krw,'originalPrice',p.original_price_krw,
             'duration',p.shoot_duration_minutes,'outfits',p.outfits,'description',p.description,
             'localScheduleFixture',s.id),
 p.price_krw,s.director,s.starts_at,strftime('%Y-%m-%dT%H:%M:%fZ',s.starts_at,p.shoot_duration_minutes||' minutes')
FROM scheduled s JOIN packages p ON p.id='one' WHERE 1
ON CONFLICT(id) DO NOTHING;

INSERT INTO booking_staff(booking_id,staff_id,role,assigned_at)
SELECT id,CASE id WHEN 'demo-schedule-1' THEN 'demo-admin' ELSE 'demo-staff' END,'cs',created_at
FROM shoots WHERE id IN ('demo-schedule-1','demo-schedule-2') AND json_extract(package_snapshot,'$.localScheduleFixture')=id
 AND NOT EXISTS (SELECT 1 FROM booking_staff a WHERE a.booking_id=shoots.id AND a.role='cs');

INSERT INTO payments(id,shoot_id,kind,channel,amount,state,confirmed_at,provider,provider_transaction_id)
SELECT id||'-payment',id,'base','pg',total_amount,'confirmed',created_at,'test_checkout',id||'-checkout'
FROM shoots WHERE id IN ('demo-schedule-1','demo-schedule-2') AND json_extract(package_snapshot,'$.localScheduleFixture')=id
ON CONFLICT(id) DO NOTHING;

INSERT INTO booking_surveys(booking_id,answers_json,page_done_json,submitted_at,updated_at)
SELECT id,'{"age":30,"style":"캐주얼","purposes":["비즈니스"],"motivation":"프로필 촬영","referral":"지인 소개","safetyRead":true}',
 '[1,2,3,4]',created_at,created_at
FROM shoots WHERE id IN ('demo-schedule-1','demo-schedule-2') AND json_extract(package_snapshot,'$.localScheduleFixture')=id
ON CONFLICT(booking_id) DO NOTHING;

INSERT INTO booking_time_options(id,booking_id,starts_at)
SELECT id||'-option',id,starts_at FROM shoots
WHERE id IN ('demo-schedule-1','demo-schedule-2') AND json_extract(package_snapshot,'$.localScheduleFixture')=id AND starts_at IS NOT NULL
ON CONFLICT(id) DO NOTHING;

INSERT INTO booking_confirmations(booking_id,option_id,confirmed_by_staff_id,location,confirmed_at,occupancy_starts_at,occupancy_ends_at)
SELECT s.id,t.id,s.director_id,'시연 스튜디오 입구',s.created_at,s.starts_at,s.ends_at
FROM shoots s JOIN booking_time_options t ON t.id=s.id||'-option' AND t.booking_id=s.id
WHERE s.id IN ('demo-schedule-1','demo-schedule-2') AND json_extract(s.package_snapshot,'$.localScheduleFixture')=s.id
 AND s.director_id IS NOT NULL AND s.starts_at IS NOT NULL AND s.ends_at IS NOT NULL
ON CONFLICT(booking_id) DO NOTHING;
