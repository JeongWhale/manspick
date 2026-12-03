// 공개 이벤트 재전송과 외부 기결제 방문이 비공개 지표를 왜곡하지 않는지 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { LandingMetricsReportDTO, MetricsDTO } from '@manspick/contracts';
import { setup } from './helpers/booking-db.ts';
import { metrics, recordEvent } from '../apps/server/src/analytics/analytics.ts';
import { handleRequest } from './helpers/server.ts';

test('metrics deduplicate visits and confirmed transactions, exclude external checkout, and reject fabricated conversions', async () => {
  const { db, env } = setup();
  const landing = new Request('http://localhost/api/analytics/events', {
    headers: { 'X-Manspick-Surface': 'landing' },
  });
  const customer = new Request(landing, { headers: { 'X-Manspick-Surface': 'user' } });
  const visitorId = crypto.randomUUID(),
    external = crypto.randomUUID();
  const event = {
    id: crypto.randomUUID(),
    event: 'section_click',
    visitorId,
    device: 'mobile',
    section: 'pricing',
  };
  await recordEvent(env, landing, event);
  await recordEvent(env, landing, event);
  await assert.rejects(recordEvent(env, landing, { ...event, event: 'signup' }));
  await assert.rejects(recordEvent(env, landing, { ...event, section: '01000000000' }));
  for (const visit of [visitorId, external]) {
    for (const name of ['order_options', 'order_details', 'order_schedule']) {
      await recordEvent(env, customer, {
        ...event,
        id: crypto.randomUUID(),
        visitorId: visit,
        event: name,
        channel: visit === external && name !== 'order_options' ? 'kmong' : 'pg',
      });
    }
  }
  const add = db.prepare(
    'INSERT INTO analytics_events(id,event_name,visitor_id,booking_id,sales_channel) VALUES(?,?,?,?,?)',
  );
  add.run(crypto.randomUUID(), 'order_completed', visitorId, 'demo-payment', 'pg');
  add.run(crypto.randomUUID(), 'order_completed', external, 'demo-preparation', 'kmong');
  for (const name of ['signup', 'login', 'login', 'survey_started', 'survey_submitted'])
    add.run(crypto.randomUUID(), name, null, 'demo-payment', null);
  const result = await metrics(env);
  assert.equal(result.sections[0].clicks, 1);
  assert.deepEqual(
    result.orders.map((r) => r.visits),
    [1, 1, 1, 1],
  );
  assert.deepEqual(
    { ...result.postOrder },
    { completed: 2, signup: 1, login: 0, authenticated: 1, surveyStarted: 1, surveySubmitted: 1 },
  );
  assert.equal(
    result.confirmedPayments,
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM payments WHERE state='confirmed' AND channel IN ('bank','pg','unpaid')",
      )
      .get()?.n,
  );
  assert.equal(
    (await handleRequest(new Request('http://localhost/api/analytics/metrics'), env)).status,
    401,
  );
  db.close();
});

test('landing events reach the staff report with per-entry counts, device splits and legacy clicks', async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const visitorId = crypto.randomUUID();
  const firstView = crypto.randomUUID();
  const nextView = crypto.randomUUID();

  function post(path: string, surface: string, body: object) {
    const origin = surface === 'landing' ? 'http://localhost:3000' : 'http://localhost:3002';
    return handleRequest(
      new Request('http://localhost:8787/api/' + path, {
        method: 'POST',
        headers: {
          Origin: origin,
          'X-Manspick-Surface': surface,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      }),
      env,
    );
  }

  function event(name: string, detail: Record<string, unknown> = {}) {
    return post('analytics/events', 'landing', {
      id: crypto.randomUUID(),
      visitorId,
      pageViewId: firstView,
      device: 'mobile',
      event: name,
      section: 'recommend',
      ...detail,
    });
  }

  for (const name of ['landing_visit', 'section_view', 'section_view'])
    assert.equal((await event(name)).status, 202);
  for (const durationMs of [1800, 2200])
    assert.equal((await event('section_dwell', { durationMs })).status, 202);
  const click = { id: crypto.randomUUID(), target: 'recommend' };
  assert.equal((await event('section_click', click)).status, 202);
  assert.equal((await event('section_click', click)).status, 202);
  assert.equal((await event('section_exit')).status, 202);
  assert.equal((await event('section_view', { pageViewId: nextView })).status, 202);
  assert.equal(
    (await event('section_click', { pageViewId: nextView, target: 'sticky-kakao' })).status,
    202,
  );
  assert.equal(
    (
      await event('section_click', {
        pageViewId: undefined,
        section: 'section-9',
        device: 'desktop',
      })
    ).status,
    202,
  );
  for (const detail of [
    { target: 'name@example.test' },
    { target: 'constructor' },
    { target: null },
    {},
    { target: 'recommend', pageViewId: 'invalid' },
  ])
    assert.equal((await event('section_click', detail)).status, 400);
  assert.equal((await event('section_view', { target: 'recommend' })).status, 400);

  const session = await post('demo/session', 'admin', { role: 'admin' });
  assert.equal(session.status, 200);
  const report = await handleRequest(
    new Request('http://localhost:8787/api/analytics/metrics', {
      headers: {
        'X-Manspick-Surface': 'admin',
        Cookie: session.headers.get('set-cookie')!.split(';')[0]!,
      },
    }),
    env,
  );
  assert.equal(report.status, 200);
  const { data } = (await report.json()) as { data: MetricsDTO };
  assert.deepEqual(data.visits, [
    { device: 'desktop', visits: 1 },
    { device: 'mobile', visits: 2 },
  ]);
  assert.deepEqual(data.sections, [
    { device: 'desktop', section: 'recommend', views: 1, exits: 0, clicks: 1, durationMs: 0 },
    { device: 'mobile', section: 'recommend', views: 2, exits: 1, clicks: 2, durationMs: 4000 },
  ]);
  assert.deepEqual(data.clickTargets, [
    { device: 'desktop', section: 'recommend', target: null, clicks: 1 },
    { device: 'mobile', section: 'recommend', target: 'recommend', clicks: 1 },
    { device: 'mobile', section: 'recommend', target: 'sticky-kakao', clicks: 1 },
  ]);
  assert.ok(!JSON.stringify(data).includes(visitorId));
  async function readPeriod(query: string) {
    return handleRequest(
      new Request('http://localhost:8787/api/analytics/metrics?' + query, {
        headers: {
          'X-Manspick-Surface': 'admin',
          Cookie: session.headers.get('set-cookie')!.split(';')[0]!,
        },
      }),
      env,
    );
  }
  const filtered = await readPeriod('days=7&device=mobile');
  assert.equal(filtered.status, 200);
  const {
    data: { comparison },
  } = (await filtered.json()) as { data: LandingMetricsReportDTO };
  assert.equal(comparison?.current.pageViews, 1);
  assert.equal(comparison?.current.legacyPageViews, 1);
  assert.equal(comparison?.current.sessions, 0);
  assert.equal(comparison?.previous.daily.length, 7);
  for (const query of ['days=8', 'days=7&device=unknown', 'device=desktop'])
    assert.equal((await readPeriod(query)).status, 400);
});
