// 담당 알림의 읽음 상태가 직원·체험 공간별로 분리되고 카카오 발송 상태와 독립적인지 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readStaffInboxItem,
  staffInbox,
  staffInboxUnreadCount,
} from '../apps/server/src/activity/staff-inbox.ts';
import { staffDemoEnvironment } from '../apps/server/src/security/staff-fixtures.ts';
import { setup } from './helpers/booking-db.ts';

const staff = { kind: 'staff', role: 'staff', name: '직원', id: 'demo-staff' } as const;
const director = { kind: 'staff', role: 'director', name: '디렉터', id: 'demo-director' } as const;
const customer = {
  kind: 'customer',
  role: 'customer',
  name: '고객',
  id: 'demo-customer-2',
} as const;

test('personal inbox counts all visible unread notifications and reads one without affecting delivery', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  db.exec(`
    DELETE FROM staff_notifications WHERE staff_id='demo-staff';
    WITH RECURSIVE sequence(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM sequence WHERE n<101)
    INSERT INTO staff_notifications(id,booking_id,staff_id,kind,body,status,created_at)
    SELECT printf('notice-%03d',n),'demo-preparation','demo-staff',
      CASE n WHEN 101 THEN 'schedule_confirmed' ELSE 'assignment' END,'알림',
      CASE n WHEN 100 THEN 'failed' WHEN 1 THEN 'sent' ELSE 'pending' END,'2026-12-05 17:30:00'
    FROM sequence;
    INSERT INTO staff_notifications(id,booking_id,staff_id,kind,body,status)
    VALUES('withdrawn','demo-preparation','demo-staff','assignment','취소','cancelled');
  `);
  const firstPage = await staffInbox(env, staff, null);
  assert.equal(firstPage.unreadCount, 101);
  assert.equal(firstPage.items.length, 100);
  assert.ok(firstPage.items.every((item) => item.readAt === null));
  const latest = firstPage.items[0]!;
  assert.equal(latest.id, 'notice-101');
  assert.equal(latest.kind, 'schedule_confirmed');
  assert.equal(latest.bookingId, 'demo-preparation');
  assert.equal(latest.customerName, '박test');
  assert.equal(latest.createdAt, '2026-12-05T17:30:00.000Z');
  assert.ok(latest.startsAt);
  const delivery = () =>
    db
      .prepare(
        'SELECT status,delivery_payload,delivery_due_at,delivery_attempts FROM staff_notifications WHERE id=?',
      )
      .get(latest.id);
  const before = delivery();
  const [first, repeat] = await Promise.all([
    readStaffInboxItem(env, staff, latest.id),
    readStaffInboxItem(env, staff, latest.id),
  ]);
  assert.deepEqual(repeat, first);
  assert.equal(first.unreadCount, 100);
  assert.equal(new Date(first.readAt).toISOString(), first.readAt);
  assert.deepEqual(delivery(), before);
  assert.equal((await staffInbox(env, staff, null)).items[0]?.readAt, first.readAt);
  assert.ok(firstPage.nextCursor);
  const secondPage = await staffInbox(env, staff, firstPage.nextCursor);
  assert.deepEqual(
    secondPage.items.map(({ id }) => id),
    ['notice-001'],
  );
  assert.equal(secondPage.nextCursor, undefined);
  assert.equal(firstPage.items[1]?.status, 'failed');
  assert.equal(secondPage.items[0]?.status, 'sent');
  for (const id of ['withdrawn', 'missing'])
    await assert.rejects(readStaffInboxItem(env, staff, id), { code: 'NOT_FOUND' });
  await assert.rejects(readStaffInboxItem(env, director, latest.id), { code: 'NOT_FOUND' });
  await assert.rejects(staffInboxUnreadCount(env, customer), { code: 'FORBIDDEN' });
  await assert.rejects(staffInbox(env, customer, null), { code: 'FORBIDDEN' });
  await assert.rejects(readStaffInboxItem(env, customer, latest.id), { code: 'FORBIDDEN' });
});

test('unread inbox paginates only the current employee’s unread notifications and counts them across pages', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  db.exec(`
    DELETE FROM staff_notifications WHERE staff_id='demo-staff';
    WITH RECURSIVE sequence(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM sequence WHERE n<203)
    INSERT INTO staff_notifications(id,booking_id,staff_id,kind,body,status,created_at,read_at)
    SELECT printf('filtered-%03d',n),'demo-preparation','demo-staff','assignment','알림',
      CASE n WHEN 203 THEN 'cancelled' ELSE 'pending' END,'2026-12-05 17:30:00',
      CASE WHEN n%2=0 THEN '2026-12-05T17:40:00.000Z' END
    FROM sequence;
    INSERT INTO staff_notifications(id,booking_id,staff_id,kind,body,created_at)
    VALUES('other-director','demo-preparation','demo-director','assignment','알림','2026-12-05 18:00:00');
  `);
  const firstPage = await staffInbox(env, staff, null, true);
  assert.equal(firstPage.unreadCount, 101);
  assert.deepEqual(
    firstPage.items.map(({ id }) => id),
    Array.from({ length: 100 }, (_, i) => `filtered-${String(201 - 2 * i).padStart(3, '0')}`),
  );
  assert.equal(firstPage.nextCursor, 'filtered-003');
  await readStaffInboxItem(env, staff, firstPage.nextCursor);
  const lastPage = await staffInbox(env, staff, firstPage.nextCursor, true);
  assert.deepEqual(
    lastPage.items.map(({ id }) => id),
    ['filtered-001'],
  );
  assert.equal(lastPage.unreadCount, 100);
  assert.equal(lastPage.nextCursor, undefined);
});

test('demo and operational inboxes keep independent read states for the same staff and notification IDs', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  for (const table of ['staff_notifications', 'staff_demo_staff_notifications']) {
    db.exec(`INSERT INTO ${table}(id,booking_id,staff_id,kind,body)
      VALUES('same-notice','demo-preparation','demo-staff','assignment','담당 배정')`);
  }
  const demo = staffDemoEnvironment(env);
  const original = await staffInboxUnreadCount(env, staff);
  const demoMessage = (await staffInbox(demo, staff, null)).items.find(
    (item) => item.id === 'same-notice',
  );
  assert.equal(demoMessage?.readAt, null);
  assert.equal(demoMessage.bookingId, 'demo-preparation');
  await readStaffInboxItem(demo, staff, demoMessage.id);
  assert.deepEqual(await staffInboxUnreadCount(env, staff), original);
  assert.equal(
    (await staffInbox(env, staff, null)).items.find((item) => item.id === demoMessage.id)?.readAt,
    null,
  );
  assert.ok(
    (await staffInbox(demo, staff, null)).items.find((item) => item.id === demoMessage.id)?.readAt,
  );
});
