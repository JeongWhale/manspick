-- 두 서비스의 고객 응대 문구와 직원이 요청한 알림톡 이력을 운영·체험 DB에 추가합니다.
ALTER TABLE message_templates ADD COLUMN solapi_template_id TEXT;
ALTER TABLE staff_demo_message_templates ADD COLUMN solapi_template_id TEXT;

CREATE TABLE shoot_kakao_messages (
  id TEXT PRIMARY KEY NOT NULL,
  shoot_id TEXT NOT NULL REFERENCES shoots(id),
  template_key TEXT NOT NULL REFERENCES message_templates(key),
  body TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES staff(id),
  preview_token TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  accepted_at TEXT,
  UNIQUE (shoot_id, template_key)
);
CREATE TABLE staff_demo_shoot_kakao_messages (
  id TEXT PRIMARY KEY NOT NULL,
  shoot_id TEXT NOT NULL REFERENCES staff_demo_shoots(id),
  template_key TEXT NOT NULL REFERENCES staff_demo_message_templates(key),
  body TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES staff_demo_staff(id),
  preview_token TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  accepted_at TEXT,
  UNIQUE (shoot_id, template_key)
);

-- 원문: 프로필사진 1e9af8f3d6b081799bb6ea7d3d2f3d8b, 패션 컨설팅 1e9af8f3d6b0812498c8c49c10d4a611,
-- 응대멘트 모음 1eaaf8f3d6b080979965c0cd760c69a2. 직원 업무 지시와 고객별 입력값을 공용 본문에서 분리합니다.
CREATE TABLE migration_0033_copy (
  key TEXT PRIMARY KEY, title TEXT NOT NULL, stages TEXT NOT NULL, condition_text TEXT NOT NULL, body TEXT NOT NULL
);
INSERT INTO migration_0033_copy VALUES
('manual-intake-source','공통 · 첫 문의 유입 경로 확인','[1]','유입 플랫폼을 알 수 없을 때 첫 인사 전에 확인',
'안녕하세요! 맨즈픽을 찾아주셔서 감사합니다. 어느 플랫폼이나 소개를 통해 문의주셨을까요? 이미 주문하셨다면 이용하신 플랫폼과 패키지명도 함께 알려주세요.'),
('manual-partner-intro','제휴 · 모두의 지인 첫 인사','[1]','모두의 지인 소개 고객에게 먼저 채널 상담으로 안내. 당일 제휴가 확인',
'안녕하세요! 모두의 지인 × 맨즈픽을 찾아주셔서 감사합니다. 카카오톡 프로필, SNS, 소개팅에 활용하실 수 있는 아이폰 촬영을 진행합니다.

• ONE 68,000원(제휴가) — 의상 1벌, 7개 스팟, 보정본 5장 이상
• HYBRID 128,000원(제휴가) — 의상 2벌, 12개 스팟, 보정본 7장 이상

두 패키지 모두 의상 가이드와 12종 코디북을 제공하고 도보로 이동합니다. HYBRID는 하루에 두 가지 착장을 서로 다른 장소에서 담을 수 있어요.
자세한 안내 https://kmong.com/gig/563733
원하시는 패키지를 알려주시면 다음 단계를 안내드릴게요.'),
('manual-photo-welcome','프로필 촬영 · 첫 인사와 사전 설문','[1,2]','프로필사진 첫 응대. 안내 이미지와 FAQ 사진은 채널에서 함께 전달',
'{고객명}님, 안녕하세요! 촬영을 담당할 {디렉터}입니다. 편하게 작가님이라고 불러주세요 😊 제 작업은 인스타그램 {인스타그램}에서도 보실 수 있어요.

촬영할 때 입고 싶은 의류와 신발 사진을 보내주세요. 어울리는 조합을 제안드리고, 촬영 전날까지 최종 착장을 보내주시면 한 번 더 봐드릴게요.

사전 설문은 약 10분 걸립니다. 평소 본인 사진을 최소 한 장 첨부해 주세요. 스타일과 분위기에 맞춰 성수·압구정·한남·연희·연남·안국 등에서 촬영 장소를 추천드립니다. 설문에서 추가하신 옵션에는 20% 할인 이벤트가 적용되지 않습니다.
https://tally.so/r/mVDyqJ

오전 11시부터 오후 8시까지는 촬영 중이라 답장이 늦어질 수 있어요. 문의를 남겨주시면 오후 9시 이후 순서대로 답변드리겠습니다. 채널 추가 시 웰컴 메시지에서 코디북과 남성 그루밍 가이드도 확인하실 수 있어요.'),
('manual-fashion-standard','패션 컨설팅 · STANDARD 첫 인사','[1,2]','패션 STANDARD 주문 확인 후 선택. 온라인 2코디와 촬영',
'{고객명}님, 안녕하세요! 패션 컨설팅을 담당할 {디렉터}입니다. 편하게 작가님이라고 불러주세요. 제 스타일은 인스타그램 {인스타그램}에서 확인하실 수 있어요.

STANDARD에는 온라인 스타일링 2코디와 핫플레이스 촬영(보정본 3장 이상)이 포함됩니다. 촬영 주간에 헤어를 깔끔하게 정리해주세요. 원하시면 샵을 추천드릴게요.

체형과 생활 방식, 쇼핑 예산, 원하시는 스타일을 설문에 남기고 완료 후 메시지를 보내주세요.
https://tally.so/r/w5Vp1P
전신 사진과 셀카, 평소 신는 신발 사진과 정보를 보내주세요. 기존 옷을 활용하고 싶으시면 해당 의류 사진도 함께 부탁드립니다.'),
('manual-fashion-deluxe','패션 컨설팅 · DELUXE 첫 인사','[1,2]','패션 DELUXE 주문 확인 후 선택. 동행쇼핑과 촬영',
'{고객명}님, 안녕하세요! 패션 컨설팅을 담당할 {디렉터}입니다. 편하게 작가님이라고 불러주세요. 제 스타일은 인스타그램 {인스타그램}에서 확인하실 수 있어요.

DELUXE에는 오프라인 동행쇼핑, 핫플레이스 촬영(보정본 5장 이상), 결과지와 12종 이상 코디북이 포함됩니다. 촬영 주간에 추천 제휴샵에서 헤어를 정리해 주세요.

체형과 생활 방식, 구매 예산, 원하시는 스타일을 설문에 남기고 완료 후 메시지를 보내주세요.
https://tally.so/r/w5Vp1P
전신 사진과 셀카, 평소 신는 신발 사진과 정보를 보내주세요. 함께 활용하고 싶은 옷 사진도 보내주시면 스타일링에 반영할게요.'),
('manual-fashion-premium','패션 컨설팅 · PREMIUM 첫 인사','[1,2]','패션 PREMIUM 주문 확인 후 선택. 동행쇼핑·제휴샵·3개월 케어',
'{고객명}님, 안녕하세요! 패션 컨설팅을 담당할 {디렉터}입니다. 편하게 작가님이라고 불러주세요. 제 스타일은 인스타그램 {인스타그램}에서 확인하실 수 있어요.

PREMIUM에는 오프라인 동행쇼핑, 핫플레이스 촬영(보정본 10장 이상), 제휴샵 헤어·메이크업 컨설팅과 3개월 지속 케어가 포함됩니다. 촬영 주간 제휴샵 이용도 함께 조율할게요.

체형과 생활 방식, 구매 예산, 원하시는 스타일을 설문에 남기고 완료 후 메시지를 보내주세요.
https://tally.so/r/w5Vp1P
전신 사진과 셀카, 평소 신는 신발 사진과 정보를 보내주세요. 함께 활용하고 싶은 옷 사진도 부탁드립니다.'),
('manual-survey-reply','공통 · 설문 작성 후 회신 요청','[1,2]','첫 안내와 설문 링크를 보낸 뒤',
'보내드린 사전 설문을 작성하신 뒤 이 채팅에 완료했다고 한 번만 알려주세요. 답변을 확인하고 다음 준비를 도와드릴게요!'),
('manual-addon-transfer','공통 · 설문 추가 옵션 입금 안내','[1,2]','추가 구매 의사가 있는 고객의 옵션·청구 금액과 계좌 확인 후',
'{고객명}님, 설문에서 추가로 신청하신 서비스는 계좌이체로 결제하실 수 있어요. 상담에서 확인하신 추가 금액을 {입금은행} {입금계좌} (예금주 {예금주})로 보내신 뒤 입금자명을 알려주세요. 확인 후 안내드리겠습니다.'),
('manual-booking-link','공통 · 네이버플레이스 시간 예약','[1]','설문 확인 후 네이버로 시간을 예약할 고객에게 담당자 링크 전송',
'{고객명}님, 설문을 확인했습니다. 아래 담당자 네이버플레이스에서 가능한 시간을 예약하신 뒤 채팅으로 알려주세요.
{예약링크}
구체적인 미팅 장소는 전날 안내드릴게요.'),
('manual-photo-reminder','프로필 촬영 · 전날 장소와 준비 안내','[2]','촬영 하루 전, 확정 시각·미팅 장소·최종 착장 확인',
'{고객명}님, 내일 {촬영시간}에 {장소}에서 뵙겠습니다! 최종 의상과 신발 사진을 아직 보내지 않으셨다면 오늘 중으로 부탁드려요.
오늘 밤에는 야식이나 음주를 피하시고 내일 아침에 가볍게 얼굴을 풀어보세요. 자연스러운 표정을 준비하는 데 도움이 됩니다.
얼굴 스트레칭 영상 https://www.youtube.com/watch?v=NMhWVP1pLMQ
내일 함께 좋은 사진 만들어봐요 😊'),
('manual-shopping-reminder','패션 컨설팅 · 동행쇼핑 전날 안내','[1,2]','오프라인 동행쇼핑 전날. 화면의 일정·장소가 실제 쇼핑 약속과 같을 때 사용',
'{고객명}님, 내일 {촬영시간}에 {장소}에서 동행쇼핑으로 뵙겠습니다. 평소 자주 신는 신발을 신고 와주세요! 원하시는 스타일이나 추가로 공유할 내용이 있다면 채팅에 편하게 남겨주세요. 내일 뵙겠습니다 😊'),
('manual-fashion-photo-reminder','패션 컨설팅 · 촬영 전날 안내','[2]','패션 패키지의 촬영 전날. 동행쇼핑과 촬영이 다른 날이면 각각 확인',
'{고객명}님, 내일 촬영은 {촬영시간}, {장소}에서 진행합니다. 오늘 밤에는 과식이나 음주를 피하시고, 아침에 간단히 스트레칭하고 오시면 좋아요. 내일 함께 멋진 사진 만들어봐요!'),
('manual-delivery','공통 · 보정본 다운로드 안내','[4,5]','WORKS DRIVE에 업로드하고 해당 고객의 공유 링크·비밀번호·30일 유효기간 확인 후',
'{고객명}님, 촬영하신 보정본이 준비됐습니다! 📸
다운로드 링크 {다운로드링크}
비밀번호 {다운로드비밀번호}

전체 파일은 PC에서 한 번에 내려받으실 수 있습니다. 링크는 30일간 유효합니다. 추가 보정이 필요하시면 사진을 받으신 뒤 24시간 이내에 원하시는 부분을 알려주세요.'),
('manual-kmong-review','크몽 · 보정본 전달 후 후기 이벤트','[5,6]','크몽 주문 작업물 발송 완료 후 해당 고객에게 채널로 안내. 이벤트 운영 여부 확인',
'{고객명}님, 크몽 후기 이벤트를 안내드려요 🎁
보정본을 받으신 뒤 3일 이내에 크몽에 300자 이상 후기를 남겨주시면 A·B급 원본 제공 또는 추가 보정본 2장 중 하나를 선택하실 수 있습니다. 작성 후 원하시는 혜택을 알려주세요.
매월 베스트 리뷰어 2분께는 다음 계절 무료 촬영권·10만 원 상당 코디북 혜택이 있습니다.');

INSERT OR IGNORE INTO message_templates(key,title,body,auto)
SELECT key,title,body,0 FROM migration_0033_copy;
INSERT OR IGNORE INTO staff_demo_message_templates(key,title,body,auto)
SELECT key,title,body,0 FROM migration_0033_copy;

CREATE VIEW migration_0033_rules AS
SELECT key,condition_text,json_object('stages',json(stages),'packageIds',json('[]'),
  'addonIds',json('[]'),'roles',json('["admin","staff","director"]')) AS rules
FROM migration_0033_copy;
INSERT OR IGNORE INTO template_settings(template_key,active,condition_text,rules_json)
SELECT key,1,condition_text,rules FROM migration_0033_rules;
INSERT OR IGNORE INTO staff_demo_template_settings(template_key,active,condition_text,rules_json)
SELECT key,1,condition_text,rules FROM migration_0033_rules;
DROP VIEW migration_0033_rules;
DROP TABLE migration_0033_copy;
