// 운영 직원·슬롯·알림에 쓰지 않고 체험 예약의 배정과 디렉터 확인만 저장하는지 검사합니다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { SessionDTO, ShootListPageDTO, StaffFixtureAssignmentDTO } from '@manspick/contracts';
import { setup } from './helpers/booking-db.ts';
import { handleRequest } from './helpers/server.ts';

const origin = 'https://admin.example.invalid';
const customerSeed = readFileSync(
  new URL('../infra/fixtures/production-customer-pages.sql', import.meta.url),
  'utf8',
);
const staffSeed = readFileSync(
  new URL('../infra/fixtures/production-staff-accounts.sql', import.meta.url),
  'utf8',
);

async function data<T>(response: Response): Promise<T> {
  assert.equal(response.status, 200, await response.clone().text());
  return ((await response.json()) as { data: T }).data;
}

test('before the workspace migration fixture roles can assign and acknowledge only marked bookings', async () => {
  const { env, db } = setup();
  db.exec('DROP TABLE staff_demo_workspace');
  env.STAFF_APP_ORIGIN = origin;
  env.STAFF_FIXTURE_LOGIN = 'true';
  db.exec(customerSeed);
  db.exec(staffSeed);
  const request = (path: string, cookie?: string, method = 'GET', body?: object) =>
    handleRequest(
      new Request(origin + '/api/' + path, {
        method,
        headers: {
          Origin: origin,
          'X-Manspick-Surface': 'admin',
          ...(cookie && { Cookie: cookie }),
        },
        ...(body && { body: JSON.stringify(body) }),
      }),
      env,
    );
  const login = async (username: string, password: string) => {
    const response = await request('auth/staff/login', undefined, 'POST', { username, password });
    assert.ok((await data<SessionDTO>(response)).fixture);
    return response.headers.get('Set-Cookie')!.split(';')[0]!;
  };
  const [ceo, staff, director] = await Promise.all([
    login('ceo', 'ceo'),
    login('staff', 'staff'),
    login('director', 'director'),
  ]);
  const assignment = (
    cookie: string,
    version: number,
    directorId: string | null = 'fixture-director',
    id = 'demo-page-survey',
  ) => request('fixture/assignments/' + id, cookie, 'PUT', { version, directorId });
  const confirm = (cookie: string, version: number, id = 'demo-page-survey') =>
    request('fixture/assignments/' + id + '/confirm', cookie, 'POST', { version });
  const list = async (cookie: string, mine = false) =>
    (await data<ShootListPageDTO>(await request(mine ? 'shoots?mine=true' : 'shoots', cookie)))
      .shoots;
  const operationalState = () =>
    [
      'staff',
      'shoots',
      'bookings',
      'orders',
      'booking_staff',
      'booking_events',
      'staff_notifications',
      'booking_link_notifications',
      'notifications',
      'booking_time_options',
      'booking_confirmations',
      'slots',
      'payments',
    ].map((table) => db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all());
  const before = operationalState();
  assert.deepEqual(
    (await list(director, true)).map((s) => s.id),
    ['demo-page-prep'],
  );
  assert.deepEqual((await list(ceo)).find((s) => s.id === 'demo-page-survey')?.fixtureAssignment, {
    directorId: null,
    confirmedAt: null,
    version: 0,
  });
  assert.equal((await confirm(director, 0)).status, 404);
  assert.equal((await confirm(ceo, 0)).status, 403);
  assert.equal((await assignment(ceo, 0, 'demo-director')).status, 400);
  assert.equal((await assignment(ceo, 0, 'fixture-director', 'demo-payment')).status, 404);
  const assigned = await data<StaffFixtureAssignmentDTO>(await assignment(director, 0));
  assert.deepEqual(assigned, { directorId: 'fixture-director', confirmedAt: null, version: 1 });
  assert.deepEqual(await data(await assignment(staff, 0)), assigned);
  assert.deepEqual(
    (await list(director)).find((s) => s.id === 'demo-page-survey')?.fixtureAssignment,
    assigned,
  );
  const confirmed = await data<StaffFixtureAssignmentDTO>(await confirm(director, 1));
  assert.ok(confirmed.confirmedAt);
  assert.equal(confirmed.version, 2);
  assert.deepEqual(await data(await confirm(director, 1)), confirmed);
  assert.deepEqual(
    (await list(staff)).find((s) => s.id === 'demo-page-survey')?.fixtureAssignment,
    confirmed,
  );
  assert.equal((await assignment(staff, 1, null)).status, 409);
  db.exec(customerSeed);
  db.exec(staffSeed);
  assert.deepEqual(
    (await list(ceo)).find((s) => s.id === 'demo-page-survey')?.fixtureAssignment,
    confirmed,
  );
  assert.deepEqual(await data(await assignment(staff, 2, null)), {
    directorId: null,
    confirmedAt: null,
    version: 3,
  });
  assert.deepEqual(
    (await list(director, true)).map((s) => s.id),
    ['demo-page-prep'],
  );
  assert.equal((await assignment(staff, 0)).status, 409);
  // 두 요청이 같은 버전에서 다른 변경을 시도하면 하나만 반영됩니다.
  const race = await Promise.all([
    confirm(director, 1, 'demo-page-prep'),
    assignment(ceo, 1, null, 'demo-page-prep'),
  ]);
  assert.equal(race.filter((r) => r.status === 200).length, 1);
  assert.ok(race.some((r) => r.status === 404 || r.status === 409));
  assert.equal(
    (await list(ceo)).find((s) => s.id === 'demo-page-prep')?.fixtureAssignment?.version,
    2,
  );
  assert.deepEqual(operationalState(), before);
  db.exec("UPDATE shoots SET package_snapshot='{}' WHERE id='demo-page-survey'");
  assert.equal((await assignment(ceo, 3)).status, 404);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();
});
