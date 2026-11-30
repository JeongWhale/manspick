-- 고객 보드 수동 테스트용 예약 10건. 기본 로컬 시드 적용 후 이 파일만 별도로 실행합니다.
-- 일정은 처음 실행한 날의 한국 날짜 기준이며 다시 실행해도 기존 일정과 입력값을 보존합니다.
INSERT INTO staff(id,name,email,role,hired_on)
VALUES ('demo-board-director-2','김디렉터','board-director-2@example.invalid','director','2024-04-01')
ON CONFLICT(id) DO NOTHING;

INSERT INTO director_package_skills(director_id,package_id)
SELECT 'demo-board-director-2',id FROM packages WHERE id IN ('one','hybrid','allday')
ON CONFLICT(director_id,package_id) DO NOTHING;

-- 전화번호의 가입자 국번 0000은 시연 전용입니다.
WITH customers_to_add(no,name) AS (VALUES
 ('01','한test'), ('02','윤test'), ('03','장test'), ('04','임test'), ('05','오test'),
 ('06','신test'), ('07','서test'), ('08','권test'), ('09','송test'), ('10','조test'))
INSERT INTO customers(id,name,phone,created_at)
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
 FROM samples s JOIN customers c ON c.id='demo-board-customer-'||s.no AND c.phone='010000061'||s.no)
INSERT INTO shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount,director_id,starts_at,ends_at,created_at)
SELECT 'demo-board-'||s.no,s.customer_id,lower(hex(randomblob(32))),s.status,p.id,
 json_object('id',p.id,'name',p.name,'price',p.price_krw,'originalPrice',p.original_price_krw,
             'duration',p.shoot_duration_minutes,'outfits',p.outfits,'description',p.description),
 p.price_krw,s.director_id,s.start,strftime('%Y-%m-%dT%H:%M:%fZ',s.start,p.shoot_duration_minutes||' minutes'),s.booked
FROM scheduled s JOIN packages p ON p.id=s.package_id WHERE 1
ON CONFLICT(id) DO NOTHING;

INSERT INTO payments(id,shoot_id,kind,channel,amount,state,confirmed_at,provider,provider_transaction_id)
SELECT id||'-payment',id,'base','pg',total_amount,'confirmed',created_at,'test_checkout',id||'-checkout'
FROM shoots WHERE id GLOB 'demo-board-[0-9][0-9]' AND customer_id='demo-board-customer-'||substr(id,-2)
  AND substr(id,-2) BETWEEN '01' AND '10'
ON CONFLICT(id) DO NOTHING;

INSERT INTO booking_time_options(id,booking_id,starts_at)
SELECT s.id||'-option',s.id,COALESCE(s.starts_at,strftime('%Y-%m-%dT04:00:00.000Z',s.created_at,'+17 days'))
FROM shoots s JOIN payments p ON p.id=s.id||'-payment' AND p.shoot_id=s.id
WHERE s.id GLOB 'demo-board-[0-9][0-9]' AND substr(s.id,-2) BETWEEN '01' AND '10'
ON CONFLICT(id) DO NOTHING;

WITH locations(no,place) AS (VALUES
 ('03','시연 스튜디오 A 입구'), ('04','시연 공원 정문'), ('05','시연 스튜디오 B 입구'), ('06','시연 산책로 입구'),
 ('07','시연 스튜디오 A 입구'), ('08','시연 광장'), ('09','시연 공원 정문'), ('10','시연 스튜디오 B 입구'))
INSERT INTO booking_confirmations(booking_id,option_id,confirmed_by_staff_id,location,confirmed_at,occupancy_starts_at,occupancy_ends_at)
SELECT s.id,t.id,s.director_id,l.place,strftime('%Y-%m-%dT03:00:00.000Z',s.created_at,'+1 day'),s.starts_at,s.ends_at
FROM locations l JOIN shoots s ON s.id='demo-board-'||l.no
JOIN booking_time_options t ON t.id=s.id||'-option' AND t.booking_id=s.id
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
INSERT INTO booking_surveys(booking_id,answers_json,page_done_json,submitted_at,updated_at)
SELECT s.id,CASE WHEN p.done THEN
 json_object('firstImpression',4,'age',p.age,'occupation',p.occupation,'style',p.style,'purposes',json_array(p.purpose),
             'motivation',p.motivation,'referral',p.referral,'concerns',p.concerns,'safetyRead',json('true'))
 ELSE json_object('age',p.age,'occupation',p.occupation,'style',p.style) END,
 CASE WHEN p.done THEN '[1,2,3,4]' ELSE '[]' END,
 CASE WHEN p.done THEN strftime('%Y-%m-%dT05:00:00.000Z',s.created_at,'+2 days') END,
 strftime('%Y-%m-%dT05:00:00.000Z',s.created_at,'+2 days')
FROM profiles p JOIN shoots s ON s.id='demo-board-'||p.no AND s.customer_id='demo-board-customer-'||p.no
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
INSERT INTO notifications(id,shoot_id,kind,state,body,send_at)
SELECT s.id||'-notice-'||n.template,s.id,
 CASE WHEN n.state='manually_confirmed' THEN 'template:'||n.template ELSE 'booking' END,n.state,n.body,
 CASE WHEN n.template IN ('12-delivery','13-review') THEN strftime('%Y-%m-%dT04:00:00.000Z',s.starts_at,'+2 days')
 ELSE strftime('%Y-%m-%dT04:00:00.000Z',s.created_at,'+1 day') END
FROM notices n JOIN shoots s ON s.id='demo-board-'||n.no AND s.customer_id='demo-board-customer-'||n.no
WHERE 1 ON CONFLICT(id) DO NOTHING;

WITH reviews(no,state,message) AS (VALUES
 ('09','new','시연 후기입니다. 촬영 분위기가 편안했어요.'),
 ('10','complete','시연 후기입니다. 의상별 안내와 촬영 결과에 만족해요.'))
INSERT INTO requests(id,shoot_id,type,state,message,handled_by,created_at)
SELECT s.id||'-review',s.id,'review',r.state,r.message,CASE WHEN r.state='complete' THEN 'demo-staff' END,
 strftime('%Y-%m-%dT05:00:00.000Z',s.starts_at,'+3 days')
FROM reviews r JOIN shoots s ON s.id='demo-board-'||r.no AND s.customer_id='demo-board-customer-'||r.no
WHERE 1 ON CONFLICT(id) DO NOTHING;
