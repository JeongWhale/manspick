// 공개 직원이 운영 저장소 안에서 가상 예약·파일만 조회하고 역할별로 저장하는지 검사합니다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type {
  BookingResultDTO,
  CustomerListPageDTO,
  SessionDTO,
  ShootDetail,
  ShootListPageDTO,
  StaffAccountDTO,
  StaffDaysOffDTO,
} from '@manspick/contracts';
import { datePlusDays, koreaDate } from '@manspick/domain';
import { staffDemoSql, staffDemoStorage } from '../apps/server/src/database/staff-demo-storage.ts';
import { setup } from './helpers/booking-db.ts';
import { handleRequest } from './helpers/server.ts';

test('shared database keeps reads, writes, nested queries and table qualifiers inside the demo', () => {
  const { db } = setup();
  try {
    db.exec('CREATE TABLE live_only(id); INSERT INTO live_only VALUES(1)');
    db.exec(
      'CREATE TABLE staff_demo_practice(id PRIMARY KEY, value); CREATE TABLE practice(id PRIMARY KEY, value)',
    );
    const queries = [
      "INSERT INTO practice(id,value) VALUES(1,'FROM practice')",
      "INSERT INTO practice(id,value) VALUES(1,'ok') ON CONFLICT(id) DO UPDATE SET value=excluded.value",
      "UPDATE practice SET value='changed' WHERE practice.id IN (SELECT id FROM practice)",
    ];
    for (const query of queries) db.prepare(staffDemoSql(query)).run();
    const query = `WITH a(n) AS (SELECT id FROM practice), b AS (SELECT * FROM a)
      SELECT practice.value FROM practice, b WHERE b.n=practice.id`;
    assert.equal(db.prepare(staffDemoSql(query)).get()?.value, 'changed');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM practice').get()?.n, 0);
    assert.throws(
      () => db.prepare(staffDemoSql('SELECT * FROM live_only')),
      /no such table: staff_demo_live_only/,
    );
    assert.throws(() => staffDemoSql('SELECT * FROM main.practice'));
    assert.throws(() => staffDemoSql('SELECT 1; SELECT * FROM practice'));
  } finally {
    db.close();
  }
});

test('public staff use the role workflows and share only synthetic data in the production D1', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const origin = 'https://admin.example.invalid';
  env.STAFF_APP_ORIGIN = origin;
  env.STAFF_FIXTURE_LOGIN = 'true';
  db.exec(
    readFileSync(
      new URL('../infra/fixtures/production-staff-accounts.sql', import.meta.url),
      'utf8',
    ),
  );
  const request = (path: string, cookie = '', method = 'GET', body?: object) =>
    handleRequest(
      new Request(origin + '/api/' + path, {
        method,
        headers: {
          Cookie: cookie,
          Origin: origin,
          'X-Manspick-Surface': 'admin',
          'Content-Type': 'application/json',
          'Idempotency-Key': 'sample-booking-note-123',
        },
        body: body && JSON.stringify(body),
      }),
      env,
    );
  async function data<T>(response: Response): Promise<T> {
    assert.ok(response.ok, response.status + ' ' + (await response.clone().text()));
    return ((await response.json()) as { data: T }).data;
  }
  assert.equal(
    (await data<{ staffWorkspace?: string }>(await request('auth/staff/options'))).staffWorkspace,
    'demo',
  );
  async function login(username: string, password: string) {
    const login = await request('auth/staff/login', '', 'POST', { username, password });
    const result = await data<SessionDTO>(login);
    assert.equal(result.staffWorkspace, 'demo');
    assert.equal(result.fixture, undefined);
    const cookie = login.headers.get('Set-Cookie')!.split(';')[0]!;
    assert.deepEqual(await data(await request('session', cookie)), result);
    return cookie;
  }
  const ceo = await login('ceo', 'ceo');
  const staff = await login('staff', 'staff');
  const director = await login('director', 'director');
  const schedulePath = 'shoots?mine=true&group=all';
  const schedule = await data<ShootListPageDTO>(
    await request(schedulePath + '&limit=25', director),
  );
  assert.ok(schedule.shoots.length >= 2);
  assert.ok(schedule.shoots.every((shoot) => shoot.schedulePriority));
  const firstPage = await data<ShootListPageDTO>(
    await request(schedulePath + '&limit=1', director),
  );
  assert.ok(firstPage.nextCursor);
  const secondPage = await data<ShootListPageDTO>(
    await request(
      schedulePath + '&limit=1&cursor=' + encodeURIComponent(firstPage.nextCursor),
      director,
    ),
  );
  assert.deepEqual(
    [...firstPage.shoots, ...secondPage.shoots].map(({ id }) => id),
    schedule.shoots.slice(0, 2).map(({ id }) => id),
  );
  db.prepare("UPDATE customers SET name='실제 영역 테스트' WHERE id='demo-customer-2'").run();
  db.exec(`INSERT INTO customer_social_accounts(id,customer_id,provider,provider_subject)
    VALUES('production-member','demo-customer-2','google','production-member')`);
  const directory = await data<CustomerListPageDTO>(
    await request('customers?includePackages=true&limit=200', staff),
  );
  const demoCustomers = db.prepare('SELECT id,name FROM staff_demo_customers').all();
  const demoNames = new Map(demoCustomers.map((c) => [c.id, c.name]));
  assert.ok(directory.customers.length > 0);
  assert.ok(directory.packages?.length);
  for (const customer of directory.customers) {
    assert.equal(customer.name, demoNames.get(customer.id));
    assert.equal(customer.joinedAt, null);
  }
  assert.deepEqual(
    await data(await request('customers?q=' + encodeURIComponent('실제 영역 테스트'), staff)),
    { customers: [] },
  );
  for (const [cookie, paths] of [
    [ceo, ['settings', 'settings/history', 'analytics/metrics', 'staff', 'shoots/board']],
    [
      staff,
      [
        'templates',
        'schedule?week=2026-11-30',
        'followups',
        'catalog',
        'customers?q=1002&packageId=hybrid&includePackages=true',
        'shoots?q=1002&packageId=hybrid&limit=20&includePackages=true&distinctCustomers=true',
        'notifications',
        'shoots/demo-preparation',
        'shoots/demo-preparation/assignment-options',
      ],
    ],
    [
      director,
      [
        'shoots?group=today',
        'shoots/demo-preparation',
        'shoots/demo-preparation/messages',
        'staff/inbox',
      ],
    ],
  ] as const) {
    for (const path of paths) {
      const result = await data(await request(path, cookie));
      assert.doesNotMatch(JSON.stringify(result), /실제 영역 테스트/, path);
    }
  }
  for (const cookie of [staff, director]) {
    for (const path of [
      'staff',
      'analytics/metrics',
      'settings/history',
      'shoots/board',
      'shoots/demo-board-03',
    ]) {
      assert.equal((await request(path, cookie)).status, 200, path);
    }
  }
  const sampleBooking = await data<BookingResultDTO>(
    await request('staff/bookings', staff, 'POST', {
      name: '체험 수동 접수',
      phone: '01000009767',
      packageId: 'one',
      addons: [],
      timeOptions: [{ date: datePlusDays(koreaDate(new Date()), 18), time: '13:00' }],
      paymentChannel: 'smartstore',
      platformNickname: '가상 접수',
      privacyConsent: true,
      serviceNotificationConsent: true,
    }),
  );
  assert.equal(sampleBooking.accepted, true);
  assert.ok(db.prepare('SELECT id FROM staff_demo_customers WHERE phone=?').get('01000009767'));
  assert.equal(db.prepare('SELECT id FROM customers WHERE phone=?').get('01000009767'), undefined);
  const confirmation = await data<ShootDetail>(
    await request('bookings/demo-board-01/confirmation', director, 'PUT', {
      optionId: 'demo-board-01-option',
      location: '체험 스튜디오',
      previousConfirmedAt: null,
    }),
  );
  assert.equal(confirmation.confirmedSchedule?.location, '체험 스튜디오');
  assert.equal(
    (await data<ShootDetail>(await request('shoots/demo-board-01', ceo))).confirmedSchedule
      ?.location,
    '체험 스튜디오',
  );
  await data(
    await request('bookings/demo-preparation/notes', director, 'POST', { text: '체험 메모' }),
  );
  assert.match(
    JSON.stringify(await data(await request('shoots/demo-preparation', staff))),
    /체험 메모/,
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notes WHERE text=?').get('체험 메모')?.n, 0);
  const created = await data<StaffAccountDTO>(
    await request('staff', ceo, 'POST', {
      name: '가상 직원',
      email: 'other@example.invalid',
      username: 'sample-viewer',
      password: 'test-viewer-password',
      role: 'staff',
    }),
  );
  assert.equal(created.role, 'staff');
  assert.equal(db.prepare('SELECT id FROM staff WHERE username=?').get('sample-viewer'), undefined);
  assert.equal(
    (await data<StaffAccountDTO[]>(await request('staff', ceo))).filter((a) => a.fixedDemoLogin)
      .length,
    3,
  );
  db.exec(`UPDATE shoots SET starts_at='2098-05-07T04:00:00Z',ends_at='2098-05-07T06:00:00Z' WHERE id='demo-preparation';
    UPDATE staff_demo_shoots SET starts_at='2098-05-08T04:00:00Z',ends_at='2098-05-08T06:00:00Z' WHERE id='demo-preparation';`);
  await data(await request('me/days-off/2098-05-07', director, 'PUT', { unavailable: true }));
  assert.deepEqual(
    await data<StaffDaysOffDTO>(await request('me/days-off?month=2098-05', director)),
    { month: '2098-05', dates: ['2098-05-07'], bookedDates: ['2098-05-08'] },
  );
  assert.equal(
    (await request('me/days-off/2098-05-08', director, 'PUT', { unavailable: true })).status,
    409,
  );
  assert.equal(
    db.prepare("SELECT 1 FROM director_days_off WHERE date='2098-05-07'").get(),
    undefined,
  );
  const { BUCKET } = staffDemoStorage(env);
  const sample = new Uint8Array(700_001).fill(33);
  await BUCKET.put('only-demo', sample.buffer, { httpMetadata: { contentType: 'image/png' } });
  const file = await BUCKET.get('only-demo');
  assert.deepEqual(new Uint8Array(await new Response(file!.body).arrayBuffer()), sample);
  await BUCKET.delete('only-demo');
  assert.equal(await BUCKET.get('only-demo'), null);
  await data(await request('auth/logout', ceo, 'POST', {}));
  assert.equal((await request('session', ceo)).status, 401);
});
