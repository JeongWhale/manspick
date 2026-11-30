-- 직원 체험 보드의 기존 기본 이름과 일정 확정 전 가상 예약 두 건을 갱신합니다.
UPDATE staff_demo_staff SET name='정디렉터'
 WHERE id='demo-director' AND role='director' AND name IN ('디렉터1','데모 디렉터');
UPDATE staff_demo_staff SET name='김디렉터'
 WHERE id='demo-board-director-2' AND role='director' AND name='디렉터2';

-- 시연 후 수정된 배정은 보존합니다. 배정 해제 시 기존 트리거가 배정 이력과 알림도 갱신합니다.
UPDATE staff_demo_shoots SET director_id=NULL, version=version+1
 WHERE ((id='demo-page-survey' AND customer_id='demo-page-survey-customer'
         AND status='survey_pending' AND director_id='demo-director')
     OR (id='demo-board-02' AND customer_id='demo-board-customer-02'
         AND status='survey_submitted' AND director_id='demo-board-director-2'))
   AND version=1 AND starts_at IS NULL AND ends_at IS NULL
   AND NOT EXISTS (SELECT 1 FROM staff_demo_booking_confirmations WHERE booking_id=staff_demo_shoots.id)
   AND NOT EXISTS (SELECT 1 FROM staff_demo_slots WHERE shoot_id=staff_demo_shoots.id);
