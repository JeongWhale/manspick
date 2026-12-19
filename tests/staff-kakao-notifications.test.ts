// 가상 발송기를 사용해 직원 알림의 담당 범위와 재시도·과거 기록 보호를 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { dateTime } from '@manspick/domain';
import { retryStaffNotifications } from '../apps/server/src/notifications/staff-kakao.ts';
import { health } from '../apps/server/src/runtime/health.ts';
import { start } from '../apps/server/src/booking/start.ts';
import { bookingSchedule } from '../apps/server/src/booking/schedule-options.ts';
import { act } from '../apps/server/src/shoots/actions.ts';
import { timelineStatement } from '../apps/server/src/activity/records.ts';
import { datePlusDays, koreaDate } from '@manspick/domain';
import { setup } from './helpers/booking-db.ts';

function fixture(responses: number[] = []) {
  const { db, env } = setup();
  env.LOCAL_DEMO = 'false';
  env.CUSTOMER_APP_ORIGIN = 'https://customer.example.test';
  env.STAFF_KAKAO_START_AT = '2025-01-01T00:00:00Z';
  const sent: { key: string | null; body: unknown }[] = [];
  env.STAFF_KAKAO = {
    async fetch(request) {
      sent.push({ key: request.headers.get('Idempotency-Key'), body: await request.json() });
      return new Response(null, { status: responses.shift() ?? 202 });
    },
  };
  db.exec('UPDATE staff_notifications SET delivery_due_at=NULL');
  const insert = (id: string, kind = 'assignment', createdAt = '2026-01-01 13:00:00') =>
    db
      .prepare(
        `INSERT INTO staff_notifications(id,booking_id,staff_id,kind,body,created_at)
    VALUES(?,'demo-preparation','demo-director',?,'안내',?)`,
      )
      .run(id, kind, createdAt);
  const get = (id: string) =>
    db
      .prepare(
        'SELECT status,delivery_attempts,delivery_due_at FROM staff_notifications WHERE id=?',
      )
      .get(id)!;
  return { db, env, sent, insert, get };
}

test('staff delivery skips historical and test data, and claims each active assignment once', async (t) => {
  const { db, env, sent, insert, get } = fixture();
  t.after(() => db.close());
  insert('old', 'assignment', '2024-12-31 23:59:59');
  insert('new');
  env.ADMIN_TEST = true;
  await retryStaffNotifications(env);
  delete env.ADMIN_TEST;
  env.CUSTOMER_TEST = true;
  await retryStaffNotifications(env);
  delete env.CUSTOMER_TEST;
  env.LOCAL_DEMO = 'true';
  const request = new Request('http://localhost/api/health');
  assert.equal((await health(request, env)).externalMessages, false);
  await retryStaffNotifications(env);
  env.LOCAL_DEMO = 'false';
  assert.equal((await health(request, env)).externalMessages, true);
  assert.equal(sent.length, 0);
  await Promise.all([retryStaffNotifications(env), retryStaffNotifications(env)]);
  await retryStaffNotifications(env);
  assert.deepEqual(sent, [
    {
      key: 'new',
      body: { template: 'assignment', staffId: 'demo-director', bookingId: 'demo-preparation' },
    },
  ]);
  assert.equal(get('new').status, 'sent');
  assert.equal(get('new').delivery_attempts, 1);
  assert.equal(get('old').delivery_attempts, 0);
});

test('actual booking and director confirmation enqueue one message each for the assigned employee', async (t) => {
  const { db, env, sent } = fixture();
  t.after(() => db.close());
  const date = datePlusDays(koreaDate(new Date()), 16);
  await start(new Request('https://customer.example.test/api/bookings'), env, {
    name: '예약 고객',
    phone: '01010002171',
    packageId: 'one',
    paymentChannel: 'kmong',
    platformNickname: '예약자',
    privacyConsent: true,
    serviceNotificationConsent: true,
    timeOptions: [{ date, time: '13:00' }],
  });
  const { booking_id: bookingId, staff_id: staffId } = db
    .prepare(
      "SELECT booking_id,staff_id FROM staff_notifications WHERE kind='assignment' AND delivery_due_at=0",
    )
    .get() as { booking_id: string; staff_id: string };
  db.prepare('UPDATE surveys SET submitted_at=? WHERE shoot_id=?').run(
    new Date().toISOString(),
    bookingId,
  );
  const option = (await bookingSchedule(env, bookingId)).timeOptions[0];
  await act(env, { kind: 'staff', role: 'director', name: '담당', id: staffId }, bookingId, {
    type: 'confirm_schedule',
    optionId: option.id,
    location: '이전 장소',
  });
  await act(env, { kind: 'staff', role: 'director', name: '담당', id: staffId }, bookingId, {
    type: 'confirm_schedule',
    previousOptionId: option.id,
    optionId: option.id,
    location: '서울역',
  });
  assert.deepEqual(
    db
      .prepare(
        'SELECT DISTINCT event_kind FROM booking_events WHERE booking_id=? AND reason LIKE ?',
      )
      .all(bookingId, '%확정%')
      .map(({ event_kind }) => event_kind),
    ['director_schedule_confirmed'],
  );
  await retryStaffNotifications(env);
  assert.deepEqual(
    sent
      .map((message) => message.body)
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    [
      { template: 'assignment', staffId, bookingId },
      {
        template: 'schedule_confirmed',
        staffId,
        bookingId,
        startsAt: new Date(date + 'T13:00:00+09:00').toISOString(),
        location: '서울역',
      },
    ],
  );
});

test('schedule confirmation alerts follow the event kind, so rewording the reason keeps them', async (t) => {
  const { db, env } = fixture();
  t.after(() => db.close());
  const director = { kind: 'staff', role: 'director', name: '담당', id: 'demo-director' } as const;
  const alerts = (eventId: string) =>
    db
      .prepare(
        "SELECT staff_id FROM staff_notifications WHERE event_id=? AND kind='schedule_confirmed'",
      )
      .all(eventId)
      .map(({ staff_id }) => staff_id);
  await timelineStatement(
    env,
    'demo-preparation',
    director,
    'preparing',
    'preparing',
    '문구를 바꾼 디렉터 일정 확정',
    'reworded',
    'director_schedule_confirmed',
  ).run();
  assert.deepEqual(alerts('reworded'), ['demo-director']);
  // 운영 직원이 대신 정한 일정은 이벤트 종류가 없으므로 사유가 비슷해도 확정 알림을 만들지 않습니다.
  await timelineStatement(
    env,
    'demo-preparation',
    director,
    'preparing',
    'preparing',
    '운영 직원이 촬영 일시와 장소 확정',
    'staff-set',
  ).run();
  assert.deepEqual(alerts('staff-set'), []);
});

test('a temporary staff delivery failure reuses its key, a permanent failure stops, and removed assignees are skipped', async (t) => {
  const { db, env, sent, insert, get } = fixture([503, 202, 400]);
  t.after(() => db.close());
  db.exec(`INSERT INTO booking_time_options VALUES('confirmed-test','demo-preparation','2027-01-02T04:00:00Z');
    INSERT INTO booking_confirmations VALUES('demo-preparation','confirmed-test','demo-director','성수역','2026-01-01T01:00:00Z','2027-01-02T04:00:00Z','2027-01-02T06:00:00Z')`);
  insert('retry', 'schedule_confirmed');
  await retryStaffNotifications(env);
  await retryStaffNotifications(env);
  assert.equal(sent.length, 1);
  assert.equal(get('retry').status, 'pending');
  db.exec("UPDATE staff_notifications SET delivery_due_at=0 WHERE id='retry'");
  await retryStaffNotifications(env);
  assert.deepEqual(sent[1], sent[0]);
  assert.deepEqual(sent[0].body, {
    template: 'schedule_confirmed',
    staffId: 'demo-director',
    bookingId: 'demo-preparation',
    startsAt: '2027-01-02T04:00:00Z',
    location: '성수역',
  });
  insert('failure');
  await retryStaffNotifications(env);
  assert.equal(get('failure').status, 'failed');
  insert('removed');
  db.exec("UPDATE staff SET active=0 WHERE id='demo-director'");
  await retryStaffNotifications(env);
  assert.equal(get('removed').status, 'cancelled');
  assert.equal(sent.length, 3);
});

test('retries stop at the limit and a cancelled booking is never dispatched', async (t) => {
  const { db, env, sent, insert, get } = fixture(Array(8).fill(503));
  t.after(() => db.close());
  insert('exhausted');
  for (let attempt = 0; attempt < 8; attempt++) {
    db.exec("UPDATE staff_notifications SET delivery_due_at=0 WHERE id='exhausted'");
    await retryStaffNotifications(env);
  }
  await retryStaffNotifications(env);
  assert.equal(get('exhausted').status, 'failed');
  assert.equal(get('exhausted').delivery_attempts, 8);
  insert('cancelled');
  db.exec("UPDATE shoots SET status='cancelled' WHERE id='demo-preparation'");
  await retryStaffNotifications(env);
  assert.equal(get('cancelled').status, 'cancelled');
  assert.equal(sent.length, 8);
  assert.deepEqual([...new Set(sent.map((message) => message.key))], ['exhausted']);
});

test('Solapi sends each approved staff template with the registered mobile and Seoul schedule', async (t) => {
  const { db, env, insert, get } = fixture();
  t.after(() => db.close());
  delete env.STAFF_KAKAO;
  Object.assign(env, {
    SOLAPI_API_KEY: 'test-key',
    SOLAPI_API_SECRET: 'test-secret',
    SOLAPI_PF_ID: 'KA01PF-test',
    SOLAPI_TEMPLATE_ASSIGNMENT: 'KA01TP-assignment',
    SOLAPI_TEMPLATE_SCHEDULE_CONFIRMED: 'KA01TP-schedule',
    SOLAPI_STAFF_RECIPIENTS: JSON.stringify({ 'demo-director': '010-1234-5678' }),
  });
  const sent: {
    to: string;
    kakaoOptions: { templateId: string; variables: Record<string, string> };
  }[] = [];
  const transport = t.mock.method(
    globalThis,
    'fetch',
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const { messages } = await new Request(input, init).json<{ messages: typeof sent }>();
      sent.push(...messages);
      return Response.json({
        failedMessageList: [],
        groupInfo: { groupId: 'G4V-test', count: { registeredSuccess: 1, registeredFailed: 0 } },
        messageList: [{ messageId: 'M4V-test', statusCode: '2000' }],
      });
    },
  );
  db.exec(`INSERT INTO booking_time_options VALUES('confirmed-test','demo-preparation','2027-01-02T04:00:00Z');
    INSERT INTO booking_confirmations VALUES('demo-preparation','confirmed-test','demo-director','성수역','2026-01-01T01:00:00Z','2027-01-02T04:00:00Z','2027-01-02T06:00:00Z')`);
  insert('solapi-assign');
  insert('solapi-confirm', 'schedule_confirmed');
  env.STAFF_WORKSPACE = 'demo';
  await retryStaffNotifications(env);
  assert.equal(
    (await health(new Request('https://example.test/api/health'), env)).externalMessages,
    false,
  );
  assert.equal(transport.mock.callCount(), 0);
  delete env.STAFF_WORKSPACE;
  await Promise.all([retryStaffNotifications(env), retryStaffNotifications(env)]);
  await retryStaffNotifications(env);
  assert.equal(transport.mock.callCount(), 2);
  assert.ok(sent.every((message) => message.to === '01012345678'));
  assert.deepEqual(
    sent.find((message) => message.kakaoOptions.templateId === 'KA01TP-assignment')?.kakaoOptions
      .variables,
    { '#{bookingId}': 'demo-preparation' },
  );
  assert.deepEqual(
    sent.find((message) => message.kakaoOptions.templateId === 'KA01TP-schedule')?.kakaoOptions
      .variables,
    {
      '#{bookingId}': 'demo-preparation',
      '#{startsAt}': dateTime('2027-01-02T04:00:00Z'),
      '#{location}': '성수역',
    },
  );
  assert.equal(get('solapi-assign').status, 'sent');
  assert.equal(get('solapi-confirm').status, 'sent');

  env.SOLAPI_STAFF_RECIPIENTS = JSON.stringify({ 'other-employee': '01012345678' });
  insert('no-phone');
  await retryStaffNotifications(env);
  assert.equal(get('no-phone').status, 'failed');
  assert.equal(transport.mock.callCount(), 2);

  env.SOLAPI_STAFF_RECIPIENTS = JSON.stringify({ 'demo-director': '01012345678' });
  db.exec(
    "UPDATE shoots SET package_snapshot=json_set(package_snapshot,'$.customerPageFixture',id) WHERE id='demo-preparation'",
  );
  insert('fixture-assignment');
  await retryStaffNotifications(env);
  assert.equal(get('fixture-assignment').status, 'cancelled');
  assert.equal(transport.mock.callCount(), 2);
});

test('unavailable pinned gateways cannot consume Solapi worker slots or reroute prior attempts', async (t) => {
  const { db, env, insert, get } = fixture();
  t.after(() => db.close());
  delete env.STAFF_KAKAO;
  Object.assign(env, {
    SOLAPI_API_KEY: 'test-key',
    SOLAPI_API_SECRET: 'test-secret',
    SOLAPI_PF_ID: 'KA01PF-test',
    SOLAPI_TEMPLATE_ASSIGNMENT: 'KA01TP-assignment',
    SOLAPI_TEMPLATE_SCHEDULE_CONFIRMED: 'KA01TP-schedule',
    SOLAPI_STAFF_RECIPIENTS: JSON.stringify({ 'demo-director': '01012345678' }),
  });
  for (let i = 0; i < 20; i++) insert('old-' + i);
  db.exec(
    "UPDATE staff_notifications SET delivery_provider='gateway',delivery_attempts=1 WHERE id LIKE 'old-%'",
  );
  db.exec("UPDATE staff_notifications SET delivery_provider=NULL WHERE id='old-0'");
  insert('solapi');
  const transport = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('response lost');
  });
  await retryStaffNotifications(env);
  await retryStaffNotifications(env);
  assert.equal(transport.mock.callCount(), 1);
  assert.equal(get('solapi').status, 'failed');
  assert.equal(get('old-0').status, 'pending');
  assert.equal(get('old-0').delivery_attempts, 1);
});
