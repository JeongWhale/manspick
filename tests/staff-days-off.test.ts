// 실제 직원 세션과 메모리 D1로 개인 휴무, 권한과 촬영 일정 충돌을 검사합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Actor, StaffDaysOffDTO } from '@manspick/contracts';
import { DEFAULT_OPERATIONS_POLICY } from '@manspick/domain';
import { availableSlots, scheduleOption } from '../apps/server/src/booking/schedule-options.ts';
import type { Env } from '../apps/server/src/runtime/env.ts';
import { createSession } from '../apps/server/src/security/sessions.ts';
import { myDaysOff, setMyDayOff } from '../apps/server/src/settings/staff-days-off.ts';
import { setup } from './helpers/booking-db.ts';
import { LocalD1 } from './helpers/local-d1.ts';
import { handleRequest } from './helpers/server.ts';

test('employees manage only their own monthly days off and director assignment honors them', async () => {
  const db = new LocalD1();
  const env: Env = { DB: db as unknown as D1Database, BUCKET: {} as R2Bucket, LOCAL_DEMO: 'true' };
  const url = 'http://localhost:8787/api/me/days-off';
  async function session(role: Actor['role']) {
    const customer = role === 'customer';
    const id = customer ? 'demo-result' : 'demo-' + role;
    const row = db.database
      .prepare(
        customer
          ? 'SELECT token_version AS version FROM shoots WHERE id=?'
          : 'SELECT auth_version AS version FROM staff WHERE id=?',
      )
      .get(id);
    assert.ok(row);
    const result = await createSession(
      new Request(url),
      env,
      {
        id,
        kind: customer ? 'customer' : 'staff',
        role,
        name: role,
      },
      Number(row.version),
    );
    assert.ok(result);
    return result.cookie.split(';')[0]!;
  }
  const request = (cookie: string, path: string, body?: unknown) =>
    handleRequest(
      new Request(url + path, {
        headers: {
          Cookie: cookie,
          Origin: 'http://localhost:3002',
          'Content-Type': 'application/json',
        },
        method: body ? 'PUT' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
      }),
      env,
    );
  const month = '2098-02';
  const date = month + '-04';
  const list = async (cookie: string, value = month) => {
    const res = await request(cookie, '?month=' + value);
    assert.equal(res.status, 200);
    return ((await res.json()) as { data: StaffDaysOffDTO }).data.dates;
  };
  const [operator, director, admin, customer] = await Promise.all([
    session('staff'),
    session('director'),
    session('admin'),
    session('customer'),
  ]);
  const unavailable = { unavailable: true };
  assert.equal((await request('', '?month=' + month)).status, 401);
  assert.equal((await request(customer, '/' + date, unavailable)).status, 403);
  assert.equal((await request(customer, '?month=' + month)).status, 403);
  assert.equal((await request(operator, '?month=2098-13')).status, 400);
  assert.equal((await request(operator, '/' + month + '-29', unavailable)).status, 400);
  assert.equal((await request(operator, '/' + date, { unavailable: 'true' })).status, 400);
  assert.equal(
    (await request(operator, '/' + date, { ...unavailable, staffId: 'demo-director' })).status,
    400,
  );
  for (const cookie of [operator, admin]) {
    assert.equal((await request(cookie, '/' + date, unavailable)).status, 200);
    assert.deepEqual(await list(cookie), [date]);
    assert.deepEqual(await list(cookie, '2098-03'), []);
  }
  assert.deepEqual(await list(director), []);

  const slot = scheduleOption(date, '13:00', 'one', 90, false, DEFAULT_OPERATIONS_POLICY);
  const assignment = () =>
    availableSlots(env, 'demo-director', [slot], [], '', new Date().toISOString());
  assert.deepEqual(await assignment(), [true]);
  for (let i = 0; i < 2; i++)
    assert.equal((await request(director, '/' + date, unavailable)).status, 200);
  assert.deepEqual(await assignment(), [false]);
  assert.deepEqual(await list(director), [date]);
  assert.equal((await request(director, '/' + date, { unavailable: false })).status, 200);
  assert.deepEqual(await assignment(), [true]);
  assert.deepEqual(await list(operator), [date]);
  const booked = db.database
    .prepare("SELECT date(starts_at,'+09:00') AS date FROM shoots WHERE id='demo-preparation'")
    .get()!.date;
  const conflict = await request(director, '/' + booked, unavailable);
  assert.equal(conflict.status, 409);
  assert.equal(((await conflict.json()) as { error: { code: string } }).error.code, 'DAY_OCCUPIED');
  assert.deepEqual(await list(director, String(booked).slice(0, 7)), []);

  db.beforeBatch = async () => {
    db.beforeBatch = undefined;
    db.database
      .prepare("UPDATE shoots SET starts_at=?,ends_at=? WHERE id='demo-preparation'")
      .run(date + 'T04:00:00Z', date + 'T06:00:00Z');
  };
  assert.equal((await request(director, '/' + date, unavailable)).status, 409);
  assert.deepEqual(await list(director), []);
});

test('booked days cover the assigned Korean dates for fixed shoots, confirmations, slots and live holds', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const director: Actor = { kind: 'staff', id: 'demo-director', role: 'director', name: '디렉터' };
  const staff: Actor = { kind: 'staff', id: 'demo-staff', role: 'staff', name: '운영 직원' };
  const admin: Actor = { kind: 'staff', id: 'demo-admin', role: 'admin', name: '대표' };
  db.exec(`DELETE FROM slots;
    DELETE FROM booking_staff WHERE booking_id='demo-preparation';
    UPDATE shoots SET starts_at='2098-01-31T14:59:00Z', ends_at='2098-02-01T15:00:00Z' WHERE id='demo-preparation';
    UPDATE shoots SET starts_at=NULL, ends_at=NULL WHERE id='demo-selection';
    INSERT INTO booking_time_options(id,booking_id,starts_at) VALUES
      ('chosen','demo-selection','2098-02-06T16:00:00Z'), ('other','demo-selection','2098-02-10T04:00:00Z');
    INSERT INTO booking_confirmations(booking_id,option_id,confirmed_by_staff_id,location,confirmed_at,occupancy_starts_at,occupancy_ends_at)
      VALUES('demo-selection','chosen','demo-director','스튜디오','2098-01-01','2098-02-06T14:30:00Z','2098-02-06T18:00:00Z');
    INSERT INTO slots(id,director_id,date,time,shoot_id) VALUES
      ('only-slot','demo-director','2098-02-11','13:00','demo-preparation'),
      ('cancelled-slot','demo-director','2098-02-12','13:00','demo-result');
    UPDATE shoots SET status='cancelled',starts_at='2098-02-12T04:00:00Z',ends_at='2098-02-12T06:00:00Z' WHERE id='demo-result';
    UPDATE shoots SET starts_at='2098-02-15T04:00:00Z',ends_at='2098-02-15T06:00:00Z' WHERE id='demo-payment';
    INSERT INTO booking_staff(booking_id,staff_id,role,assigned_at) VALUES('demo-selection','demo-staff','cs','2098-01-01');
    INSERT INTO booking_staff(booking_id,staff_id,role,assigned_at,released_at)
      VALUES('demo-selection','demo-admin','cs','2098-01-01','2098-01-02');`);
  assert.deepEqual((await myDaysOff(env, director, '2098-01')).bookedDates, ['2098-01-31']);
  assert.deepEqual((await myDaysOff(env, director, '2098-02')).bookedDates, [
    '2098-02-01',
    '2098-02-06',
    '2098-02-07',
    '2098-02-11',
    '2098-02-15',
  ]);
  assert.deepEqual((await myDaysOff(env, staff, '2098-02')).bookedDates, [
    '2098-02-06',
    '2098-02-07',
  ]);
  assert.deepEqual((await myDaysOff(env, admin, '2098-02')).bookedDates, []);
  for (const [actor, date] of [
    [director, '2098-02-01'],
    [staff, '2098-02-07'],
  ] as const) {
    await assert.rejects(setMyDayOff(env, actor, date, { unavailable: true }), {
      code: 'DAY_OCCUPIED',
    });
  }
  db.prepare(
    "INSERT INTO director_days_off(director_id,date) VALUES('demo-staff','2098-02-07')",
  ).run();
  const cleared = await setMyDayOff(env, staff, '2098-02-07', { unavailable: false });
  assert.deepEqual(cleared.dates, []);
  assert.deepEqual(cleared.bookedDates, ['2098-02-06', '2098-02-07']);
  db.prepare("UPDATE payments SET held_until='2000-01-01' WHERE shoot_id='demo-payment'").run();
  const expiredDay = '2098-02-15';
  assert.ok(!(await myDaysOff(env, director, '2098-02')).bookedDates.includes(expiredDay));
  assert.deepEqual((await setMyDayOff(env, director, expiredDay, { unavailable: true })).dates, [
    expiredDay,
  ]);
});
