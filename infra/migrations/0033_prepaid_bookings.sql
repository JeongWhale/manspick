-- 수동 입금 대기 중인 기존 예약을 선결제 흐름으로 옮기고 접수 이력을 보존합니다.
INSERT INTO booking_events(id,booking_id,from_status,to_status,actor_id,actor_name,reason,created_at)
SELECT 'prepaid-booking-'||s.id,s.id,s.status,'survey_pending','system','시스템','선결제 예약으로 설문 시작',strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM shoots s WHERE s.status='payment_pending' AND s.cancelled_at IS NULL
  AND EXISTS(SELECT 1 FROM payments p WHERE p.shoot_id=s.id AND p.kind='base' AND
    (p.state='confirmed' OR (p.state='pending' AND p.provider IS NULL AND p.provider_transaction_id IS NULL)))
  AND NOT EXISTS(SELECT 1 FROM booking_events e WHERE e.id='prepaid-booking-'||s.id);

UPDATE payments SET state='confirmed',held_until=NULL,provider='prepaid_registration',provider_transaction_id=id,
  confirmed_at=(SELECT created_at FROM booking_events WHERE id='prepaid-booking-'||payments.shoot_id)
WHERE kind='base' AND state='pending' AND provider IS NULL AND provider_transaction_id IS NULL
  AND EXISTS(SELECT 1 FROM booking_events WHERE id='prepaid-booking-'||payments.shoot_id);

UPDATE shoots SET status='survey_pending',version=version+1 WHERE status='payment_pending'
  AND EXISTS(SELECT 1 FROM booking_events WHERE id='prepaid-booking-'||shoots.id);

UPDATE notifications SET state='cancelled' WHERE kind='booking' AND state='local_pending'
  AND body='신규 접수 · 입금 확인 대기' AND EXISTS(SELECT 1 FROM booking_events WHERE id='prepaid-booking-'||notifications.shoot_id);

-- 직원 체험 공간에도 같은 예약 흐름을 적용합니다.
INSERT INTO staff_demo_booking_events(id,booking_id,from_status,to_status,actor_id,actor_name,reason,created_at)
SELECT 'prepaid-booking-'||s.id,s.id,s.status,'survey_pending','system','시스템','선결제 예약으로 설문 시작',strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM staff_demo_shoots s WHERE s.status='payment_pending' AND s.cancelled_at IS NULL
  AND EXISTS(SELECT 1 FROM staff_demo_payments p WHERE p.shoot_id=s.id AND p.kind='base' AND
    (p.state='confirmed' OR (p.state='pending' AND p.provider IS NULL AND p.provider_transaction_id IS NULL)))
  AND NOT EXISTS(SELECT 1 FROM staff_demo_booking_events e WHERE e.id='prepaid-booking-'||s.id);

UPDATE staff_demo_payments SET state='confirmed',held_until=NULL,provider='prepaid_registration',provider_transaction_id=id,
  confirmed_at=(SELECT created_at FROM staff_demo_booking_events WHERE id='prepaid-booking-'||staff_demo_payments.shoot_id)
WHERE kind='base' AND state='pending' AND provider IS NULL AND provider_transaction_id IS NULL
  AND EXISTS(SELECT 1 FROM staff_demo_booking_events WHERE id='prepaid-booking-'||staff_demo_payments.shoot_id);

UPDATE staff_demo_shoots SET status='survey_pending',version=version+1 WHERE status='payment_pending'
  AND EXISTS(SELECT 1 FROM staff_demo_booking_events WHERE id='prepaid-booking-'||staff_demo_shoots.id);

UPDATE staff_demo_notifications SET state='cancelled' WHERE kind='booking' AND state='local_pending'
  AND body='신규 접수 · 입금 확인 대기' AND EXISTS(SELECT 1 FROM staff_demo_booking_events WHERE id='prepaid-booking-'||staff_demo_notifications.shoot_id);
