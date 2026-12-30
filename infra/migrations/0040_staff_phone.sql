-- 직원 알림톡을 배포 설정이 아니라 직원 계정의 휴대전화 번호로 받도록 번호 칸을 추가합니다.
-- 번호가 없는 직원은 이전 기간 동안 SOLAPI_STAFF_RECIPIENTS secret의 번호로 받습니다.
ALTER TABLE staff ADD COLUMN phone TEXT CHECK(phone IS NULL OR (length(phone) BETWEEN 10 AND 11 AND phone GLOB '01[0-9]*' AND phone NOT GLOB '*[^0-9]*'));
ALTER TABLE staff_demo_staff ADD COLUMN phone TEXT CHECK(phone IS NULL OR (length(phone) BETWEEN 10 AND 11 AND phone GLOB '01[0-9]*' AND phone NOT GLOB '*[^0-9]*'));
