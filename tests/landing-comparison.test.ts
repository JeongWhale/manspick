// 실제 마이그레이션 DB로 한국 날짜 경계, 중복 방문, 순서 있는 퍼널과 이탈 귀속을 검증합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { landingComparison } from '../apps/server/src/analytics/landing-comparison.ts';
import { recordEvent } from '../apps/server/src/analytics/analytics.ts';
import { staffDemoStorage } from '../apps/server/src/database/staff-demo-storage.ts';
import { setup } from './helpers/booking-db.ts';

test('KST reports distinguish physical views, session cohorts, ordered checkout, and observed exits', async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const insert =
    db.prepare(`INSERT INTO analytics_events(id,event_name,device_type,session_id,visitor_id,page_view_id,section,click_target,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`);
  const day = '2026-11-27 15:'; // 11월 28일 00시 KST, 현재 7일의 시작
  const visitor = crypto.randomUUID();
  const page = crypto.randomUUID();
  const add = (
    session: string | null,
    name: string,
    at: string,
    section: string | null = null,
    target: string | null = null,
    view = page,
    device = 'mobile',
  ) => insert.run(crypto.randomUUID(), name, device, session, visitor, view, section, target, at);
  add('prior', 'landing_visit', '2026-11-27 14:59:59');
  add('prior', 'section_exit', day + '00:03', 'hero'); // 자정 이후 퇴장, 이전 기간에 시작한 세션
  add('converted', 'landing_visit', day + '00:00');
  add('converted', 'section_exit', day + '00:05', 'hero');
  add('converted', 'landing_visit', day + '05:00', null, null, crypto.randomUUID());
  add('converted', 'section_exit', day + '05:04', 'pricing');
  add('converted', 'design_start', day + '05:05');
  add('converted', 'design_result', day + '05:06');
  add('converted', 'consult_click', day + '05:07', null, 'result-kakao');
  add('converted', 'reservation_start', day + '05:08');
  add('converted', 'design_result', day + '05:09');
  db.prepare(
    'INSERT INTO landing_checkout_attributions(order_no,session_id,order_code,amount,approved_at) VALUES(?,?,?,?,?)',
  ).run('order', 'converted', 'one', 85000, day + '05:10');
  add('chat', 'section_click', day + '08:00', 'faq', 'sticky-kakao');
  add('chat', 'section_exit', day + '08:01', 'faq');
  add('opened', 'reservation_start', day + '09:59'); // 결과를 보기 전 결제창 직접 진입은 퍼널에서 제외합니다.
  add('opened', 'design_result', day + '10:00');
  add('opened', 'design_start', day + '10:01'); // 상품 바로가기에서는 결과 열람 자체가 맞춤설계 진입입니다.
  add('plain', 'section_exit', day + '00:02', 'section-2', null, page, 'desktop');
  add('unknown', 'section_view', day + '01:00', 'hero');
  add(null, 'landing_visit', day + '09:00', null, null, crypto.randomUUID());
  add('older', 'landing_visit', '2026-11-20 14:59:59');
  const now = new Date('2026-12-04T01:00:00+09:00');
  const { current, previous } = await landingComparison(env, 7, 'all', now);
  assert.deepEqual(
    [previous.startDate, previous.endDate, current.startDate, current.endDate],
    ['2026-11-21', '2026-11-27', '2026-11-28', '2026-12-04'],
  );
  assert.equal(current.daily.length, 7);
  assert.equal(current.daily[0].sessions, 5);
  assert.equal(current.daily[6].sessions, 0);
  assert.equal(current.pageViews, 3);
  assert.equal(current.legacyPageViews, 1);
  assert.equal(current.clicks, 1);
  assert.deepEqual(current.funnel, {
    started: 2,
    results: 2,
    reservations: 1,
    paid: 1,
    resultConsultations: 1,
  });
  assert.deepEqual(current.outcomes, { consultation: 1, reservation: 2, ordinary: 1, pending: 1 });
  assert.equal(current.exitSections.length, 3);
  assert.equal(current.exitSections.find((row) => row.section === 'pricing')?.reservation, 1);
  assert.equal(current.exitSections.find((row) => row.section === 'featured')?.ordinary, 1);
  assert.equal(previous.sessions, 1);
  assert.equal(previous.outcomes.ordinary, 1);
  const monthly = await landingComparison(env, 30, 'desktop', now);
  assert.equal(monthly.current.sessions, 1);
  assert.equal(monthly.previous.daily.length, 30);
  assert.equal(monthly.current.sections[0].section, 'featured');
  const isolated = await landingComparison({ ...env, ...staffDemoStorage(env) }, 7, 'all', now);
  assert.equal(isolated.current.sessions, 0);
});

test('public journey events require a landing session and cannot record payment approvals', async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const req = new Request('http://localhost/api/analytics/events', {
    headers: { 'X-Manspick-Surface': 'landing' },
  });
  const payload = {
    id: crypto.randomUUID(),
    visitorId: crypto.randomUUID(),
    sessionId: crypto.randomUUID(),
    device: 'desktop',
  };
  for (const event of ['design_start', 'design_result', 'reservation_start', 'consult_click'])
    await recordEvent(env, req, {
      ...payload,
      id: crypto.randomUUID(),
      event,
      ...(event === 'consult_click' && { target: 'result-kakao' }),
    });
  assert.equal((await landingComparison(env, 7, 'desktop')).current.sessions, 1);
  for (const body of [
    { event: 'paid' },
    { event: 'design_start', sessionId: undefined },
    { event: 'design_result', sessionId: 'bad' },
    { event: 'consult_click', target: 'private text' },
    { event: 'consult_click' },
    { event: 'design_start', target: 'result-kakao' },
  ])
    await assert.rejects(recordEvent(env, req, { ...payload, ...body }));
  await assert.rejects(
    recordEvent(env, new Request(req, { headers: { 'X-Manspick-Surface': 'user' } }), {
      ...payload,
      event: 'design_start',
    }),
  );
});
