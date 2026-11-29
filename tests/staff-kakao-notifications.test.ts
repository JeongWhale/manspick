// 가상 발송기를 사용해 직원 알림의 담당 범위와 재시도·과거 기록 보호를 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { retryStaffNotifications } from '../apps/server/src/notifications/staff-kakao.ts';
import { health } from '../apps/server/src/runtime/health.ts';
import { start } from '../apps/server/src/booking/start.ts';
import { bookingSchedule } from '../apps/server/src/booking/schedule-options.ts';
import { act } from '../apps/server/src/shoots/actions.ts';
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
  await start(new Request('https://customer.example.test/api/start'), env, {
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
