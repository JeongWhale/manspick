-- 랜딩 페이지 방문과 클릭 대상을 식별합니다. 기존 탭 단위 이벤트의 두 열은 NULL입니다.
ALTER TABLE analytics_events ADD COLUMN page_view_id TEXT;
ALTER TABLE analytics_events ADD COLUMN click_target TEXT;
ALTER TABLE staff_demo_analytics_events ADD COLUMN page_view_id TEXT;
ALTER TABLE staff_demo_analytics_events ADD COLUMN click_target TEXT;
CREATE INDEX analytics_click_targets ON analytics_events(device_type, section, click_target) WHERE event_name='section_click';
CREATE INDEX staff_demo_analytics_click_targets ON staff_demo_analytics_events(device_type, section, click_target) WHERE event_name='section_click';
