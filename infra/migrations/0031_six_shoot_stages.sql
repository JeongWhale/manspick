-- 운영·직원 체험 안내 규칙을 고객보드의 여섯 단계로 옮깁니다.
-- 예약과 상태 변경 이력은 세부 상태를 저장하므로 그대로 사용할 수 있습니다.
CREATE TABLE migration_0031_template_stages (
  old_stage INTEGER NOT NULL,
  board_stage INTEGER NOT NULL,
  PRIMARY KEY (old_stage,board_stage)
);
INSERT INTO migration_0031_template_stages VALUES
  (1,1),(2,1),(3,1),(4,2),(5,3),(5,4),(6,5),(7,5),(7,6);

-- 후기 요청은 전달 후, 원본·소개 안내는 후기 확인 후의 기본 규칙을 사용합니다.
CREATE VIEW migration_0031_template_rules AS
SELECT workspace,template_key,json_set(rules_json,'$.stages',json((
  SELECT json_group_array(board_stage) FROM (
    SELECT DISTINCT m.board_stage
    FROM json_each(r.rules_json,'$.stages') j
    JOIN migration_0031_template_stages m ON m.old_stage=j.value
    WHERE NOT (m.old_stage=7 AND (
      (r.template_key='13-review' AND m.board_stage=6)
      OR (r.template_key IN ('14-originals','15-referral') AND m.board_stage=5)
    ))
    ORDER BY m.board_stage
  )
))) AS rules_json
FROM (
  SELECT 'live' AS workspace,template_key,rules_json FROM template_settings
  UNION ALL
  SELECT 'demo',template_key,rules_json FROM staff_demo_template_settings
) r WHERE json_valid(rules_json) AND json_type(rules_json,'$.stages')='array';

UPDATE template_settings AS target
SET rules_json=converted.rules_json
FROM migration_0031_template_rules AS converted
WHERE converted.workspace='live' AND target.template_key=converted.template_key;
UPDATE staff_demo_template_settings AS target
SET rules_json=converted.rules_json
FROM migration_0031_template_rules AS converted
WHERE converted.workspace='demo' AND target.template_key=converted.template_key;

UPDATE template_settings SET condition_text='2 · 촬영 준비중'
WHERE template_key='06-preparation' AND condition_text='4 · 촬영 준비';
UPDATE staff_demo_template_settings SET condition_text='2 · 촬영 준비중'
WHERE template_key='06-preparation' AND condition_text='4 · 촬영 준비';
DROP VIEW migration_0031_template_rules;
DROP TABLE migration_0031_template_stages;

CREATE TRIGGER template_stages_insert BEFORE INSERT ON template_settings
WHEN EXISTS (SELECT 1 FROM json_each(NEW.rules_json,'$.stages')
  WHERE type!='integer' OR value NOT BETWEEN 1 AND 6)
BEGIN SELECT RAISE(ABORT,'invalid template stage'); END;
CREATE TRIGGER template_stages_update BEFORE UPDATE OF rules_json ON template_settings
WHEN EXISTS (SELECT 1 FROM json_each(NEW.rules_json,'$.stages')
  WHERE type!='integer' OR value NOT BETWEEN 1 AND 6)
BEGIN SELECT RAISE(ABORT,'invalid template stage'); END;
CREATE TRIGGER staff_demo_template_stages_insert BEFORE INSERT ON staff_demo_template_settings
WHEN EXISTS (SELECT 1 FROM json_each(NEW.rules_json,'$.stages')
  WHERE type!='integer' OR value NOT BETWEEN 1 AND 6)
BEGIN SELECT RAISE(ABORT,'invalid template stage'); END;
CREATE TRIGGER staff_demo_template_stages_update BEFORE UPDATE OF rules_json ON staff_demo_template_settings
WHEN EXISTS (SELECT 1 FROM json_each(NEW.rules_json,'$.stages')
  WHERE type!='integer' OR value NOT BETWEEN 1 AND 6)
BEGIN SELECT RAISE(ABORT,'invalid template stage'); END;
