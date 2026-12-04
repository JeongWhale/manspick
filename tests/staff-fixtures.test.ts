// 운영 Nest 라우터에서 체험 직원·정상 직원 전환과 조회 범위, 쓰기 차단을 확인합니다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type {
  CustomerListPageDTO,
  SessionDTO,
  ShootBoardDTO,
  ShootListPageDTO,
  StaffAccountDTO,
} from '@manspick/contracts';
import { hashStaffPassword } from '../apps/server/src/security/crypto.ts';
import { staffFixturesReady } from '../apps/server/src/security/staff-fixtures.ts';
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

async function data<T>(response: Response) {
  assert.equal(response.status, 200, await response.clone().text());
  return ((await response.json()) as { data: T }).data;
}

test('disabled, unconfigured, and old-schema deployments preserve ordinary staff login', async () => {
  const { db, env } = setup();
  db.exec('DROP TABLE staff_demo_workspace');
  env.STAFF_APP_ORIGIN = origin;
  const request = (path: string, payload?: object, cookie?: string) =>
    handleRequest(
      new Request(origin + '/api/' + path, {
        method: payload ? 'POST' : 'GET',
        headers: {
          Origin: origin,
          'X-Manspick-Surface': 'admin',
          ...(cookie && { Cookie: cookie }),
        },
        ...(payload && { body: JSON.stringify(payload) }),
      }),
      env,
    );
  const options = async () =>
    (await data<{ fixtureAccounts?: true }>(await request('auth/staff/options'))).fixtureAccounts;
  const login = (password: string) => request('auth/staff/login', { username: 'ceo', password });
  const scopeHeaders = { 'X-Manspick-Surface': 'admin' };
  assert.equal(
    await staffFixturesReady(new Request(origin, { headers: scopeHeaders }), {
      ...env,
      DB: {
        prepare() {
          throw new Error('disabled fixtures queried D1');
        },
      } as unknown as D1Database,
    }),
    false,
  );
  db.exec(staffSeed);
  assert.equal(await options(), undefined);
  assert.equal((await login('ceo')).status, 401);
  // 가입 시점이 다른 운영 직원이 같은 아이디를 쓰더라도 각 비밀번호는 각 저장소에서만 검증됩니다.
  db.prepare("UPDATE staff SET username='ceo',password_hash=? WHERE id='demo-admin'").run(
    await hashStaffPassword('individual-password'),
  );
  env.STAFF_FIXTURE_LOGIN = 'true';
  const actual = await data<SessionDTO>(await login('individual-password'));
  assert.equal(actual.actor.id, 'demo-admin');
  assert.equal(actual.fixture, undefined);
  assert.equal((await data<SessionDTO>(await login('ceo'))).fixture, true);
  assert.equal((await login('wrong-password')).status, 401);
  const config = { ...env, STAFF_APP_ORIGIN: undefined };
  assert.equal(
    await staffFixturesReady(new Request(origin, { headers: scopeHeaders }), config),
    false,
  );
  assert.equal(
    await staffFixturesReady(
      new Request(origin, { headers: { ...scopeHeaders, Origin: 'null' } }),
      env,
    ),
    false,
  );
  assert.equal(
    await staffFixturesReady(new Request(origin, { method: 'POST', headers: scopeHeaders }), env),
    false,
  );
  assert.equal(await staffFixturesReady(new Request(origin, { headers: scopeHeaders }), env), true);
  db.exec("DELETE FROM staff_fixture_accounts WHERE username='director'");
  assert.equal(await options(), undefined);
  assert.equal((await data<SessionDTO>(await login('individual-password'))).actor.id, 'demo-admin');
  assert.equal((await login('ceo')).status, 401);
  db.exec(
    'DROP VIEW staff_fixture_board; DROP TABLE staff_fixture_assignments; DROP VIEW staff_fixture_shoots; DROP TABLE staff_fixture_sessions; DROP TABLE staff_fixture_accounts;',
  );
  assert.equal(await options(), undefined);
  assert.equal((await data<SessionDTO>(await login('individual-password'))).actor.id, 'demo-admin');
  assert.equal((await login('ceo')).status, 401);
  const stale = 'manspick_staff=fixture.' + 'a'.repeat(64);
  assert.equal((await request('session', undefined, stale)).status, 401);
  assert.match((await request('auth/logout', {}, stale)).headers.get('Set-Cookie')!, /Max-Age=0/);
  db.close();
});

test('public passwords of same-named real employees never open production employee sessions', async () => {
  const { db, env } = setup();
  env.STAFF_APP_ORIGIN = origin;
  const people = [
    ['ceo', 'demo-admin', 'ceo'],
    ['staff', 'demo-staff', 'staff'],
    ['director', 'demo-director', 'director'],
  ] as const;
  const login = (username: string, password: string, host = origin, surface?: string) =>
    handleRequest(
      new Request(host + '/api/auth/staff/login', {
        method: 'POST',
        headers: { Origin: host, ...(surface !== undefined && { 'X-Manspick-Surface': surface }) },
        body: JSON.stringify({ username, password }),
      }),
      env,
    );
  const employees = () =>
    db.prepare('SELECT id,username,role,password_hash,auth_version FROM staff ORDER BY id').all();
  for (const [username, id, password] of people)
    db.prepare('UPDATE staff SET username=?,password_hash=? WHERE id=?').run(
      username,
      await hashStaffPassword(password),
      id,
    );
  const before = employees();
  for (const [username, , password] of people)
    assert.equal((await login(username, password, origin, 'admin')).status, 401);
  env.STAFF_FIXTURE_LOGIN = 'true';
  for (const [username, , password] of people)
    assert.equal((await login(username, password, origin, 'admin')).status, 401);
  db.exec(customerSeed);
  db.exec(staffSeed);
  db.exec(staffSeed);
  assert.deepEqual(employees(), before);
  for (const [username, , password] of people) {
    assert.equal((await login(username, password, 'https://other.invalid', 'admin')).status, 401);
    assert.equal((await login(username, password, origin)).status, 401);
    assert.equal((await login(username, password, origin, 'user')).status, 403);
    assert.equal(
      (await data<SessionDTO>(await login(username, password, origin, 'admin'))).staffWorkspace,
      'demo',
    );
  }
  env.STAFF_FIXTURE_LOGIN = 'false';
  for (const [username, , password] of people)
    assert.equal((await login(username, password, origin, 'admin')).status, 401);
  const retiredHash = await hashStaffPassword('dircetor');
  db.prepare("UPDATE staff SET password_hash=? WHERE username='director'").run(retiredHash);
  assert.equal((await login('director', 'dircetor', origin, 'admin')).status, 401);
  env.STAFF_FIXTURE_LOGIN = 'true';
  db.prepare("UPDATE staff_fixture_accounts SET password_hash=? WHERE username='director'").run(
    retiredHash,
  );
  assert.equal((await login('director', 'dircetor', origin, 'admin')).status, 401);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sessions WHERE kind='staff'").get()?.n, 0);
  db.close();
});

test('legacy staff fixtures expose only marked bookings and synthetic staff before the workspace migration', async () => {
  const { env, db } = setup();
  db.exec('DROP TABLE staff_demo_workspace');
  env.STAFF_APP_ORIGIN = origin;
  env.STAFF_FIXTURE_LOGIN = 'true';
  const request = (
    path: string,
    cookie?: string,
    body?: unknown,
    host = origin,
    surface = 'admin',
  ) =>
    handleRequest(
      new Request(host + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { Origin: host, 'X-Manspick-Surface': surface, ...(cookie && { Cookie: cookie }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      }),
      env,
    );
  const login = (username: string, password: string, cookie?: string) =>
    request('auth/staff/login', cookie, { username, password });
  const cookieOf = (response: Response) => response.headers.get('Set-Cookie')!.split(';')[0]!;
  const options = 'auth/staff/options';
  assert.equal(
    (await data<{ fixtureAccounts?: true }>(await request(options))).fixtureAccounts,
    undefined,
  );
  db.exec(customerSeed);
  db.exec(staffSeed);
  assert.equal(
    (await data<{ fixtureAccounts?: true }>(await request(options))).fixtureAccounts,
    true,
  );
  assert.equal(
    (
      await data<{ fixtureAccounts?: true }>(
        await request(options, undefined, undefined, 'https://other.invalid'),
      )
    ).fixtureAccounts,
    undefined,
  );
  assert.equal(
    (
      await data<{ fixtureAccounts?: true }>(
        await request(options, undefined, undefined, origin, 'user'),
      )
    ).fixtureAccounts,
    undefined,
  );
  assert.equal((await login('director', 'dircetor')).status, 401);
  const cookies: string[] = [];
  for (const username of ['ceo', 'staff', 'director']) {
    const response = await login(username, username);
    const session = await data<SessionDTO>(response);
    assert.equal(session.fixture, true);
    assert.equal(session.actor.role, username === 'ceo' ? 'admin' : username);
    const cookie = cookieOf(response);
    cookies.push(cookie);
    assert.deepEqual(await data(await request('session', cookie)), session);
    assert.equal(
      (await request('session', cookie, undefined, 'https://other.invalid')).status,
      401,
    );
    assert.equal((await request('session', cookie, undefined, origin, 'user')).status, 401);
    const list = await data<ShootListPageDTO>(await request('shoots?group=all&q=test', cookie));
    assert.deepEqual(list.shoots.map((s) => s.id).sort(), ['demo-page-prep', 'demo-page-survey']);
    assert.equal(
      list.groupCounts?.preparation,
      list.shoots.filter((s) => s.boardStage === 1 || s.boardStage === 2).length,
    );
    const prep = list.shoots.find((shoot) => shoot.id === 'demo-page-prep')!;
    const directory = await data<CustomerListPageDTO>(
      await request(`customers?q=1002&packageId=${prep.packageId}&includePackages=true`, cookie),
    );
    assert.deepEqual(
      directory.customers.map((c) => [c.id, c.joinedAt, c.shoot?.id]),
      [['demo-page-prep-customer', null, 'demo-page-prep']],
    );
    assert.deepEqual(
      (await data<CustomerListPageDTO>(await request('customers', cookie))).customers.length,
      2,
    );
    const search = await data<ShootListPageDTO>(
      await request(
        `shoots?q=1002&packageId=${prep.packageId}&limit=20&includePackages=true&distinctCustomers=true`,
        cookie,
      ),
    );
    assert.deepEqual(
      search.shoots.map((shoot) => shoot.id),
      [prep.id],
    );
    assert.deepEqual(
      search.packages?.map((option) => option.id).sort(),
      [...new Set(list.shoots.map((shoot) => shoot.packageId))].sort(),
    );
    const board = await request('shoots/board?search=1001', cookie);
    const staff = await request('staff', cookie);
    const result = await data<ShootBoardDTO>(board);
    assert.equal(result.counts.total, 2);
    assert.deepEqual(
      result.shoots.map((s) => s.id),
      ['demo-page-survey'],
    );
    const accounts = await data<StaffAccountDTO[]>(staff);
    assert.deepEqual(
      accounts.map((r) => r.username),
      ['ceo', 'director', 'staff'],
    );
    assert.doesNotMatch(JSON.stringify(accounts), /pbkdf2|demo-admin/);
    for (const path of [
      'uploads',
      'metrics',
      'settings',
      'shoots/demo-payment',
      'shoots/demo-page-prep',
      'shoots/demo-page-prep/messages',
    ])
      assert.equal((await request(path, cookie)).status, 403, path);
    for (const path of [
      'staff',
      'auth/staff/password',
      'shoots/demo-page-prep/actions',
      'auth/staff/request',
    ])
      assert.equal((await request(path, cookie, { value: 'blocked' })).status, 403, path);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE kind='staff'").get()?.n, 0);
  db.exec("UPDATE shoots SET package_snapshot='{}' WHERE id='demo-page-prep'");
  const reduced = await data<ShootBoardDTO>(await request('shoots/board', cookies[0]));
  assert.deepEqual(
    reduced.shoots.map((s) => s.id),
    ['demo-page-survey'],
  );
  db.prepare("UPDATE staff SET username='operator',password_hash=? WHERE id='demo-admin'").run(
    await hashStaffPassword('normal-password'),
  );
  const real = await login('operator', 'normal-password', cookies[0]);
  assert.equal((await data<SessionDTO>(real)).fixture, undefined);
  const realCookie = cookieOf(real);
  assert.ok(
    (await data<ShootBoardDTO>(await request('shoots/board', realCookie))).counts.total > 2,
  );
  const switched = await login('ceo', 'ceo', realCookie);
  const switchedCookie = cookieOf(switched);
  assert.equal((await data<SessionDTO>(await request('session', switchedCookie))).fixture, true);
  const logout = await request('auth/logout', switchedCookie, {});
  assert.match(logout.headers.get('Set-Cookie')!, /Max-Age=0/);
  assert.equal((await request('session', switchedCookie)).status, 401);
  assert.equal((await request('session', switchedCookie.replace('fixture.', ''))).status, 401);
  db.close();
});
