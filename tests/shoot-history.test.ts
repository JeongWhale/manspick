// 고객별 재예약과 변경 기록이 권한·촬영 일시·페이지 경계를 지키는지 검사합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSession } from '../apps/server/src/security/sessions.ts';
import { staffDemoEnvironment } from '../apps/server/src/security/staff-fixtures.ts';
import { customerBookingHistory, shootTimelinePage } from '../apps/server/src/shoots/history.ts';
import { listBoardShoots, shootDetail } from '../apps/server/src/shoots/queries.ts';
import { setup } from './helpers/booking-db.ts';
import { handleRequest } from './helpers/server.ts';

const staff = { kind: 'staff', role: 'staff', id: 'demo-staff', name: '운영' } as const;
const customer = { kind: 'customer', role: 'customer', id: 'demo-payment', name: '고객' } as const;

test('booking history follows the order customer, keeps cancellations and uses confirmed shoot dates', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  db.exec(`
    UPDATE orders SET customer_id='demo-customer-1' WHERE id='demo-preparation';
    UPDATE bookings SET created_at='2026-12-02 09:00:00' WHERE id='demo-payment';
    UPDATE bookings SET created_at='2026-12-02T10:00:00Z' WHERE id='demo-preparation';
    UPDATE shoots SET starts_at='2026-12-10T04:00:00Z',status='cancelled' WHERE id='demo-payment';
    INSERT INTO booking_time_options(id,booking_id,starts_at) VALUES('proposed','demo-preparation','2026-12-09T04:00:00Z');
  `);
  const first = await customerBookingHistory(env, staff, 'demo-payment', new URLSearchParams());
  assert.equal(first.total, 2);
  assert.deepEqual(
    first.bookings.map((booking) => ({ ...booking })),
    [
      {
        id: 'demo-preparation',
        status: 'preparing',
        boardStage: 1,
        createdAt: '2026-12-02T10:00:00.000Z',
        startsAt: null,
        packageName: '하이브리드',
      },
    ],
  );
  assert.ok(first.nextCursor);
  const older = await customerBookingHistory(
    env,
    staff,
    'demo-preparation',
    new URLSearchParams({ cursor: first.nextCursor }),
  );
  assert.deepEqual(
    older.bookings.map(({ id, startsAt, status, boardStage }) => [
      id,
      startsAt,
      status,
      boardStage,
    ]),
    [['demo-payment', '2026-12-10T04:00:00Z', 'cancelled', null]],
  );
  assert.equal(older.nextCursor, undefined);
  assert.equal(older.total, 2);
  assert.equal(
    (await shootDetail(env, staff, 'demo-preparation', false)).createdAt,
    first.bookings[0]?.createdAt,
  );
  const fixture = await customerBookingHistory(
    staffDemoEnvironment(env),
    staff,
    'demo-payment',
    new URLSearchParams({ limit: '20' }),
  );
  assert.equal(fixture.total, 1);
  assert.deepEqual(
    fixture.bookings.map(({ id, status, boardStage }) => [id, status, boardStage]),
    [['demo-payment', 'survey_pending', 2]],
  );
});

test('staff detail shows the board stage and five events, including ties and history beyond 100', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  db.exec(`
    WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<103)
    INSERT INTO timeline(id,shoot_id,actor_id,actor_name,reason,created_at)
      SELECT printf('event-%03d',n),'demo-preparation','demo-staff','운영','내부 기록','2099-01-01 00:00:00' FROM seq;
    UPDATE shoots SET starts_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id='demo-preparation';
  `);
  const board = await listBoardShoots(env, staff, new URLSearchParams());
  const detail = await shootDetail(env, staff, 'demo-preparation', false);
  assert.match(detail.phone ?? '', /^01\d-\d{3,4}-\d{4}$/);
  assert.equal('phone' in (await shootDetail(env, customer, 'demo-payment', false)), false);
  assert.ok(board.shoots.every((entry) => !('phone' in entry)));
  assert.equal(detail.boardStage, 3);
  const history = await customerBookingHistory(env, staff, detail.id, new URLSearchParams());
  assert.equal(history.bookings[0]?.boardStage, detail.boardStage);
  assert.equal(detail.boardStage, board.shoots.find(({ id }) => id === detail.id)?.boardStage);
  assert.equal((await shootDetail(env, staff, 'demo-payment', false)).boardStage, 2);
  assert.equal(detail.timeline.length, 5);
  const ids = detail.timeline.map(({ id }) => id);
  let cursor = detail.timelineNextCursor;
  assert.ok(cursor);
  db.exec(`INSERT INTO timeline(id,shoot_id,actor_id,actor_name,reason,created_at)
    VALUES('newer', 'demo-preparation','demo-staff','운영','새 기록','2100-01-01')`);
  while (cursor) {
    const next = await shootTimelinePage(env, detail, cursor);
    ids.push(...next.items.map(({ id }) => id));
    cursor = next.nextCursor;
  }
  assert.equal(new Set(ids).size, 104);
  assert.equal(ids.length, 104);
  assert.equal(ids[0], 'event-103');
  assert.equal(ids.at(-1), 'demo-timeline-demo-preparation');
  const own = await shootDetail(env, { ...customer, id: detail.id }, detail.id);
  assert.equal(own.timelineNextCursor, undefined);
  assert.equal(own.timeline.length, 100);
  assert.ok(own.timeline.every((event) => event.reason !== '내부 기록'));
});

test('booking history and internal timeline require an active staff session', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const url = 'http://localhost/api/shoots/demo-payment/';
  const session = async (actor: typeof staff | typeof customer, version: number) => {
    const result = await createSession(new Request(url), env, actor, version);
    assert.ok(result);
    return result.cookie.split(';')[0]!;
  };
  const staffCookie = await session(staff, 0);
  const customerCookie = await session(customer, 1);
  for (const path of ['customer-bookings', 'timeline']) {
    const request = (cookie: string) =>
      handleRequest(new Request(url + path, { headers: { Cookie: cookie } }), env);
    assert.equal((await request('')).status, 401);
    assert.equal((await request(customerCookie)).status, 403);
    assert.equal((await request(staffCookie)).status, 200);
  }
});
