// 로컬 저장소로 API의 업무 규칙과 HTTP 응답·인증·권한 계약을 함께 확인합니다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bookedShootId, confirmEarliestOption } from './helpers/booking-db.ts';
import { LocalD1, type LocalStatement } from './helpers/local-d1.ts';
import test from 'node:test';
import {
  assertTransition,
  DEFAULT_OPERATIONS_POLICY,
  requiredSlots,
  STATUS_DEFINITIONS,
} from '../packages/domain/src/index.ts';
import { handleRequest, testWorker } from './helpers/server.ts';
import { operationsMetrics } from '../apps/server/src/analytics/analytics.ts';
import { publicTestWorker } from '../apps/server/src/runtime/public-test.ts';
import type { Env } from '../apps/server/src/runtime/env.ts';
import { hash, hashStaffPassword } from '../apps/server/src/security/crypto.ts';
import { retryStaffNotifications } from '../apps/server/src/notifications/staff-kakao.ts';
import type {
  BookingResultDTO,
  OperationsSettingsDTO,
  ScheduleDTO,
  SessionDTO,
  ShootDetail,
  SettingsHistoryEntryDTO,
  StaffAccountDTO,
  StaffLoginOptionsDTO,
} from '@manspick/contracts';

test('staff roles manage accounts, revoke credentials and write audit history', async () => {
  const { api, db } = setup();
  const admin = await ceoLogin(api, db);
  const staff = await login(api, 'staff');
  db.database.exec("UPDATE sessions SET token_version=NULL WHERE staff_id='demo-staff'");
  assert.equal((await api('/api/session', { cookie: staff })).status, 200);
  assert.equal((await setup().api('/api/session', { cookie: staff })).status, 401);
  const accounts = (cookie?: string) => api('/api/staff', { cookie });
  const write = (path: string, body: unknown, cookie = admin) =>
    api(`/api/staff${path}`, { method: 'POST', body, cookie });
  await expectError(await accounts(), 401, 'UNAUTHENTICATED');
  assert.equal((await accounts(staff)).status, 200);
  const director = await login(api, 'director');
  assert.equal((await accounts(director)).status, 200);
  assert.equal(
    (await write('/demo-admin', { role: 'staff', active: false, version: 0 }, director)).status,
    409,
  );
  await expectError(
    await write('/demo-admin/revoke-sessions', { version: 0 }, director),
    409,
    'CEO_ACCOUNT_PROTECTED',
  );
  const credentials = { username: 'employee', password: 'new-password' };
  const created = await write(
    '',
    {
      name: ' 새 직원 ',
      email: 'NEW@example.test ',
      role: 'staff',
      ...credentials,
    },
    director,
  );
  assert.equal(created.status, 201);
  const { data: newStaff } = (await created.json()) as { data: StaffAccountDTO };
  assert.deepEqual(newStaff, {
    id: newStaff.id,
    isCeo: false,
    username: 'employee',
    name: '새 직원',
    email: 'new@example.test',
    role: 'staff',
    active: true,
    version: 0,
    phoneMasked: null,
  });
  assert.equal(
    (await write('', { name: '중복', email: 'NEW@example.test', role: 'staff', ...credentials }))
      .status,
    409,
  );
  assert.equal((await write('', { name: '오류', email: 'bad', role: 'owner' })).status, 400);
  assert.equal(
    (await write('/demo-admin', { role: 'staff', active: false, version: 0 })).status,
    409,
  );

  db.database
    .prepare('INSERT INTO staff_login_tokens(token_hash,staff_id,expires_at) VALUES(?,?,?)')
    .run('pending-link', 'demo-staff', '2999-01-01T00:00:00.000Z');
  const deactivate = { role: 'staff', active: false, version: 0 };
  const results = await Promise.all([
    write('/demo-staff', deactivate),
    write('/demo-staff', deactivate),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
  assert.equal(db.database.prepare('SELECT COUNT(*) AS n FROM staff_login_tokens').get()?.n, 0);
  assert.equal((await api('/api/session', { cookie: staff })).status, 401);
  const reactivated = await write('/demo-staff', { role: 'staff', active: true, version: 1 });
  assert.equal(reactivated.status, 200);
  assert.equal((await api('/api/session', { cookie: staff })).status, 401);
  const nextSession = await login(api, 'staff');
  assert.equal((await write('/demo-staff/revoke-sessions', { version: 2 })).status, 200);
  assert.equal((await api('/api/session', { cookie: nextSession })).status, 401);

  const directory = (await (await accounts(admin)).json()) as { data: StaffAccountDTO[] };
  assert.equal(directory.data.find((account) => account.id === 'demo-staff')?.version, 3);
  const history = await api('/api/settings/history', { cookie: admin });
  const { data } = (await history.json()) as { data: { items: SettingsHistoryEntryDTO[] } };
  const changes = data.items.filter((item) => item.settingKey === 'staff:demo-staff');
  assert.deepEqual(changes.map((item) => item.action).sort(), [
    'revoke_sessions',
    'update',
    'update',
  ]);
  assert.ok(changes.every((item) => item.actorName === '데모 대표'));
  assert.ok(changes.every((item) => item.targetName === '데모 운영 담당'));
  assert.ok(!JSON.stringify(changes).includes('@'));
});

test('failed staff audit rolls back the account change and keeps its session valid', async () => {
  const { api, db } = setup();
  const admin = await ceoLogin(api, db);
  const staff = await login(api, 'staff');
  db.database.exec(`CREATE TRIGGER fail_staff_audit BEFORE INSERT ON audit_events
    WHEN NEW.target_type='staff' BEGIN SELECT RAISE(ABORT,'AUDIT_FAILURE'); END`);
  const result = await api('/api/staff/demo-staff', {
    method: 'POST',
    cookie: admin,
    body: { role: 'director', active: false, version: 0 },
  });
  assert.equal(result.status, 500);
  const session = await api('/api/session', { cookie: staff });
  assert.equal(session.status, 200);
  assert.equal(((await session.json()) as { data: SessionDTO }).data.actor.role, 'staff');
  assert.equal(
    db.database.prepare("SELECT auth_version FROM staff WHERE id='demo-staff'").get()?.auth_version,
    0,
  );
  assert.equal(db.database.prepare('SELECT COUNT(*) AS n FROM audit_events').get()?.n, 0);
});

test('revoking an administrator session also blocks its pending account mutation', async () => {
  const { api, env, db } = setup();
  const admin = await ceoLogin(api, db);
  const otherSession = await ceoLogin(api, db);
  let signalRead: () => void = () => {};
  let resume: () => void = () => {};
  const reading = new Promise<void>((resolve) => {
    signalRead = resolve;
  });
  const ready = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        signalRead();
        await ready;
        controller.enqueue(
          new TextEncoder().encode(
            JSON.stringify({
              name: '새 직원',
              email: 'delayed@example.test',
              role: 'staff',
              username: 'delayed',
              password: 'new-password',
            }),
          ),
        );
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  const input: RequestInit & { duplex: 'half' } = {
    method: 'POST',
    headers: { Cookie: admin, Origin: 'http://localhost:3002', 'Content-Type': 'application/json' },
    body,
    duplex: 'half',
  };
  const pending = handleRequest(new Request('http://localhost:8787/api/staff', input), env);
  await reading;
  try {
    assert.equal(
      (
        await api('/api/staff/demo-admin/revoke-sessions', {
          method: 'POST',
          body: { version: 0 },
          cookie: otherSession,
        })
      ).status,
      200,
    );
  } finally {
    resume();
  }
  await expectError(await pending, 409, 'CONFLICT');
});

test('local admin login hints show only active test accounts with their configured test usernames', async () => {
  const { api, db } = setup();
  await ceoLogin(api, db);
  db.database.exec(`
    UPDATE staff SET username='private-login',password_hash='configured' WHERE id='demo-director';
    UPDATE staff SET username='staff',password_hash='configured',active=0 WHERE id='demo-staff';
  `);
  const path = '/api/auth/staff/options';
  const options = async (surface: string) => {
    const response = await api(path, { surface });
    assert.equal(response.status, 200);
    return ((await response.json()) as { data: StaffLoginOptionsDTO }).data;
  };
  assert.deepEqual((await options('admin')).localTestAccounts, [
    { name: '데모 대표', username: 'ceo' },
  ]);
  assert.equal((await options('user')).localTestAccounts, undefined);
});

test('staff email links require an active allowlisted employee and can only be used once', async () => {
  const { env: local, db } = setup('false');
  const sent: { to: string; text: string }[] = [];
  const adminOrigin = 'https://admin.example.test';
  const env: Env = {
    ...local,
    STAFF_APP_ORIGIN: adminOrigin,
    STAFF_EMAIL_DOMAIN: 'manspick.co.kr',
    STAFF_EMAIL_FROM: 'login@manspick.co.kr',
    EMAIL: {
      async send(message) {
        sent.push(message);
      },
    },
  };
  const request = (path: string, body?: unknown, origin = adminOrigin, cookie?: string) =>
    handleRequest(
      new Request(origin + '/api' + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          Origin: origin,
          'X-Manspick-Surface': 'admin',
          ...(cookie ? { Cookie: cookie } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      env,
    );
  assert.deepEqual(await (await request('/auth/staff/options')).json(), {
    data: { demo: false, email: true },
  });
  assert.equal((await request('/demo/session', { role: 'admin' })).status, 404);
  assert.equal(
    (
      await request(
        '/auth/staff/request',
        { email: 'demo-staff@manspick.co.kr' },
        'https://preview.example.test',
      )
    ).status,
    503,
  );
  for (const email of [
    'outsider@manspick.co.kr',
    'demo-staff@fake.manspick.co.kr',
    'DEMO-STAFF@MANSPICK.CO.KR',
  ]) {
    const response = await request('/auth/staff/request', { email });
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), { data: { accepted: true } });
  }
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.to, 'demo-staff@manspick.co.kr');
  assert.ok(sent[0]!.text.includes(adminOrigin + '/#staffToken='));
  const token = sent[0]!.text.match(/staffToken=([a-f\d]{64})/)?.[1];
  assert.ok(token);
  assert.equal(
    db.database
      .prepare('SELECT COUNT(*) AS n FROM staff_login_tokens WHERE token_hash=?')
      .get(token)?.n,
    0,
  );
  const attempts = await Promise.all([
    request('/auth/staff/confirm', { token }),
    request('/auth/staff/confirm', { token }),
  ]);
  assert.deepEqual(attempts.map((response) => response.status).sort(), [200, 401]);
  const cookie = attempts.find((response) => response.ok)?.headers.get('Set-Cookie');
  assert.ok(cookie?.includes('HttpOnly; SameSite=Lax; Secure'));
  const session = (await (await request('/session', undefined, adminOrigin, cookie!)).json()) as {
    data: SessionDTO;
  };
  assert.equal(session.data.actor.role, 'staff');
  await request('/auth/staff/request', { email: sent[0]!.to });
  const secondToken = sent[1]!.text.match(/staffToken=([a-f\d]{64})/)?.[1];
  assert.ok(secondToken);
  db.database
    .prepare('UPDATE staff_login_tokens SET expires_at=?')
    .run(new Date(Date.now() - 1000).toISOString());
  await expectError(
    await request('/auth/staff/confirm', { token: secondToken }),
    401,
    'STAFF_LINK_INVALID',
  );
  await request('/auth/staff/request', { email: sent[0]!.to });
  const thirdToken = sent[2]!.text.match(/staffToken=([a-f\d]{64})/)?.[1];
  assert.ok(thirdToken);
  db.database.exec("UPDATE staff SET active=0 WHERE id='demo-staff'");
  await expectError(
    await request('/auth/staff/confirm', { token: thirdToken }),
    401,
    'STAFF_LINK_INVALID',
  );
  assert.equal((await request('/session', undefined, adminOrigin, cookie!)).status, 401);
});

test('customer page fixtures keep separate verified bookings and preserve survey edits on reseed', async () => {
  const { api, db } = setup();
  const seed = readFileSync(new URL('../infra/seed-customer-pages.sql', import.meta.url), 'utf8');
  db.database.exec(seed);
  const signIn = async (last4: string) => {
    const response = await api('/api/auth/customer/demo', { method: 'POST', body: { last4 } });
    assert.equal(response.status, 200);
    return response.headers.get('Set-Cookie')!.split(';')[0]!;
  };
  const draft = await signIn('1001');
  const prep = await signIn('1002');
  assert.equal((await api('/api/session', { cookie: prep })).status, 200);
  await expectError(
    await api('/api/auth/customer/demo', { method: 'POST', body: { last4: '1003' } }),
    404,
    'DEMO_ACCOUNT_UNAVAILABLE',
  );
  const draftUrl = '/api/shoots/demo-page-survey';
  const prepUrl = '/api/shoots/demo-page-prep';
  const detail = async (path: string, cookie: string) => {
    const result = await api(path, { cookie });
    assert.equal(result.status, 200);
    return ((await result.json()) as { data: ShootDetail }).data;
  };
  const first = await detail(draftUrl, draft);
  assert.equal(first.status, 'survey_pending');
  assert.equal(first.paymentState, 'confirmed');
  assert.equal(first.survey?.submittedAt, null);
  const second = await detail(prepUrl, prep);
  assert.equal(second.status, 'preparing');
  assert.ok(second.survey?.submittedAt);
  assert.ok(second.confirmedSchedule?.location);
  assert.equal((await api(prepUrl, { cookie: draft })).status, 404);
  const saved = await api(draftUrl + '/actions', {
    method: 'POST',
    cookie: draft,
    body: { type: 'save_survey', answers: { occupation: '사진가' }, pageDone: [] },
  });
  assert.equal(saved.status, 200);
  db.database.exec(seed);
  assert.equal((await detail(draftUrl, draft)).survey?.answers.occupation, '사진가');
});

test('test account login only opens the seeded customer on the enabled customer surface', async () => {
  const { env, db } = setup('false');
  db.database.exec(
    readFileSync(new URL('../infra/seed-customer-pages.sql', import.meta.url), 'utf8'),
  );
  const host = 'https://customer-test.example.invalid';
  const request = (surface: string) =>
    new Request(host + '/api/auth/customer/demo', {
      method: 'POST',
      headers: { Origin: host, 'X-Manspick-Surface': surface },
      body: JSON.stringify({ last4: '1001', shootId: 'demo-payment' }),
    });
  await expectError(await handleRequest(request('user'), env), 404, 'NOT_FOUND');
  const worker = publicTestWorker(handleRequest);
  await expectError(await worker.fetch(request('admin'), env), 404, 'NOT_FOUND');
  const success = await worker.fetch(request('user'), env);
  assert.equal(success.status, 200);
  assert.equal(((await success.json()) as { data: SessionDTO }).data.shootId, 'demo-page-survey');
  db.database.exec("UPDATE customers SET phone='01012341001' WHERE id='demo-page-survey-customer'");
  await expectError(await worker.fetch(request('user'), env), 404, 'DEMO_ACCOUNT_UNAVAILABLE');
});

test('production fixture login requires the enabled customer binding and isolates its cookie from real sessions', async () => {
  const { env, db } = setup('false');
  db.database.exec(
    readFileSync(
      new URL('../infra/fixtures/production-customer-pages.sql', import.meta.url),
      'utf8',
    ),
  );
  const origin = 'https://manspick-user.manspick.workers.dev';
  const configured = { ...env, CUSTOMER_APP_ORIGIN: origin, CUSTOMER_FIXTURE_LOGIN: 'true' };
  const fixtureHeaders = {
    Origin: origin,
    'X-Manspick-Surface': 'user',
    'X-Manspick-Customer-Fixture': '1',
  };
  const signIn = (last4 = '1001', headers: HeadersInit = fixtureHeaders, url = origin) =>
    new Request(url + '/api/auth/customer/demo', {
      method: 'POST',
      headers,
      body: JSON.stringify({ last4 }),
    });
  await expectError(await handleRequest(signIn(), env), 404, 'NOT_FOUND');
  for (const surface of ['admin', 'landing']) {
    await expectError(
      await handleRequest(
        signIn('1001', { ...fixtureHeaders, 'X-Manspick-Surface': surface }),
        configured,
      ),
      404,
      'NOT_FOUND',
    );
  }
  await expectError(
    await handleRequest(
      signIn('1001', { Origin: origin, 'X-Manspick-Surface': 'user' }),
      configured,
    ),
    404,
    'NOT_FOUND',
  );
  const foreign = 'https://other-customer.example';
  await expectError(
    await handleRequest(
      signIn('1001', { ...fixtureHeaders, Origin: foreign }, foreign),
      configured,
    ),
    404,
    'NOT_FOUND',
  );
  await expectError(
    await handleRequest(signIn('1003'), configured),
    404,
    'DEMO_ACCOUNT_UNAVAILABLE',
  );
  for (const [last4, id] of [
    ['1001', 'demo-page-survey'],
    ['1002', 'demo-page-prep'],
  ]) {
    const login = await handleRequest(signIn(last4), configured);
    assert.equal(login.status, 200);
    assert.equal(((await login.json()) as { data: SessionDTO }).data.shootId, id);
    const cookie = login.headers.get('Set-Cookie')!.split(';')[0]!;
    const session = (headers: HeadersInit) =>
      handleRequest(new Request(origin + '/api/session', { headers }), configured);
    await expectError(
      await session({ Origin: origin, 'X-Manspick-Surface': 'user', Cookie: cookie }),
      401,
      'UNAUTHENTICATED',
    );
    assert.equal((await session({ ...fixtureHeaders, Cookie: cookie })).status, 200);
    const ordinaryHeaders = { Origin: origin, 'X-Manspick-Surface': 'user' };
    const ordinaryLogin = await publicTestWorker(handleRequest).fetch(
      signIn(last4, ordinaryHeaders),
      env,
    );
    const ordinaryCookie = ordinaryLogin.headers.get('Set-Cookie')!.split(';')[0]!;
    await expectError(
      await session({ ...fixtureHeaders, Cookie: ordinaryCookie }),
      401,
      'UNAUTHENTICATED',
    );
    for (const path of ['/api/shoots/' + id, '/api/bookings/' + id + '/overview']) {
      const details = (headers: HeadersInit) =>
        handleRequest(new Request(origin + path, { headers }), configured);
      const fixtureDetail = await details({ ...fixtureHeaders, Cookie: cookie });
      const normalDetail = await details({ ...ordinaryHeaders, Cookie: ordinaryCookie });
      assert.equal(
        ((await fixtureDetail.json()) as { data: ShootDetail }).data.paymentState,
        'confirmed',
      );
      assert.equal(
        ((await normalDetail.json()) as { data: ShootDetail }).data.paymentState,
        'pending',
      );
    }
    if (last4 === '1001') {
      const save = (headers: HeadersInit) =>
        handleRequest(
          new Request(origin + '/api/shoots/' + id + '/actions', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              type: 'save_survey',
              answers: { occupation: '사진가' },
              pageDone: [],
            }),
          }),
          configured,
        );
      await expectError(
        await save({ ...ordinaryHeaders, Cookie: ordinaryCookie }),
        409,
        'SURVEY_CLOSED',
      );
      assert.equal((await save({ ...fixtureHeaders, Cookie: cookie })).status, 200);
    }
    await handleRequest(
      new Request(origin + '/api/auth/logout', {
        method: 'POST',
        headers: { ...fixtureHeaders, Cookie: cookie },
      }),
      configured,
    );
    await expectError(await session({ ...fixtureHeaders, Cookie: cookie }), 401, 'UNAUTHENTICATED');
  }
  db.database.exec("UPDATE customers SET phone='01012341001' WHERE id='demo-page-survey-customer'");
  await expectError(await handleRequest(signIn(), configured), 404, 'DEMO_ACCOUNT_UNAVAILABLE');
  db.database.exec(
    "UPDATE shoots SET package_snapshot=json_remove(package_snapshot,'$.customerPageFixture') WHERE id='demo-page-prep'",
  );
  await expectError(
    await handleRequest(signIn('1002'), configured),
    404,
    'DEMO_ACCOUNT_UNAVAILABLE',
  );
});

test('operator reissues a customer link and revokes both the old token and active sessions', async () => {
  const { api, db } = setup();
  const director = await login(api, 'director');
  const customer = await customerLogin(api, 'demo-payment-access', '1001');
  const issue = (cookie?: string) =>
    api('/api/auth/customer-link/demo-payment', { method: 'POST', cookie });
  await expectError(await issue(), 401, 'UNAUTHENTICATED');
  await expectError(await issue(customer), 403, 'FORBIDDEN');
  const result = await issue(director);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
  const data = ((await result.json()) as { data: { url: string; recipientPhone: string } }).data;
  assert.equal(data.recipientPhone, '01000001001');
  const url = new URL(data.url);
  assert.equal(url.origin, 'http://localhost:3001');
  const token = url.pathname.split('/').at(-1)!;
  assert.equal(url.pathname, '/user/' + token);
  assert.match(token, /^[A-Za-z0-9]{10}$/);
  await expectError(await api('/api/session', { cookie: customer }), 401, 'UNAUTHENTICATED');
  await expectError(
    await api('/api/auth/customer', {
      method: 'POST',
      body: { token: 'demo-payment-access', last4: '1001' },
    }),
    401,
    'AUTH_FAILED',
  );
  const next = await customerLogin(api, token, '1001');
  assert.equal((await api('/api/shoots/demo-payment', { cookie: next })).status, 200);
  assert.equal((await api('/api/shoots/demo-selection', { cookie: next })).status, 404);
  assert.equal(
    db.database.prepare("SELECT token_version FROM shoots WHERE id='demo-payment'").get()
      ?.token_version,
    2,
  );
  assert.equal(
    db.database
      .prepare(
        "SELECT COUNT(*) AS n FROM timeline WHERE shoot_id='demo-payment' AND reason LIKE '고객 접속 링크 발급%'",
      )
      .get()?.n,
    1,
  );
});

test('the removed legacy intake route and a date-only body cannot lock director time', async () => {
  const { api, db } = setup();
  const date = futureBookingDate();
  const { timeOptions, ...input } = bookingInput(date, '11:00', '01000002503');
  const slots = () => db.database.prepare('SELECT COUNT(*) AS n FROM slots').get()?.n;
  const before = slots();
  // 프런트엔드 호출처가 없던 구형 공개 접수 경로는 더 이상 열려 있지 않습니다.
  // 알 수 없는 경로는 세션 확인을 먼저 하므로 익명 요청은 401, 직원 세션은 404를 받습니다.
  const legacy = (cookie?: string) =>
    api('/api/start', { method: 'POST', cookie, body: { ...input, ...timeOptions[0] } });
  assert.equal((await legacy()).status, 401);
  assert.equal((await legacy(await login(api, 'staff'))).status, 404);
  // 현재 접수 경로도 희망 일시 목록 없이 단일 date·time만 보내면 거절합니다.
  await expectError(
    await api('/api/bookings', { method: 'POST', body: { ...input, ...timeOptions[0] } }),
    400,
    'INVALID_BOOKING',
  );
  assert.equal(slots(), before);
  assert.equal(
    db.database.prepare("SELECT COUNT(*) AS n FROM customers WHERE phone='01000002503'").get()?.n,
    0,
  );
});

test('new bookings issue no customer URLs while legacy links remain valid', async () => {
  const { api, db } = setup();
  const created = await api('/api/bookings', {
    method: 'POST',
    body: bookingInput(futureBookingDate(), '11:00', '01000002501'),
  });
  assert.equal(created.status, 201);
  const receipt = await bookingResponse(created);
  assert.equal('localAccess' in receipt, false);
  assert.equal('bookingAccess' in receipt, false);
  const shootId = bookedShootId(db.database, '01000002501');
  assert.equal(
    db.database.prepare('SELECT access_token_hash FROM shoots WHERE id=?').get(shootId)
      ?.access_token_hash,
    'unissued:' + shootId,
  );

  const legacy = 'ab'.repeat(32);
  db.database
    .prepare("UPDATE shoots SET access_token_hash=? WHERE id='demo-payment'")
    .run(await hash(legacy));
  const legacyCookie = await customerLogin(api, legacy, '1001');
  assert.equal((await api('/api/shoots/demo-payment', { cookie: legacyCookie })).status, 200);
});

test('customer link reissue skips existing tokens including its own old token', async (context) => {
  const { api, db } = setup();
  const staff = await login(api, 'staff');
  const oldToken = '0000000000';
  db.database
    .prepare("UPDATE shoots SET access_token_hash=? WHERE id='demo-payment'")
    .run(await hash(oldToken));
  db.database
    .prepare("UPDATE shoots SET access_token_hash=? WHERE id='demo-selection'")
    .run(await hash('1111111111'));
  let attempt = 0;
  const rng = context.mock.method(crypto, 'getRandomValues', (bytes: Uint8Array) => {
    bytes.fill(attempt++);
    return bytes;
  });
  const response = await api('/api/auth/customer-link/demo-payment', {
    method: 'POST',
    cookie: staff,
  });
  rng.mock.restore();
  assert.equal(response.status, 200);
  const token = new URL(((await response.json()) as { data: { url: string } }).data.url).pathname
    .split('/')
    .at(-1)!;
  assert.equal(token, '2222222222');
  assert.equal(attempt, 3);
  await expectError(
    await api('/api/auth/customer', { method: 'POST', body: { token: oldToken, last4: '1001' } }),
    401,
    'AUTH_FAILED',
  );
  assert.equal(
    (await api('/api/shoots/demo-payment', { cookie: await customerLogin(api, token, '1001') }))
      .status,
    200,
  );
});

test('exhausted customer token collisions preserve the old link, session and history', async (context) => {
  const { api, db } = setup();
  const staff = await login(api, 'staff');
  const token = '0000000000';
  db.database
    .prepare("UPDATE shoots SET access_token_hash=? WHERE id='demo-payment'")
    .run(await hash(token));
  const customer = await customerLogin(api, token, '1001');
  const before = db.database
    .prepare("SELECT access_token_hash,version,token_version FROM shoots WHERE id='demo-payment'")
    .get();
  const historyBefore = db.database
    .prepare("SELECT COUNT(*) AS n FROM timeline WHERE shoot_id='demo-payment'")
    .get()?.n;
  const rng = context.mock.method(crypto, 'getRandomValues', (bytes: Uint8Array) => bytes.fill(0));
  await expectError(
    await api('/api/auth/customer-link/demo-payment', { method: 'POST', cookie: staff }),
    503,
    'CUSTOMER_LINK_UNAVAILABLE',
  );
  assert.equal(rng.mock.callCount(), 5);
  rng.mock.restore();
  assert.deepEqual(
    db.database
      .prepare("SELECT access_token_hash,version,token_version FROM shoots WHERE id='demo-payment'")
      .get(),
    before,
  );
  assert.equal(
    db.database.prepare("SELECT COUNT(*) AS n FROM timeline WHERE shoot_id='demo-payment'").get()
      ?.n,
    historyBefore,
  );
  assert.equal((await api('/api/shoots/demo-payment', { cookie: customer })).status, 200);
});

test('a customer token collision during booking rolls back without reporting a sold-out slot', async (context) => {
  const { api, db } = setup();
  const batch = db.batch.bind(db);
  const originalCount = db.database.prepare('SELECT COUNT(*) AS n FROM shoots').get()?.n;
  context.mock.method(db, 'batch', async (statements: LocalStatement[]) => {
    const insert = statements.find((statement) => statement.sql.includes('INSERT INTO shoots('));
    if (insert)
      db.database
        .prepare("UPDATE shoots SET access_token_hash=? WHERE id='demo-payment'")
        .run(insert.values[2]!);
    return batch(statements);
  });
  await expectError(
    await api('/api/bookings', {
      method: 'POST',
      body: bookingInput(futureBookingDate(), '11:00', '01000002502'),
    }),
    503,
    'CUSTOMER_LINK_UNAVAILABLE',
  );
  assert.equal(db.database.prepare('SELECT COUNT(*) AS n FROM shoots').get()?.n, originalCount);
  assert.equal(
    db.database.prepare("SELECT COUNT(*) AS n FROM customers WHERE phone='01000002502'").get()?.n,
    0,
  );
  assert.equal(db.database.prepare('SELECT COUNT(*) AS n FROM mutation_guards').get()?.n, 0);
});

function setup(local = 'true') {
  const db = new LocalD1();
  const objects = new Map<string, ArrayBuffer>();
  const env = {
    DB: db as unknown as D1Database,
    LOCAL_DEMO: local,
    BUCKET: {
      async put(key: string, body: ArrayBuffer) {
        objects.set(key, body);
      },
      async get(key: string) {
        const data = objects.get(key);
        return data ? { body: data } : null;
      },
      async delete(key: string) {
        objects.delete(key);
      },
    } as unknown as R2Bucket,
  } satisfies Env;
  async function api(
    path: string,
    options: {
      method?: string;
      body?: unknown;
      cookie?: string;
      surface?: string;
      origin?: string;
      hostname?: string;
    } = {},
  ) {
    const headers = new Headers({ Origin: options.origin ?? 'http://localhost:3002' });
    if (options.cookie) headers.set('Cookie', options.cookie);
    if (options.surface) headers.set('X-Manspick-Surface', options.surface);
    if (options.body !== undefined) headers.set('Content-Type', 'application/json');
    return handleRequest(
      new Request(`http://${options.hostname ?? 'localhost'}:8787${path}`, {
        method: options.method ?? 'GET',
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      }),
      env,
    );
  }
  return { env, db, api, objects };
}

test('a staff account created in admin receives alimtalk at its own phone without a redeploy', async (t) => {
  const { api, db, env } = setup();
  t.after(() => db.database.close());
  const admin = await ceoLogin(api, db);
  const write = (path: string, body: unknown) =>
    api(`/api/staff${path}`, { method: 'POST', body, cookie: admin });
  await expectError(
    await write('', {
      name: '번호 오류',
      email: 'bad-phone@example.test',
      role: 'staff',
      username: 'badphone',
      password: 'new-password',
      phone: '02-123-4567',
    }),
    400,
    'INVALID_PHONE',
  );
  const created = await write('', {
    name: '신규 직원',
    email: 'fresh@example.test',
    role: 'staff',
    username: 'fresh',
    password: 'new-password',
    phone: '010-2222-3333',
  });
  assert.equal(created.status, 201);
  const { data: account } = (await created.json()) as { data: StaffAccountDTO };
  assert.equal(account.phoneMasked, '010-****-3333');
  const listed = (await (await api('/api/staff', { cookie: admin })).json()) as {
    data: StaffAccountDTO[];
  };
  assert.doesNotMatch(JSON.stringify(listed.data), /01022223333/);

  // 배포 설정은 그대로 두고 새 직원을 배정하면 계정 번호로 발송됩니다. secret의 옛 번호보다 계정 번호가 우선합니다.
  db.database
    .prepare(
      "INSERT INTO booking_staff(booking_id,staff_id,role,assigned_at) VALUES('demo-preparation',?,'cs',?)",
    )
    .run(account.id, new Date().toISOString());
  Object.assign(env, {
    LOCAL_DEMO: 'false',
    STAFF_KAKAO_START_AT: '2025-01-01T00:00:00Z',
    SOLAPI_API_KEY: 'test-key',
    SOLAPI_API_SECRET: 'test-secret',
    SOLAPI_PF_ID: 'KA01PF-test',
    SOLAPI_TEMPLATE_ASSIGNMENT: 'KA01TP-assignment',
    SOLAPI_TEMPLATE_SCHEDULE_CONFIRMED: 'KA01TP-schedule',
    SOLAPI_STAFF_RECIPIENTS: JSON.stringify({ [account.id]: '01099990000' }),
  });
  db.database.exec(
    "UPDATE staff_notifications SET delivery_due_at=NULL WHERE staff_id!='" + account.id + "'",
  );
  const sent: { to: string }[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push(...(await new Request(input, init).json<{ messages: { to: string }[] }>()).messages);
    return Response.json({
      failedMessageList: [],
      groupInfo: { groupId: 'G4V-test', count: { registeredSuccess: 1, registeredFailed: 0 } },
      messageList: [{ messageId: 'M4V-test', statusCode: '2000' }],
    });
  });
  await retryStaffNotifications(env);
  assert.deepEqual(
    sent.map(({ to }) => to),
    ['01022223333'],
  );
  assert.equal(
    db.database
      .prepare("SELECT status FROM staff_notifications WHERE staff_id=? AND kind='assignment'")
      .get(account.id)?.status,
    'sent',
  );
});

test('changing a staff phone keeps sessions, checks the version and audits only the masked number', async (t) => {
  const { api, db } = setup();
  t.after(() => db.database.close());
  const admin = await ceoLogin(api, db);
  const staff = await login(api, 'staff');
  const change = (body: unknown, cookie = admin) =>
    api('/api/staff/demo-staff/phone', { method: 'POST', body, cookie });
  const version = () =>
    Number(
      db.database.prepare("SELECT auth_version AS v FROM staff WHERE id='demo-staff'").get()!.v,
    );
  await expectError(await change({ version: version(), phone: '1234' }), 400, 'INVALID_PHONE');
  await expectError(
    await change({ version: version() + 1, phone: '01012340000' }),
    409,
    'CONFLICT',
  );
  const saved = await change({ version: version(), phone: '010-1234-0000' });
  assert.equal(saved.status, 200);
  assert.equal(
    ((await saved.json()) as { data: StaffAccountDTO }).data.phoneMasked,
    '010-****-0000',
  );
  assert.equal(
    db.database.prepare("SELECT phone FROM staff WHERE id='demo-staff'").get()!.phone,
    '01012340000',
  );
  assert.equal((await api('/api/session', { cookie: staff })).status, 200);
  const cleared = await change({ version: version(), phone: '' });
  assert.equal(((await cleared.json()) as { data: StaffAccountDTO }).data.phoneMasked, null);
  const audits = JSON.stringify(
    db.database
      .prepare("SELECT previous_json,next_json FROM audit_events WHERE action='update_phone'")
      .all(),
  );
  assert.match(audits, /010-\*\*\*\*-0000/);
  assert.doesNotMatch(audits, /01012340000/);
  await expectError(
    await api('/api/staff/demo-admin/phone', {
      method: 'POST',
      body: { version: 0, phone: '01012340000' },
      cookie: staff,
    }),
    409,
    'CEO_ACCOUNT_PROTECTED',
  );
});

test('alimtalk delivery history is served read-only to staff sessions and refused without one', async () => {
  const { api } = setup();
  const staff = await login(api, 'staff');
  const response = await api('/api/notifications/alimtalk-deliveries', { cookie: staff });
  assert.equal(response.status, 200);
  assert.deepEqual(((await response.json()) as { data: unknown }).data, { items: [] });
  assert.equal((await api('/api/notifications/alimtalk-deliveries')).status, 401);
  assert.equal(
    (await api('/api/notifications/alimtalk-deliveries', { cookie: staff, method: 'POST' })).status,
    404,
  );
});

test('settings history is shared across staff roles and preserves saved before and after values', async () => {
  const { api, db } = setup();
  const admin = await login(api, 'admin');
  const staff = await login(api, 'staff');
  assert.equal((await api('/api/settings/history', { cookie: staff })).status, 200);
  db.database
    .prepare(
      "INSERT INTO settings_history(id,actor_id,setting_key,next_json,created_at) VALUES('legacy','demo-admin','template:legacy',?,'2020-01-01 00:00:00')",
    )
    .run(JSON.stringify({ title: '기존 안내' }));
  const value = { ...DEFAULT_OPERATIONS_POLICY, bookingHorizonWeeks: 6 };
  assert.equal(
    (
      await api('/api/settings', {
        cookie: admin,
        method: 'POST',
        body: { type: 'operations_policy', value },
      })
    ).status,
    200,
  );
  const response = await api('/api/settings/history', { cookie: admin });
  assert.equal(response.status, 200);
  const history = ((await response.json()) as { data: { items: SettingsHistoryEntryDTO[] } }).data
    .items;
  assert.equal(history.length, 2);
  assert.equal(history[0].settingKey, 'operations_policy');
  assert.equal(history[0].action, 'update');
  assert.deepEqual(history[0].next, value);
  assert.deepEqual(history[0].previous, DEFAULT_OPERATIONS_POLICY);
  assert.ok(history[0].actorName);
  assert.equal(history[1].settingKey, 'template:legacy');
  assert.deepEqual(history[1].next, { title: '기존 안내' });
  db.database.close();
});

test('operations policy saves validated staff changes and preserves booked deadlines', async () => {
  const { api, db } = setup();
  const admin = await login(api, 'admin');
  const staff = await login(api, 'staff');
  const value = {
    bookingHorizonWeeks: 4,
    slotTimes: ['11:00', '15:00'],
    surveyLeadDays: 5,
    outfitLeadDays: 3,
  };
  const before = db.database
    .prepare('SELECT id,starts_at,survey_due_at,outfit_due_at FROM shoots ORDER BY id')
    .all();
  const save = (policy: unknown, cookie = admin) =>
    api('/api/settings', {
      cookie,
      method: 'POST',
      body: { type: 'operations_policy', value: policy },
    });
  assert.equal((await save({ ...value, slotTimes: ['12:00'] })).status, 400);
  assert.equal(db.database.prepare('SELECT COUNT(*) AS n FROM audit_events').get()?.n, 0);
  const response = await save(value, staff);
  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual(((await response.json()) as { data: { policy: unknown } }).data.policy, value);
  const row = db.database
    .prepare(
      "SELECT previous_json,next_json FROM audit_events WHERE target_type='setting' AND target_id='operations_policy'",
    )
    .get()!;
  assert.deepEqual(JSON.parse(String(row.next_json)), value);
  assert.equal(JSON.parse(String(row.previous_json)).bookingHorizonWeeks, 8);
  assert.deepEqual(
    db.database
      .prepare('SELECT id,starts_at,survey_due_at,outfit_due_at FROM shoots ORDER BY id')
      .all(),
    before,
  );
  db.database.close();
});

test('concurrent operations policy updates cannot silently overwrite each other', async () => {
  const { api, db } = setup();
  const cookie = await login(api, 'admin');
  const originalBatch = db.batch.bind(db);
  let waiting = 0;
  let release: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  // 두 요청이 같은 설정을 읽은 뒤에만 저장하게 해 실제 경합을 재현합니다.
  db.batch = async (statements: LocalStatement[]) => {
    if (
      statements.some(
        (statement) =>
          statement.sql.includes('INSERT INTO audit_events') &&
          statement.values.includes('operations_policy'),
      )
    ) {
      waiting += 1;
      if (waiting === 2) release();
      await ready;
    }
    return originalBatch(statements);
  };

  const value = {
    bookingHorizonWeeks: 8,
    slotTimes: ['11:00', '13:00', '15:00', '17:00'],
    surveyLeadDays: 3,
    outfitLeadDays: 2,
  };
  const responses = await Promise.all(
    [12, 36].map((bookingHorizonWeeks) =>
      api('/api/settings', {
        cookie,
        method: 'POST',
        body: { type: 'operations_policy', value: { ...value, bookingHorizonWeeks } },
      }),
    ),
  );
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
  assert.equal(
    db.database
      .prepare(
        "SELECT COUNT(*) AS n FROM audit_events WHERE target_type='setting' AND target_id='operations_policy'",
      )
      .get()?.n,
    1,
  );
  db.database.close();
});

test('retired workflow commands cannot charge customers or modify booking history', async () => {
  const { api, db } = setup();
  const customer = await customerLogin(api, 'demo-result-access', '1004');
  const staff = await login(api, 'staff');
  const snapshot = () =>
    ['payments', 'requests', 'timeline'].map(
      (table) => db.database.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n,
    );
  const before = snapshot();
  for (const cookie of [customer, staff]) {
    for (const type of [
      'request_deposit',
      'confirm_payment',
      'resolve_request',
      'release_hold',
      'start_selection',
      'submit_selection',
      'request_extra_retouch',
      'request_revision',
      'finish_retouch',
      'review_submit',
      'save_file_link',
    ]) {
      await expectError(
        await api('/api/shoots/demo-result/actions', {
          cookie,
          method: 'POST',
          body: {
            type,
            photoIds: ['demo-result-candidate-photo-1'],
            uploadId: 'demo-result-upload-1',
          },
        }),
        400,
        'UNKNOWN_ACTION',
      );
    }
  }
  assert.deepEqual(snapshot(), before);
  const detail = await api('/api/shoots/demo-result', { cookie: customer });
  const { data } = (await detail.json()) as {
    data: Record<string, unknown>;
  };
  assert.equal('extraRetouchAvailable' in data, false);
  assert.equal('retouchUnitPrice' in data, false);
});

test('preparation confirmations persist per customer and require every configured guide', async () => {
  const { api, db } = setup();
  const staff = await login(api, 'staff');
  const customer = await customerLogin(api, 'demo-preparation-access', '1002');
  const action = (body: unknown, cookie = customer) =>
    api('/api/shoots/demo-preparation/actions', { method: 'POST', cookie, body });
  const preparation = {
    location: {
      area: '테스트 동네',
      meetingPlace: '로컬 테스트 장소',
      mapUrl: null,
      parkingNote: '주차 없음',
      parkingUrl: null,
    },
    hair: null,
    guides: [
      {
        id: 'outfits',
        title: '의상 준비',
        summary: '의상을 준비해주세요',
        body: '로컬 준비 안내',
        readAt: null,
      },
    ],
  };
  await expectError(await action({ type: 'save_preparation', preparation }), 403, 'FORBIDDEN');
  assert.equal((await action({ type: 'save_preparation', preparation }, staff)).status, 200);
  await expectError(await action({ type: 'confirm_preparation' }), 409, 'GUIDES_UNREAD');
  assert.equal((await action({ type: 'mark_preparation_read', guideId: 'outfits' })).status, 200);
  assert.equal((await action({ type: 'confirm_preparation' })).status, 200);
  const detail = (await (
    await api('/api/shoots/demo-preparation', { cookie: customer })
  ).json()) as { data: { preparation: { confirmedAt: string; guides: { readAt: string }[] } } };
  assert.ok(detail.data.preparation.confirmedAt);
  assert.ok(detail.data.preparation.guides[0]?.readAt);
  assert.equal(
    db.database
      .prepare("SELECT COUNT(*) AS n FROM guide_checks WHERE shoot_id='demo-preparation'")
      .get()?.n,
    1,
  );
});

test('field completion requires persisted checks by the assigned director', async () => {
  const { api, db } = setup();
  const director = await login(api, 'director');
  const customer = await customerLogin(api, 'demo-preparation-access', '1002');
  db.database.prepare("UPDATE shoots SET status='shooting' WHERE id='demo-preparation'").run();
  const action = (body: unknown, cookie = director) =>
    api('/api/shoots/demo-preparation/actions', { method: 'POST', cookie, body });
  await expectError(await action({ type: 'complete_field' }, customer), 403, 'FORBIDDEN');
  await expectError(await action({ type: 'complete_field' }), 409, 'FIELD_INCOMPLETE');
  const checks = [
    'arrival',
    'addons',
    'icebreaking',
    'sequence',
    'outfits',
    'shooting',
    'midcheck',
    'closing',
  ];
  assert.equal(
    (
      await action({
        type: 'save_field_checklist',
        checks,
        note: '로컬 확인',
      })
    ).status,
    200,
  );
  assert.equal((await action({ type: 'complete_field' })).status, 200);
  assert.equal(
    db.database.prepare("SELECT status FROM shoots WHERE id='demo-preparation'").get()?.status,
    'shoot_complete',
  );
});

test('manual assignment checks role, reason, eligibility and occupied slots atomically', async () => {
  const { api, db } = setup();
  const staff = await login(api, 'staff');
  const director = await login(api, 'director');
  db.database
    .prepare(
      "INSERT INTO staff(id,name,email,role) VALUES('director-2','로컬 디렉터 2','local2@example.invalid','director')",
    )
    .run();
  db.database.exec("INSERT INTO director_package_skills VALUES('director-2','one')");
  const action = (body: unknown, cookie = staff) =>
    api('/api/shoots/demo-payment/actions', { method: 'POST', cookie, body });
  await expectError(
    await action({ type: 'assign_staff', directorId: 'director-2', reason: '' }),
    400,
    'INVALID_INPUT',
  );
  db.database.exec(
    "INSERT INTO slots(id,director_id,date,time,shoot_id) SELECT 'test-occupied','director-2',date,time,'demo-preparation' FROM slots WHERE shoot_id='demo-payment' LIMIT 1",
  );
  await expectError(
    await action({ type: 'assign_staff', directorId: 'director-2', reason: '중복 시간 검사' }),
    409,
    'ASSIGNMENT_UNAVAILABLE',
  );
  assert.equal(
    db.database.prepare("SELECT director_id FROM shoots WHERE id='demo-payment'").get()
      ?.director_id,
    'demo-director',
  );
  assert.equal(
    db.database.prepare("SELECT director_id FROM slots WHERE shoot_id='demo-payment'").get()
      ?.director_id,
    'demo-director',
  );
  db.database.exec("DELETE FROM slots WHERE id='test-occupied'");
  assert.equal(
    (
      await action(
        { type: 'assign_staff', directorId: 'director-2', reason: '업무 재배정' },
        director,
      )
    ).status,
    200,
  );
  assert.equal(
    db.database.prepare("SELECT director_id FROM shoots WHERE id='demo-payment'").get()
      ?.director_id,
    'director-2',
  );
  assert.equal(
    db.database.prepare("SELECT director_id FROM slots WHERE shoot_id='demo-payment'").get()
      ?.director_id,
    'director-2',
  );
  const schedule = await api('/api/schedule?week=' + new Date().toISOString().slice(0, 10), {
    cookie: staff,
  });
  assert.equal(schedule.status, 200);
});

test('operators retain role-scoped settings and notifications while external delivery links stay retired', async () => {
  const { api, db } = setup();
  const admin = await login(api, 'admin');
  const staff = await login(api, 'staff');
  const customer = await customerLogin(api, 'demo-result-access', '1004');
  const value = { ...DEFAULT_OPERATIONS_POLICY, surveyLeadDays: 4 };
  await expectError(
    await api('/api/settings', {
      method: 'POST',
      cookie: customer,
      body: { type: 'operations_policy', value },
    }),
    403,
    'FORBIDDEN',
  );
  assert.equal(
    (
      await api('/api/settings', {
        method: 'POST',
        cookie: admin,
        body: { type: 'operations_policy', value },
      })
    ).status,
    200,
  );
  const action = (body: unknown) =>
    api('/api/shoots/demo-result/actions', { method: 'POST', cookie: staff, body });
  for (const url of ['javascript:alert(1)', 'https://example.invalid/original']) {
    await expectError(
      await action({ type: 'save_file_link', kind: 'original', label: '원본', url, visible: true }),
      400,
      'UNKNOWN_ACTION',
    );
  }
  const detail = (await (await api('/api/shoots/demo-result', { cookie: customer })).json()) as {
    data: Record<string, unknown>;
  };
  assert.equal('fileLinks' in detail.data, false);
  assert.equal(
    (
      await api('/api/notifications/demo-outbox/complete', {
        method: 'POST',
        cookie: staff,
        body: {},
      })
    ).status,
    200,
  );
  assert.equal(
    db.database.prepare("SELECT state FROM notifications WHERE id='demo-outbox'").get()?.state,
    'manually_confirmed',
  );
});

test('assignment rules validate package and service skills before saving', async () => {
  const { api, db } = setup();
  const admin = await login(api, 'admin');
  const update = (body: unknown) => api('/api/settings', { method: 'POST', cookie: admin, body });
  const skillsFor = () =>
    db.database
      .prepare(
        "SELECT package_id FROM director_package_skills WHERE director_id='demo-director' ORDER BY package_id",
      )
      .all()
      .map((row) => row.package_id);
  const skills = {
    type: 'director_skills',
    directorId: 'demo-director',
    addonIds: ['hair'],
    packageIds: ['hybrid'],
  };
  assert.equal((await update(skills)).status, 200);
  assert.deepEqual(skillsFor(), ['hybrid']);
  await expectError(
    await update({ ...skills, packageIds: ['missing'], addonIds: [] }),
    400,
    'INVALID_PACKAGE',
  );
  assert.equal(
    db.database
      .prepare("SELECT COUNT(*) AS n FROM director_skills WHERE director_id='demo-director'")
      .get()?.n,
    1,
  );
  await expectError(
    await update({ type: 'director_skills', directorId: 'demo-staff', addonIds: ['hair'] }),
    400,
    'INVALID_ASSIGNEE',
  );
  await expectError(
    await update({ type: 'director_skills', directorId: 'demo-director', addonIds: ['missing'] }),
    400,
    'INVALID_ADDONS',
  );
  assert.equal(
    (
      await update({
        type: 'director_skills',
        directorId: 'demo-director',
        addonIds: ['hair', 'rental'],
      })
    ).status,
    200,
  );
  assert.equal(
    db.database
      .prepare("SELECT COUNT(*) AS n FROM director_skills WHERE director_id='demo-director'")
      .get()?.n,
    2,
  );
  assert.deepEqual(skillsFor(), ['hybrid']);
});

test('historical reviews and visible original links remain private for every customer read', async () => {
  const { api, db } = setup();
  const customer = await customerLogin(api, 'demo-result-access', '1004');
  const staff = await login(api, 'staff');
  db.database.exec(`
    INSERT INTO requests(id,shoot_id,type,state,message) VALUES('archived-review','demo-result','review','new','historical proof');
  `);
  for (const cookie of [customer, staff]) {
    const res = await api('/api/shoots/demo-result', { cookie });
    assert.equal(res.status, 200);
    const { data } = (await res.json()) as { data: Record<string, unknown> };
    for (const field of ['fileLinks', 'originals', 'photos', 'selections', 'retouchJobs'])
      assert.equal(field in data, false, field);
    assert.doesNotMatch(JSON.stringify(data), /legacy-private|archived-review/);
  }
  await expectError(
    await api('/api/uploads/demo-original-upload-1/blob', { cookie: customer }),
    404,
    'NOT_FOUND',
  );
  for (const decision of ['complete', 'reject']) {
    await expectError(
      await api('/api/shoots/demo-result/actions', {
        cookie: staff,
        method: 'POST',
        body: {
          type: 'resolve_request',
          requestId: 'archived-review',
          decision,
        },
      }),
      400,
      'UNKNOWN_ACTION',
    );
  }
  assert.equal(
    db.database.prepare("SELECT state FROM requests WHERE id='archived-review'").get()?.state,
    'new',
  );
});

async function ceoLogin(api: ReturnType<typeof setup>['api'], db: LocalD1) {
  db.database
    .prepare(
      "UPDATE staff SET username='ceo',is_ceo=1,password_hash=? WHERE id='demo-admin' AND username IS NULL",
    )
    .run(await hashStaffPassword('ceo'));
  const response = await api('/api/auth/staff/login', {
    method: 'POST',
    body: { username: 'ceo', password: 'ceo' },
  });
  assert.equal(response.status, 200);
  return response.headers.get('Set-Cookie')!.split(';')[0]!;
}

async function login(api: ReturnType<typeof setup>['api'], role: string) {
  const response = await api('/api/demo/session', { method: 'POST', body: { role } });
  assert.equal(response.status, 200);
  return response.headers.get('Set-Cookie')!.split(';')[0]!;
}

test('new booking routes require explicit checkout, record the registering actor and scope survey access', async (t) => {
  const { api, db, env } = setup();
  const receiptsBefore = (await operationsMetrics(env)).confirmedPayments;
  t.after(() => db.database.close());
  const staff = await login(api, 'staff');
  const calendar = await api('/api/availability?packageId=one');
  assert.equal(calendar.status, 200);
  const {
    data: { days },
  } = (await calendar.json()) as {
    data: { days: { date: string; slots: { time: string; available: boolean }[] }[] };
  };
  const timeOptions = days
    .flatMap((day) =>
      day.slots
        .filter((slot) => slot.available)
        .map((slot) => ({ date: day.date, time: slot.time })),
    )
    .slice(0, 2);
  assert.ok(timeOptions.length);
  const input = {
    name: '경로 검증',
    phone: '01074681001',
    packageId: 'one',
    paymentChannel: 'bank',
    timeOptions,
    addons: [],
    privacyConsent: true,
    serviceNotificationConsent: true,
  };
  const post = (path: string, body: unknown, cookie?: string) =>
    api(path, { method: 'POST', body, cookie });
  await expectError(await post('/api/staff/bookings', input), 401, 'UNAUTHENTICATED');
  await expectError(
    await post('/api/bookings', { ...input, paymentChannel: undefined }),
    400,
    'INVALID_BOOKING',
  );
  await expectError(await post('/api/bookings', input), 400, 'INVALID_CHANNEL');
  await expectError(
    await post('/api/bookings', { ...input, paymentChannel: 'unpaid' }),
    400,
    'INVALID_CHANNEL',
  );
  for (const [path, cookie, phone, actor] of [
    ['/api/bookings', undefined, input.phone, 'customer'],
    ['/api/staff/bookings', staff, '01074681002', 'demo-staff'],
  ] as const) {
    const created = await post(
      path,
      {
        ...input,
        ...(cookie
          ? { paymentChannel: 'bank' }
          : { paymentChannel: 'pg', testCheckoutApproved: true, testCheckoutAmountKrw: 95000 }),
        phone,
        registeredBy: { id: 'untrusted' },
      },
      cookie,
    );
    assert.equal(created.status, 201);
    const { data } = (await created.json()) as { data: BookingResultDTO };
    assert.equal(data.accepted, true);
    const shootId = bookedShootId(db.database, phone);
    const receipt = db.database
      .prepare(
        "SELECT s.status,p.state,p.held_until FROM shoots s JOIN payments p ON p.shoot_id=s.id WHERE s.id=? AND p.kind='base'",
      )
      .get(shootId);
    assert.deepEqual(
      { ...receipt },
      { status: 'survey_pending', state: 'confirmed', held_until: null },
    );
    assert.equal(
      db.database.prepare('SELECT actor_id FROM timeline WHERE shoot_id=?').get(shootId)?.actor_id,
      actor,
    );
    const issued = await post('/api/auth/customer-link/' + shootId, {}, staff);
    assert.equal(issued.status, 200);
    const token = new URL(((await issued.json()) as { data: { url: string } }).data.url).pathname
      .split('/')
      .at(-1)!;
    const customer = await customerLogin(api, token, phone.slice(-4));
    const url = `/api/bookings/${shootId}`;
    const home = await api(url + '/overview', { cookie: customer });
    assert.equal(home.status, 200);
    assert.equal('timeline' in ((await home.json()) as { data: object }).data, false);
    assert.equal((await api(url + '/survey', { cookie: customer })).status, 200);
    assert.equal(
      (
        await api(url + '/confirmation', {
          cookie: customer,
          method: 'PUT',
          body: { optionId: 'a', location: 'b' },
        })
      ).status,
      403,
    );
  }
  assert.equal((await operationsMetrics(env)).confirmedPayments, receiptsBefore);
});

async function customerLogin(api: ReturnType<typeof setup>['api'], token: string, last4: string) {
  const response = await api('/api/auth/customer', {
    method: 'POST',
    body: { token, last4 },
    origin: 'http://localhost:3001',
  });
  assert.equal(response.status, 200);
  return response.headers.get('Set-Cookie')!.split(';')[0]!;
}

async function sendPhoto(
  env: Env,
  cookie: string,
  kind: string,
  {
    key,
    name = '사내 사진.jpg',
    bytes = [255, 216, 255],
  }: { key?: string; name?: string; bytes?: number[] } = {},
) {
  const form = new FormData();
  form.set('shootId', 'demo-result');
  form.set('kind', kind);
  form.set('file', new File([new Uint8Array(bytes)], name, { type: 'image/jpeg' }));
  return handleRequest(
    new Request('http://localhost:8787/api/uploads', {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: 'http://localhost:3002',
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: form,
    }),
    env,
  );
}

async function expectError(response: Response, status: number, code: string) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.match(response.headers.get('Content-Type') ?? '', /^application\/json/);
  const result = (await response.json()) as { error: { code: string; message: string } };
  assert.equal(result.error.code, code);
  assert.equal(typeof result.error.message, 'string');
  assert.ok(result.error.message.length > 0);
  return result.error;
}

test('historical extra payments cannot restart a retired workflow', async () => {
  const { api, db } = setup();
  const staff = await login(api, 'staff');
  db.database.exec(
    "INSERT INTO payments(id,shoot_id,kind,channel,amount) VALUES('obsolete-charge','demo-result','extra_retouch','transfer',35000)",
  );
  const res = await api('/api/shoots/demo-result/actions', {
    cookie: staff,
    method: 'POST',
    body: { type: 'confirm_payment', paymentId: 'obsolete-charge' },
  });
  assert.equal(res.ok, false);
  assert.equal(
    db.database.prepare("SELECT state FROM payments WHERE id='obsolete-charge'").get()?.state,
    'pending',
  );
});

test('manual templates filter by persisted conditions and allow staff to access unassigned shoots', async () => {
  const { api, db } = setup();
  const admin = await login(api, 'admin');
  const director = await login(api, 'director');
  const customer = await customerLogin(api, 'demo-preparation-access', '1002');
  const path = '/api/shoots/demo-preparation/messages';
  await expectError(await api(path, { cookie: customer }), 403, 'FORBIDDEN');
  const response = await api(path, { cookie: director });
  assert.equal(response.status, 200);
  const data = (await response.json()) as {
    data: { templates: { key: string; renderedBody: string; sent: boolean }[] };
  };
  const preparation = data.data.templates.find(({ key }) => key === '06-preparation');
  assert.ok(preparation?.renderedBody.includes('박test님'));
  assert.ok(preparation?.renderedBody.includes('의상 2벌'));
  assert.ok(data.data.templates.some(({ key }) => key === 'manual-photo-reminder'));
  const preview = await api(`${path}/manual-photo-welcome/preview`, {
    method: 'POST',
    cookie: director,
    body: { variables: { 인스타그램: '@manspick' } },
  });
  assert.equal(preview.status, 200);
  const { data: previewData } = (await preview.json()) as {
    data: { renderedBody: string; sendUnavailableReason: string | null };
  };
  assert.ok(previewData.renderedBody.includes('@manspick'));
  assert.ok(previewData.sendUnavailableReason);
  await expectError(
    await api(`${path}/manual-photo-welcome/send`, {
      method: 'POST',
      cookie: customer,
      body: { previewToken: 'invalid' },
    }),
    403,
    'FORBIDDEN',
  );
  const complete = () =>
    api(`${path}/06-preparation/complete`, { method: 'POST', cookie: director, body: {} });
  assert.equal((await complete()).status, 200);
  assert.equal((await complete()).status, 200);
  assert.equal(
    db.database
      .prepare(
        "SELECT COUNT(*) AS n FROM notifications WHERE shoot_id='demo-preparation' AND kind='template:06-preparation'",
      )
      .get()?.n,
    1,
  );
  assert.equal(
    (
      await api('/api/templates/06-preparation', {
        method: 'POST',
        cookie: admin,
        body: {
          title: '준비물 · 의상',
          body: '{고객명}님 안내',
          active: true,
          condition: '원 전용',
          rules: { stages: [4], packageIds: ['one'], addonIds: [], roles: ['director'] },
        },
      })
    ).status,
    200,
  );
  const filtered = (await (await api(path, { cookie: director })).json()) as {
    data: { templates: { key: string }[] };
  };
  assert.ok(!filtered.data.templates.some(({ key }) => key === '06-preparation'));
  const history = (await (await api('/api/settings/history', { cookie: admin })).json()) as {
    data: { items: SettingsHistoryEntryDTO[] };
  };
  assert.equal(history.data.items[0]?.settingKey, 'template:06-preparation');
  assert.equal(history.data.items[0]?.action, 'update');
  assert.equal((await complete()).status, 409);
  db.database.exec("UPDATE shoots SET director_id=NULL WHERE id='demo-preparation'");
  assert.equal((await api(path, { cookie: director })).status, 200);
});

test('public reads preserve catalog, status, calendar and one trailing slash contracts', async () => {
  const { api } = setup();
  const health = await api('/api/health/');
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('Cache-Control'), 'no-store');
  assert.equal(health.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.deepEqual(await health.json(), {
    data: { ok: true, storage: 'd1+r2', demo: true, externalMessages: false },
  });
  const catalog = await api('/api/catalog');
  const catalogData = (await catalog.json()) as {
    data: { packages: { id: string }[]; addons: unknown[] };
  };
  assert.equal(catalog.status, 200);
  assert.ok(catalogData.data.packages.some((item) => item.id === 'one'));
  assert.ok(Array.isArray(catalogData.data.addons));
  const statuses = await api('/api/statuses');
  const statusData = (await statuses.json()) as { data: { statuses: unknown[]; stages: unknown } };
  assert.equal(statuses.status, 200);
  assert.equal(statusData.data.statuses.length, STATUS_DEFINITIONS.length);
  assert.ok(statusData.data.stages);
  const calendar = await api('/api/calendar?packageId=one&shopping=true');
  const calendarData = (await calendar.json()) as {
    data: { days: { slots: { time: string; available: boolean }[] }[] };
  };
  assert.equal(calendar.status, 200);
  assert.equal(calendarData.data.days.length, 56);
  assert.equal(calendarData.data.days[0]!.slots[0]!.time, '11:00');
  assert.equal(typeof calendarData.data.days[0]!.slots[0]!.available, 'boolean');
  await expectError(await api('/api/calendar?packageId=missing'), 400, 'INVALID_PACKAGE');
  const demo = await api('/api/demo');
  const demoData = (await demo.json()) as { data: { customers: unknown[] } };
  assert.equal(demo.status, 200);
  assert.equal(demoData.data.customers.length, 4);
  await expectError(await setup('false').api('/api/demo'), 404, 'NOT_FOUND');
});

test('unknown paths and unsupported methods require a session before returning not found', async () => {
  const { api } = setup();
  const admin = await login(api, 'admin');
  for (const [method, path] of [
    ['GET', '/api/missing'],
    ['GET', '/API/health'],
    ['GET', '/api/Health'],
    ['GET', '/api/missing%0A'],
    ['GET', '/api/missing%0D'],
    ['GET', '/api/missing%E2%80%A8'],
    ['GET', '/api/health//'],
    ['POST', '/api/health'],
    ['HEAD', '/api/health'],
    ['HEAD', '/api/shoots/%ZZ'],
    ['OPTIONS', '/api/shoots'],
    ['DELETE', '/api/shoots/demo-result'],
  ]) {
    assert.equal((await api(path!, { method })).status, 401, `anonymous ${method} ${path}`);
    assert.equal(
      (await api(path!, { method, cookie: admin })).status,
      404,
      `staff ${method} ${path}`,
    );
  }
  assert.equal((await api('/api/shoots/demo-result/', { cookie: admin })).status, 200);
});

test('shoot path parameters decode once and malformed escapes stay private errors', async () => {
  const { api } = setup();
  const cookie = await login(api, 'admin');
  assert.equal((await api('/api/shoots/demo%2Dresult', { cookie })).status, 200);
  await expectError(await api('/api/shoots/demo%252Dresult', { cookie }), 404, 'NOT_FOUND');
  await expectError(await api('/api/shoots/%ZZ', { cookie }), 500, 'INTERNAL_ERROR');
});

test('Origin then session checks run before parsing protected request bodies', async () => {
  const { api, env } = setup();
  const admin = await login(api, 'admin');
  const send = (origin: string, cookie = '') =>
    handleRequest(
      new Request('http://localhost:8787/api/shoots/demo-result/actions', {
        method: 'POST',
        headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
        body: '{',
      }),
      env,
    );
  await expectError(await send('https://evil.example'), 403, 'ORIGIN_DENIED');
  await expectError(await send('http://localhost:3002'), 401, 'UNAUTHENTICATED');
  await expectError(await send('http://localhost:3002', admin), 400, 'INVALID_JSON');
});

test('public JSON validation and unexpected failures keep the private error envelope', async (context) => {
  const { env, db, api } = setup();
  const send = (body: string, length?: string) =>
    handleRequest(
      new Request('http://localhost:8787/api/auth/customer', {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:3001',
          'Content-Type': 'application/json',
          ...(length ? { 'Content-Length': length } : {}),
        },
        body,
      }),
      env,
    );
  await expectError(await send('{'), 400, 'INVALID_JSON');
  await expectError(await send('[]'), 400, 'INVALID_JSON');
  await expectError(await send('{}'), 400, 'INVALID_INPUT');
  await expectError(await send('{}', String(128 * 1024 + 1)), 413, 'BODY_TOO_LARGE');
  await expectError(
    await send(JSON.stringify({ extra: 'x'.repeat(128 * 1024) })),
    413,
    'BODY_TOO_LARGE',
  );
  await expectError(
    await send(JSON.stringify({ extra: '가'.repeat(50_000) })),
    413,
    'BODY_TOO_LARGE',
  );
  context.mock.method(db, 'prepare', () => {
    throw new Error('private SQL and storage details');
  });
  const logs = context.mock.method(console, 'error', () => {});
  const response = await api('/api/health');
  const error = await expectError(response, 500, 'INTERNAL_ERROR');
  assert.equal(error.message, '요청을 처리하지 못했습니다. 잠시 후 다시 시도해주세요.');
  assert.ok(!JSON.stringify(error).includes('private SQL'));
  const requestId = response.headers.get('X-Request-Id');
  assert.ok(requestId);
  const diagnostic = String(logs.mock.calls[0]?.arguments[0]);
  assert.deepEqual(JSON.parse(diagnostic), {
    event: 'api_failure',
    requestId,
    method: 'GET',
    status: 500,
    code: 'INTERNAL_ERROR',
  });
});

test('session surface selects the matching cookie and logout clears both sessions', async () => {
  const { api, db } = setup();
  const staffCookie = await login(api, 'staff');
  const customerCookie = await customerLogin(api, 'demo-selection-access', '1003');
  const cookie = `${staffCookie}; ${customerCookie}`;
  const staff = await api('/api/session', { cookie, surface: 'admin' });
  assert.equal(staff.status, 200);
  assert.deepEqual(await staff.json(), {
    data: { actor: { kind: 'staff', id: 'demo-staff', name: '데모 운영 담당', role: 'staff' } },
  });
  const customer = await api('/api/session/', { cookie, surface: 'user' });
  assert.equal(customer.status, 200);
  const customerData = (await customer.json()) as {
    data: { actor: { kind: string; id: string }; shootId: string };
  };
  assert.equal(customerData.data.actor.kind, 'customer');
  assert.equal(customerData.data.actor.id, 'demo-selection');
  assert.equal(customerData.data.shootId, 'demo-selection');
  await expectError(
    await api('/api/session', { cookie: staffCookie, surface: 'user' }),
    401,
    'UNAUTHENTICATED',
  );
  await expectError(
    await api('/api/session', { cookie: customerCookie, surface: 'admin' }),
    401,
    'UNAUTHENTICATED',
  );
  const logout = await api('/api/auth/logout', { method: 'POST', cookie });
  assert.equal(logout.status, 200);
  assert.deepEqual(await logout.json(), { data: { ok: true } });
  const cookies = logout.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.ok(cookies.some((value) => value.startsWith('manspick_staff=;')));
  assert.ok(cookies.some((value) => value.startsWith('manspick_customer=;')));
  for (const value of cookies) assert.match(value, /HttpOnly; SameSite=Lax; Max-Age=0/);
  assert.equal(db.database.prepare('SELECT COUNT(*) AS n FROM sessions').get()?.n, 0);
  await expectError(await api('/api/session', { cookie, surface: 'user' }), 401, 'UNAUTHENTICATED');
});

test('concurrent Nest requests keep storage, authenticated actors and request queries isolated', async () => {
  const first = setup();
  const second = setup();
  const fixtures = [
    {
      ...first,
      role: 'admin',
      staffId: 'demo-admin',
      name: '첫 번째 저장소 관리자',
      search: '1001',
      shootId: 'demo-payment',
    },
    {
      ...second,
      role: 'staff',
      staffId: 'demo-staff',
      name: '두 번째 저장소 운영자',
      search: '1002',
      shootId: 'demo-preparation',
    },
  ] as const;
  try {
    for (const fixture of fixtures)
      fixture.db.database
        .prepare('UPDATE staff SET name=? WHERE id=?')
        .run(fixture.name, fixture.staffId);
    const sessions = await Promise.all(
      fixtures.map(async (fixture) => ({
        ...fixture,
        cookie: await login(fixture.api, fixture.role),
      })),
    );
    await Promise.all(
      Array.from({ length: 8 }, () =>
        sessions.map(async (fixture) => {
          const [session, board, settings] = await Promise.all([
            fixture.api('/api/session', { cookie: fixture.cookie, surface: 'admin' }),
            fixture.api(`/api/shoots/board?search=${fixture.search}`, { cookie: fixture.cookie }),
            fixture.api('/api/settings', { cookie: fixture.cookie }),
          ]);
          assert.equal(session.status, 200);
          assert.deepEqual(((await session.json()) as { data: SessionDTO }).data.actor, {
            kind: 'staff',
            id: fixture.staffId,
            name: fixture.name,
            role: fixture.role,
          });
          assert.equal(board.status, 200);
          const result = (await board.json()) as { data: { shoots: { id: string }[] } };
          assert.deepEqual(
            result.data.shoots.map((shoot) => shoot.id),
            [fixture.shootId],
          );
          assert.equal(settings.status, 200);
        }),
      ).flat(),
    );
  } finally {
    first.db.database.close();
    second.db.database.close();
  }
});

test('notification and settings routes enforce their distinct staff role gates', async () => {
  const { api } = setup();
  const customer = await customerLogin(api, 'demo-selection-access', '1003');
  for (const role of ['admin', 'staff', 'director', 'customer']) {
    const cookie = role === 'customer' ? customer : await login(api, role);
    const notifications = await api('/api/notifications', { cookie });
    if (role !== 'customer') {
      assert.equal(notifications.status, 200);
      const data = (await notifications.json()) as {
        data: { items: unknown[]; externalMessages: boolean };
      };
      assert.equal(data.data.items.length, 1);
      assert.equal(data.data.externalMessages, false);
    } else {
      await expectError(notifications, 403, 'FORBIDDEN');
    }
    const settings = await api('/api/settings', { cookie });
    if (role !== 'customer') {
      assert.equal(settings.status, 200);
      const data = (await settings.json()) as {
        data: { staff: unknown[]; packages: unknown[] } & Record<string, unknown>;
      };
      assert.ok(data.data.staff.length > 0);
      assert.ok(data.data.packages.length > 0);
      // 실행 모드와 외부 발송 여부는 /api/health가 실제 환경 값으로 알려주므로 설정 응답에 고정값을 두지 않습니다.
      assert.equal(Object.hasOwn(data.data, 'mode'), false);
      assert.equal(Object.hasOwn(data.data, 'externalMessages'), false);
    } else {
      await expectError(settings, 403, 'FORBIDDEN');
    }
  }
});

test('customer upload listings require the correct shoot and expose only customer-owned categories and shared references', async () => {
  const { api, db } = setup();
  const customer = await customerLogin(api, 'demo-result-access', '1004');
  const insert = db.database.prepare(
    "INSERT INTO uploads(id,shoot_id,kind,object_key,name,content_type,size,uploaded_by,visible) VALUES(?,'demo-result',?,?,'개인 파일','image/jpeg',1,'demo-director',?)",
  );
  for (const [kind, visible] of [
    ['survey', 0],
    ['outfit', 0],
    ['plan_ref', 0],
    ['plan_ref', 1],
    ['internal_photo', 0],
    ['review', 1],
  ] as const) {
    const id = `read-${kind}-${visible}`;
    insert.run(id, kind, 'demo/' + id, visible);
  }
  await expectError(await api('/api/uploads', { cookie: customer }), 400, 'SHOOT_REQUIRED');
  await expectError(
    await api('/api/uploads?shootId=demo-selection', { cookie: customer }),
    404,
    'NOT_FOUND',
  );
  const own = await api('/api/uploads?shootId=demo-result', { cookie: customer });
  assert.equal(own.status, 200);
  const { data } = (await own.json()) as {
    data: { items: { id: string; url: string; shootId: string; object_key?: string }[] };
  };
  assert.deepEqual(data.items.map((i) => i.id).sort(), [
    'read-outfit-0',
    'read-plan_ref-1',
    'read-survey-0',
  ]);
  for (const item of data.items) {
    assert.equal(item.shootId, 'demo-result');
    assert.equal(item.object_key, undefined);
    assert.equal((await api(item.url, { cookie: customer })).status, 200);
  }
  for (const id of [
    'read-plan_ref-0',
    'read-internal_photo-0',
    'read-review-1',
    'demo-original-upload-1',
    'demo-result-upload-1',
  ]) {
    await expectError(await api(`/api/uploads/${id}/blob`, { cookie: customer }), 404, 'NOT_FOUND');
  }
});

test('canonical state count, skip reasons and shopping/all-day slot policy', () => {
  assert.equal(new Set(STATUS_DEFINITIONS.map(([id]) => id)).size, STATUS_DEFINITIONS.length);
  assert.deepEqual(requiredSlots('one', '11:00', true), ['11:00']);
  assert.deepEqual(requiredSlots('hybrid', '13:00', true), ['13:00', '11:00']);
  assert.deepEqual(requiredSlots('allday', '11:00', false), ['11:00', '13:00', '15:00', '17:00']);
  assert.throws(() => assertTransition('survey_pending', 'delivered', 'staff'), /사유/);
  assert.doesNotThrow(() => assertTransition('preparing', 'delivered', 'director', 'test'));
});

test('local login is fail-closed for disabled flag and non-local host', async () => {
  const disabled = setup('false');
  const response = await disabled.api('/api/demo/session', {
    method: 'POST',
    body: { role: 'admin' },
    origin: 'http://localhost:8787',
  });
  assert.equal(response.status, 404);
  const enabled = setup();
  const remote = await enabled.api('/api/demo/session', {
    method: 'POST',
    body: { role: 'admin' },
    hostname: 'example.com',
    origin: 'http://example.com:8787',
  });
  assert.equal(remote.status, 404);
  assert.equal(
    (await enabled.api('/api/demo/session', { method: 'POST', body: { role: 'owner' } })).status,
    400,
  );
});

test('admin test requests can only open active synthetic staff sessions', async () => {
  const { env, db, api } = setup();
  db.database.exec(
    "INSERT INTO staff(id,name,email,role) VALUES('aaa-admin','가상 운영자','other@example.invalid','admin')",
  );
  const host = 'https://admin-test.example.invalid';

  const remoteLogin = (surface: string, adminTest = true, origin = host) =>
    handleRequest(
      new Request(`${host}/api/demo/session`, {
        method: 'POST',
        headers: { Origin: origin, 'X-Manspick-Surface': surface },
        body: JSON.stringify({ role: 'admin' }),
      }),
      { ...env, LOCAL_DEMO: 'false', ADMIN_TEST: adminTest },
    );

  const local = await api('/api/demo/session', { method: 'POST', body: { role: 'admin' } });
  assert.equal(local.status, 200);
  assert.equal(((await local.json()) as { data: SessionDTO }).data.actor.id, 'demo-admin');
  await expectError(await remoteLogin('admin', false), 404, 'NOT_FOUND');
  await expectError(await remoteLogin('user'), 404, 'NOT_FOUND');
  await expectError(
    await remoteLogin('admin', true, 'https://other.invalid'),
    403,
    'ORIGIN_DENIED',
  );

  const loginResponse = await remoteLogin('admin');
  assert.equal(loginResponse.status, 200);
  const cookie = loginResponse.headers.get('Set-Cookie') ?? '';
  assert.match(cookie, /^manspick_staff=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Lax; Secure$/);
  const { data } = (await loginResponse.json()) as { data: SessionDTO };
  assert.equal(data.actor.id, 'demo-admin');
  assert.equal(data.actor.role, 'admin');
  const session = await handleRequest(
    new Request(`${host}/api/session`, {
      headers: { Cookie: cookie.split(';')[0]!, 'X-Manspick-Surface': 'admin' },
    }),
    { ...env, LOCAL_DEMO: 'false', ADMIN_TEST: true },
  );
  assert.equal(session.status, 200);
  assert.equal(((await session.json()) as { data: SessionDTO }).data.actor.id, 'demo-admin');
  db.database.exec("UPDATE staff SET active=0 WHERE id='demo-admin'");
  await expectError(await remoteLogin('admin'), 403, 'FORBIDDEN');
});

test('the private test Worker accepts the admin proxy without a browser password', async () => {
  const { env } = setup('false');
  const origin = 'https://admin-test.example.invalid';
  const request = (surface: string) =>
    new Request(`${origin}/api/demo/session`, {
      method: 'POST',
      headers: { Origin: origin, 'X-Manspick-Surface': surface },
      body: JSON.stringify({ role: 'admin' }),
    });

  const response = await testWorker.fetch(request('admin'), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('WWW-Authenticate'), null);
  assert.equal(((await response.json()) as { data: SessionDTO }).data.actor.id, 'demo-admin');
  assert.equal((await testWorker.fetch(request('user'), env)).status, 404);
});

test('shared test API connects customer bookings and admin-issued links while isolating surface sessions', async () => {
  const { env, db } = setup('false');
  const customerOrigin = 'https://customer-test.example.invalid';
  const adminOrigin = 'https://admin-test.example.invalid';
  const sharedEnv: Env = {
    ...env,
    CUSTOMER_APP_ORIGIN: customerOrigin,
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'test',
  };
  const worker = publicTestWorker(handleRequest);
  const request = (
    surface: 'user' | 'admin',
    path: string,
    options: { method?: string; body?: unknown; cookie?: string; origin?: string } = {},
  ) => {
    const origin = surface === 'admin' ? adminOrigin : customerOrigin;
    return worker.fetch(
      new Request(`${origin}/api${path}`, {
        method: options.method ?? 'GET',
        headers: {
          Origin: options.origin ?? origin,
          'X-Manspick-Surface': surface,
          ...(options.cookie ? { Cookie: options.cookie } : {}),
          ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      }),
      sharedEnv,
    );
  };
  try {
    const booking = bookingInput(futureBookingDate(), '11:00', '01000002580');
    const booked = await request('user', '/bookings', { method: 'POST', body: booking });
    assert.equal(booked.status, 201, await booked.clone().text());
    const accepted = (await booked.json()) as { data: BookingResultDTO };
    assert.equal(accepted.data.accepted, true);
    assert.equal('localAccess' in accepted.data, false);
    assert.equal('bookingAccess' in accepted.data, false);
    const initialShootId = bookedShootId(db.database, booking.phone);
    const duplicate = await request('user', '/bookings', {
      method: 'POST',
      body: { ...booking, timeOptions: [{ ...booking.timeOptions[0]!, time: '15:00' }] },
    });
    assert.equal(duplicate.status, 201);
    const repeated = ((await duplicate.json()) as { data: BookingResultDTO }).data;
    assert.equal('bookingAccess' in repeated, false);
    assert.equal('localAccess' in repeated, false);

    const login = await request('admin', '/demo/session', {
      method: 'POST',
      body: { role: 'admin' },
    });
    assert.equal(login.status, 200, await login.clone().text());
    const staff = login.headers.get('Set-Cookie')!.split(';')[0]!;
    assert.equal(((await login.json()) as { data: SessionDTO }).data.actor.id, 'demo-admin');
    const list = await request('admin', '/shoots', { cookie: staff });
    assert.equal(list.status, 200);
    const { data } = (await list.json()) as {
      data: { shoots: { id: string; customerName: string }[] };
    };
    const shoot = data.shoots.find((item) => item.customerName === booking.name);
    assert.ok(shoot, 'customer booking must appear in the admin API using the same storage');
    assert.equal(shoot.id, initialShootId);
    assert.equal(
      db.database
        .prepare("SELECT state FROM payments WHERE shoot_id=? AND kind='base'")
        .get(shoot.id)?.state,
      'confirmed',
    );
    const issued = await request('admin', `/auth/customer-link/${shoot.id}`, {
      method: 'POST',
      cookie: staff,
    });
    assert.equal(issued.status, 200, await issued.clone().text());
    const link = (await issued.json()) as { data: { url: string; recipientPhone: string } };
    assert.equal(link.data.recipientPhone, booking.phone);
    const url = new URL(link.data.url);
    assert.equal(url.origin, customerOrigin);
    const token = url.pathname.split('/').at(-1)!;
    const verified = await request('user', '/auth/customer', {
      method: 'POST',
      body: { token, last4: booking.phone.slice(-4) },
    });
    assert.equal(verified.status, 200, await verified.clone().text());
    const customer = verified.headers.get('Set-Cookie')!.split(';')[0]!;
    assert.equal(((await verified.json()) as { data: SessionDTO }).data.shootId, shoot.id);
    const saved = await request('user', `/shoots/${shoot.id}/actions`, {
      method: 'POST',
      cookie: customer,
      body: { type: 'save_survey', answers: { age: 30 }, pageDone: [] },
    });
    assert.equal(saved.status, 200, await saved.clone().text());
    const detail = await request('user', `/shoots/${shoot.id}`, { cookie: customer });
    assert.equal(detail.status, 200);
    assert.equal(
      ((await detail.json()) as { data: { customerName: string } }).data.customerName,
      booking.name,
    );

    await expectError(await request('user', '/session', { cookie: staff }), 401, 'UNAUTHENTICATED');
    await expectError(
      await request('admin', '/session', { cookie: customer }),
      401,
      'UNAUTHENTICATED',
    );
    for (const surface of ['user', 'admin'] as const) {
      const session = await request(surface, '/session', { cookie: `${staff}; ${customer}` });
      assert.equal(session.status, 200);
      assert.equal(
        ((await session.json()) as { data: SessionDTO }).data.actor.kind,
        surface === 'admin' ? 'staff' : 'customer',
      );
    }
    await expectError(
      await request('user', '/demo/session', { method: 'POST', body: { role: 'admin' } }),
      404,
      'NOT_FOUND',
    );
    await expectError(
      await request('user', '/shoots/demo-payment', { cookie: customer }),
      404,
      'NOT_FOUND',
    );
    await expectError(
      await request('admin', `/auth/customer-link/${shoot.id}`, {
        method: 'POST',
        cookie: staff,
        origin: customerOrigin,
      }),
      403,
      'ORIGIN_DENIED',
    );
  } finally {
    db.database.close();
  }
});

test('admin test fixture images require a staff session and preserve normal file access', async () => {
  const { env, api, db } = setup();
  const staff = await login(api, 'admin');
  const customer = await customerLogin(api, 'demo-selection-access', '1003');
  db.database.exec(
    "INSERT INTO uploads(id,shoot_id,kind,object_key,name,content_type,size,uploaded_by) VALUES('demo-survey-image','demo-selection','survey','demo/survey/image','시연 사진','image/jpeg',4,'demo-selection')",
  );
  const photo = '/api/uploads/demo-survey-image/blob';

  const remotePhoto = (surface: string, cookie: string, adminTest = true) =>
    handleRequest(
      new Request(`https://admin-test.example.invalid${photo}`, {
        headers: { 'X-Manspick-Surface': surface, Cookie: cookie },
      }),
      { ...env, LOCAL_DEMO: 'false', ADMIN_TEST: adminTest },
    );

  const local = await api(photo, { cookie: customer, surface: 'user' });
  assert.equal(local.status, 200);
  assert.equal(local.headers.get('Content-Type'), 'image/svg+xml');
  await expectError(await remotePhoto('admin', ''), 401, 'UNAUTHENTICATED');
  await expectError(await remotePhoto('admin', staff, false), 404, 'FILE_MISSING');
  await expectError(await remotePhoto('user', customer), 404, 'FILE_MISSING');
  const testImage = await remotePhoto('admin', staff);
  assert.equal(testImage.status, 200);
  assert.equal(testImage.headers.get('Content-Type'), 'image/svg+xml');
  assert.equal(testImage.headers.get('Cache-Control'), 'private, no-store');
  assert.match(await testImage.text(), /<svg/);
});

test('customer verification scope, hashed browser sessions, five-failure lock and CSRF', async () => {
  const { api, db } = setup();
  const cookie = await customerLogin(api, 'demo-selection-access', '1003');
  assert.equal((await api('/api/shoots/demo-result', { cookie, surface: 'user' })).status, 404);
  assert.equal((await api('/api/shoots/demo-selection', { cookie, surface: 'user' })).status, 200);
  const stored = db.database.prepare('SELECT token_hash FROM sessions').get()?.token_hash;
  assert.equal(typeof stored, 'string');
  assert.equal(String(stored).length, 64);
  assert.ok(!cookie.includes(String(stored)));
  for (let i = 0; i < 5; i++)
    assert.equal(
      (
        await api('/api/auth/customer', {
          method: 'POST',
          body: { token: 'demo-payment-access', last4: '0000' },
        })
      ).status,
      401,
    );
  assert.equal(
    (
      await api('/api/auth/customer', {
        method: 'POST',
        body: { token: 'demo-payment-access', last4: '1001' },
      })
    ).status,
    429,
  );
  const denied = await api('/api/shoots/demo-selection/actions', {
    method: 'POST',
    cookie,
    body: { type: 'submit_selection', photoIds: ['demo-selection-photo-1'] },
    origin: 'https://evil.example',
  });
  assert.equal(denied.status, 403);
});

test('concurrent booking uses unique slots and atomic rollback (one winner)', async () => {
  const { api, db, env } = setup();
  const date = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  const body = bookingInput(date, '11:00', '01000002001');
  // 희망 일시 접수는 시간을 점유하지 않으므로 같은 후보를 낸 두 예약이 모두 접수됩니다.
  const responses = await Promise.all([
    api('/api/bookings', { method: 'POST', body }),
    api('/api/bookings', { method: 'POST', body: { ...body, phone: '01000002002' } }),
  ]);
  assert.deepEqual(
    responses.map((response) => response.status),
    [201, 201],
  );
  const ids = ['01000002001', '01000002002'].map((phone) => bookedShootId(db.database, phone));
  // 같은 디렉터가 두 예약을 동시에 확정하면 한쪽만 시간을 점유합니다.
  const confirmations = await Promise.allSettled(
    ids.map((shootId) => confirmEarliestOption(env, db.database, shootId)),
  );
  assert.deepEqual(confirmations.map((result) => result.status).sort(), ['fulfilled', 'rejected']);
  const rejected = confirmations.find((result) => result.status === 'rejected');
  assert.equal((rejected as PromiseRejectedResult).reason.status, 409);
  assert.equal(
    db.database
      .prepare('SELECT COUNT(*) AS n FROM slots WHERE date=? AND time=?')
      .get(date, '11:00')?.n,
    1,
  );
  assert.equal(
    db.database
      .prepare('SELECT COUNT(*) AS n FROM booking_confirmations WHERE booking_id IN (?,?)')
      .get(...ids)?.n,
    1,
  );
  assert.equal(
    db.database
      .prepare('SELECT COUNT(*) AS n FROM shoots WHERE id IN (?,?) AND starts_at IS NOT NULL')
      .get(...ids)?.n,
    1,
  );
  assert.equal(db.database.prepare('SELECT COUNT(*) AS n FROM mutation_guards').get()?.n, 0);
});

function bookingInput(date: string, time: string, phone: string) {
  return {
    name: '일정 예약 테스트',
    paymentChannel: 'frip',
    platformNickname: '예약 고객',
    phone,
    packageId: 'one',
    addons: [] as { id: string; quantity: number }[],
    timeOptions: [{ date, time }],
    privacyConsent: true,
    serviceNotificationConsent: true,
  };
}

function futureBookingDate(days = 14) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

async function bookingResponse(response: Response) {
  return ((await response.json()) as { data: BookingResultDTO }).data;
}

async function bookingCalendarDay(response: Response, date: string) {
  const { data } = (await response.json()) as {
    data: { days: { date: string; slots: { time: string; available: boolean }[] }[] };
  };
  const day = data.days.find((item) => item.date === date);
  assert.ok(day);
  return day;
}

test('booking uses saved intervals and allows an adjacent appointment at the exact end', async () => {
  const { api, db, env } = setup();
  const date = futureBookingDate();
  db.database.prepare("UPDATE packages SET shoot_duration_minutes=240 WHERE id='one'").run();
  assert.equal(
    (
      await api('/api/bookings', {
        method: 'POST',
        body: bookingInput(date, '11:00', '01000002400'),
      })
    ).status,
    201,
  );
  await confirmEarliestOption(env, db.database, bookedShootId(db.database, '01000002400'));
  db.database.prepare("UPDATE packages SET shoot_duration_minutes=90 WHERE id='one'").run();
  const response = await api('/api/calendar?packageId=one');
  const day = await bookingCalendarDay(response, date);
  assert.deepEqual(day.slots, [
    { time: '11:00', available: false },
    { time: '13:00', available: false },
    { time: '15:00', available: true },
    { time: '17:00', available: true },
  ]);
  const staff = await login(api, 'staff');
  const schedule = await api(`/api/schedule?week=${date}`, { cookie: staff });
  const { data: scheduleData } = (await schedule.json()) as { data: ScheduleDTO };
  assert.deepEqual(
    scheduleData.slots
      .filter((slot) => slot.date === date && slot.directorId === 'demo-director')
      .map((slot) => slot.state),
    ['reserved', 'reserved', 'available', 'available'],
  );
  assert.equal(
    (
      await api('/api/bookings', {
        method: 'POST',
        body: bookingInput(date, '13:00', '01000002401'),
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await api('/api/bookings', {
        method: 'POST',
        body: bookingInput(date, '15:00', '01000002402'),
      })
    ).status,
    201,
  );
});

test('customer availability closes a booked slot when the only other director takes the day off', async () => {
  const { api, db, env } = setup();
  const date = futureBookingDate();
  const time = '11:00';
  const reservation = bookingInput(date, time, '01000002405');
  assert.equal((await api('/api/bookings', { method: 'POST', body: reservation })).status, 201);
  await confirmEarliestOption(env, db.database, bookedShootId(db.database, reservation.phone));
  db.database.exec(`
    INSERT INTO staff(id,name,email,role) VALUES('relief','대체 디렉터','relief@example.test','director');
    INSERT INTO director_package_skills SELECT 'relief',package_id FROM director_package_skills WHERE director_id='demo-director';
    INSERT INTO director_item_skills SELECT 'relief',item_id FROM director_item_skills WHERE director_id='demo-director';
  `);
  async function available() {
    const day = await bookingCalendarDay(await api('/api/availability?packageId=one'), date);
    return day.slots.find((slot) => slot.time === time)?.available;
  }
  assert.equal(await available(), true);
  db.database
    .prepare("INSERT INTO director_days_off(director_id,date) VALUES('relief',?)")
    .run(date);
  assert.equal(await available(), false);
  const response = await api('/api/bookings', {
    method: 'POST',
    body: { ...reservation, phone: '01000002406' },
  });
  await expectError(response, 409, 'SLOT_UNAVAILABLE');
});

test('booking cannot commit when a director holiday wins the race', async () => {
  const { api, db } = setup();
  const date = futureBookingDate();
  const admin = await login(api, 'admin');
  const originalBatch = db.batch.bind(db);
  db.batch = async (statements) => {
    if (statements.some((item) => item.sql.includes('INSERT INTO customers'))) {
      db.batch = originalBatch;
      const holiday = await api('/api/settings', {
        method: 'POST',
        cookie: admin,
        body: { type: 'day_off', directorId: 'demo-director', date, unavailable: true },
      });
      assert.equal(holiday.status, 200);
    }
    return originalBatch(statements);
  };
  const result = await api('/api/bookings', {
    method: 'POST',
    body: bookingInput(date, '11:00', '01000002410'),
  });
  assert.equal(result.status, 409);
  assert.equal(db.database.prepare('SELECT COUNT(*) AS n FROM slots WHERE date=?').get(date)?.n, 0);
  assert.equal(
    db.database.prepare("SELECT COUNT(*) AS n FROM customers WHERE phone='01000002410'").get()?.n,
    0,
  );
});

test('reassignment checks saved intervals and uses the same add-on eligibility as booking', async () => {
  const { api, db, env } = setup();
  const date = futureBookingDate();
  const admin = await login(api, 'admin');
  const staff = await login(api, 'staff');
  const settings = (
    (await (await api('/api/settings', { cookie: admin })).json()) as {
      data: OperationsSettingsDTO;
    }
  ).data;
  const hair = settings.addons.find((addon) => addon.id === 'hair');
  assert.ok(hair);
  assert.equal(
    (
      await api('/api/settings', {
        method: 'POST',
        cookie: admin,
        body: { type: 'addon', value: { ...hair, requiresDirector: false } },
      })
    ).status,
    200,
  );
  db.database.prepare("UPDATE packages SET shoot_duration_minutes=240 WHERE id='one'").run();
  const create = (time: string, phone: string, addons = [] as { id: string; quantity: number }[]) =>
    api('/api/bookings', { method: 'POST', body: { ...bookingInput(date, time, phone), addons } });
  const firstBooking = await create('11:00', '01000002430', [{ id: 'hair', quantity: 1 }]);
  assert.equal(firstBooking.status, 201, await firstBooking.clone().text());
  const firstId = bookedShootId(db.database, '01000002430');
  await confirmEarliestOption(env, db.database, firstId);
  db.database
    .prepare(
      "INSERT INTO staff(id,name,email,role) VALUES('director-two','디렉터 2','two@example.test','director')",
    )
    .run();
  db.database.exec("INSERT INTO director_package_skills VALUES('director-two','one')");
  db.database.prepare("UPDATE packages SET shoot_duration_minutes=90 WHERE id='one'").run();
  const secondBooking = await create('13:00', '01000002431');
  assert.equal(secondBooking.status, 201, await secondBooking.clone().text());
  const secondId = bookedShootId(db.database, '01000002431');
  await confirmEarliestOption(env, db.database, secondId);
  const assign = (shootId: string, directorId: string) =>
    api(`/api/shoots/${shootId}/actions`, {
      method: 'POST',
      cookie: staff,
      body: { type: 'assign_staff', directorId, reason: '담당 배정 검사' },
    });
  assert.equal((await assign(secondId, 'demo-director')).status, 409);
  assert.equal((await assign(firstId, 'director-two')).status, 409);
  assert.equal(
    (
      await api(`/api/shoots/${secondId}/actions`, {
        method: 'POST',
        cookie: staff,
        body: { type: 'cancel', reason: '시간 해제' },
      })
    ).status,
    200,
  );
  assert.equal((await assign(firstId, 'director-two')).status, 200);
  assert.equal(
    db.database.prepare('SELECT director_id FROM slots WHERE shoot_id=?').get(firstId)?.director_id,
    'director-two',
  );
});

test('a booking that spans midnight conflicts with a holiday on the next date', async () => {
  const { api, db, env } = setup();
  const date = futureBookingDate();
  const nextDate = futureBookingDate(15);
  const admin = await login(api, 'admin');
  const holiday = (unavailable: boolean) =>
    api('/api/settings', {
      method: 'POST',
      cookie: admin,
      body: { type: 'day_off', directorId: 'demo-director', date: nextDate, unavailable },
    });
  const book = () =>
    api('/api/bookings', {
      method: 'POST',
      body: bookingInput(date, '17:00', '01000002440'),
    });
  db.database.prepare("UPDATE packages SET shoot_duration_minutes=1440 WHERE id='one'").run();
  assert.equal((await holiday(true)).status, 200);
  assert.equal((await book()).status, 409);
  assert.equal((await holiday(false)).status, 200);
  assert.equal((await book()).status, 201);
  await confirmEarliestOption(env, db.database, bookedShootId(db.database, '01000002440'));
  assert.equal((await holiday(true)).status, 409);
  const availability = await api('/api/calendar?packageId=one');
  const next = await bookingCalendarDay(availability, nextDate);
  assert.deepEqual(
    next.slots.map((slot) => slot.available),
    [false, false, false, true],
  );
});

test('historically released bookings can be replaced without sharing access', async () => {
  const { api, db, env } = setup();
  const date = futureBookingDate();
  const body = bookingInput(date, '11:00', '01000002420');
  const create = () => api('/api/bookings', { method: 'POST', body });
  assert.equal((await create()).status, 201);
  const firstId = bookedShootId(db.database, body.phone);
  await confirmEarliestOption(env, db.database, firstId);
  const staff = await login(api, 'staff');
  const issued = await api('/api/auth/customer-link/' + firstId, { method: 'POST', cookie: staff });
  assert.equal(issued.status, 200);
  const token = new URL(((await issued.json()) as { data: { url: string } }).data.url).pathname
    .split('/')
    .at(-1)!;
  const oldCookie = await customerLogin(api, token, body.phone.slice(-4));
  assert.equal((await bookingResponse(await create())).bookingStatus, undefined);
  db.database
    .prepare(
      "UPDATE shoots SET status='calendar_pending',director_id=NULL,starts_at=NULL,ends_at=NULL WHERE id=?",
    )
    .run(firstId);
  db.database.prepare("UPDATE payments SET state='released' WHERE shoot_id=?").run(firstId);
  db.database.prepare('DELETE FROM slots WHERE shoot_id=?').run(firstId);
  db.database.prepare('DELETE FROM booking_confirmations WHERE booking_id=?').run(firstId);
  db.database.prepare("UPDATE notifications SET state='cancelled' WHERE shoot_id=?").run(firstId);
  const calendarResponse = await api('/api/calendar?packageId=one');
  const day = await bookingCalendarDay(calendarResponse, date);
  assert.equal(day.slots[0].available, true);
  const replacement = await create();
  assert.equal(replacement.status, 201, await replacement.clone().text());
  const nextId = bookedShootId(db.database, body.phone);
  assert.notEqual(nextId, firstId);
  await confirmEarliestOption(env, db.database, nextId);
  assert.equal(
    db.database.prepare('SELECT status FROM shoots WHERE id=?').get(firstId)?.status,
    'cancelled',
  );
  assert.equal(
    db.database.prepare('SELECT state FROM payments WHERE shoot_id=?').get(firstId)?.state,
    'released',
  );
  assert.equal(
    db.database.prepare('SELECT state FROM notifications WHERE shoot_id=?').get(firstId)?.state,
    'cancelled',
  );
  assert.equal(
    db.database.prepare('SELECT shoot_id FROM slots WHERE date=?').get(date)?.shoot_id,
    nextId,
  );
  assert.equal(
    (await api(`/api/shoots/${nextId}`, { cookie: oldCookie, surface: 'user' })).status,
    404,
  );
});

test('production booking does not reveal active numbers through capacity checks or success bodies', async () => {
  const { api, db, env } = setup('false');
  const date = futureBookingDate();
  const activePhone = '01000002450';
  const newPhone = '01000002451';
  const create = (time: string, phone: string) =>
    api('/api/bookings', {
      method: 'POST',
      origin: 'http://localhost:8787',
      body: bookingInput(date, time, phone),
    });
  const initial = await create('11:00', activePhone);
  assert.equal(initial.status, 201);
  await confirmEarliestOption(env, db.database, bookedShootId(db.database, activePhone));
  const accepted = await initial.json();
  assert.deepEqual(accepted, {
    data: {
      accepted: true,
      message: '예약 접수 요청이 처리되었어요.',
    },
  });
  assert.equal((await create('11:00', activePhone)).status, 409);
  assert.equal((await create('11:00', newPhone)).status, 409);
  const duplicate = await create('13:00', activePhone);
  assert.equal(duplicate.status, 201);
  assert.deepEqual(await duplicate.json(), accepted);
  const second = await create('13:00', newPhone);
  assert.equal(second.status, 201);
  assert.deepEqual(await second.json(), accepted);
  const notification = db.database
    .prepare(
      `SELECT n.body FROM notifications n JOIN shoots s ON s.id=n.shoot_id
    JOIN customers c ON c.id=s.customer_id WHERE c.phone=? AND n.kind='booking'`,
    )
    .get(activePhone);
  assert.equal(notification?.body, '예약 접수 완료');
});

test('operations staff can record external delivery once shooting is complete', async () => {
  const { api, db } = setup();
  db.database.prepare("UPDATE shoots SET status='shoot_complete' WHERE id='demo-result'").run();
  const change = (cookie: string) =>
    api('/api/shoots/demo-result/actions', {
      cookie,
      method: 'POST',
      body: { type: 'change_status', status: 'delivered' },
    });
  assert.equal((await change(await login(api, 'director'))).status, 200);
  assert.equal((await change(await login(api, 'staff'))).status, 200);
  assert.equal(
    db.database.prepare("SELECT status FROM shoots WHERE id='demo-result'").get()?.status,
    'delivered',
  );
});

test('cancelling a prepaid booking frees its schedule and notifications', async () => {
  const { api, db } = setup();
  const cookie = await login(api, 'staff');
  const result = await api('/api/shoots/demo-payment/actions', {
    method: 'POST',
    cookie,
    body: { type: 'cancel', reason: '로컬 취소 테스트' },
  });
  assert.equal(result.status, 200);
  assert.equal(
    db.database.prepare("SELECT COUNT(*) AS n FROM slots WHERE shoot_id='demo-payment'").get()?.n,
    0,
  );
  assert.equal(
    db.database.prepare("SELECT state FROM notifications WHERE id='demo-outbox'").get()?.state,
    'cancelled',
  );
});

test('private original gate, authorized upload persists R2, and hostile upload is rejected', async () => {
  const { api, db, env, objects } = setup();
  const cookie = await customerLogin(api, 'demo-result-access', '1004');
  assert.equal(
    (await api('/api/uploads/demo-original-upload-1/blob', { cookie, surface: 'user' })).status,
    404,
  );
  const form = new FormData();
  form.set('shootId', 'demo-result');
  form.set('kind', 'survey');
  form.set(
    'file',
    new File([new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0])], 'local.jpg', {
      type: 'image/jpeg',
    }),
  );
  const response = await handleRequest(
    new Request('http://localhost:8787/api/uploads', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: 'http://localhost:3001', 'X-Manspick-Surface': 'user' },
      body: form,
    }),
    env,
  );
  assert.equal(response.status, 201, await response.clone().text());
  assert.equal(objects.size, 1);
  const upload = ((await response.json()) as { data: { id: string } }).data;
  assert.equal(
    (await api(`/api/uploads/${upload.id}/blob`, { cookie, surface: 'user' })).status,
    200,
  );
  const hostile = new FormData();
  hostile.set('shootId', 'demo-result');
  hostile.set('kind', 'survey');
  hostile.set('file', new File(['<script>bad</script>'], 'bad.jpg', { type: 'image/jpeg' }));
  assert.equal(
    (
      await handleRequest(
        new Request('http://localhost:8787/api/uploads', {
          method: 'POST',
          headers: {
            Cookie: cookie,
            Origin: 'http://localhost:3001',
            'X-Manspick-Surface': 'user',
          },
          body: hostile,
        }),
        env,
      )
    ).status,
    400,
  );

  const staff = await login(api, 'staff');
  form.set('kind', 'internal_photo');
  const original = await handleRequest(
    new Request('http://localhost:8787/api/uploads', {
      method: 'POST',
      headers: { Cookie: staff, Origin: 'http://localhost:3002', 'X-Manspick-Surface': 'admin' },
      body: form,
    }),
    env,
  );
  assert.equal(original.status, 201);
  const { data } = (await original.json()) as { data: { id: string; url: string } };
  assert.equal((await api(data.url, { cookie, surface: 'user' })).status, 404);
  assert.equal((await api(data.url, { cookie: staff, surface: 'admin' })).status, 200);
  assert.equal(
    db.database.prepare('SELECT COUNT(*) AS n FROM booking_photos WHERE id=?').get(data.id)?.n,
    1,
  );
});

test('payment, survey and plan preserve independent customer progress', async () => {
  const { api, db } = setup();
  const director = await login(api, 'director');
  db.database
    .prepare("UPDATE shoots SET survey_due_at=? WHERE id='demo-payment'")
    .run(new Date(Date.now() + 86400000).toISOString());
  const customer = await customerLogin(api, 'demo-payment-access', '1001');
  const action = (body: unknown, cookie = customer) =>
    api('/api/shoots/demo-payment/actions', { method: 'POST', cookie, body });
  assert.equal(
    db.database.prepare("SELECT state FROM payments WHERE id='demo-payment-base'").get()?.state,
    'confirmed',
  );
  const answers = {
    age: 30,
    style: '캐주얼',
    motivation: '새 프로필',
    purposes: ['비즈니스'],
    selector: 'customer',
    referral: '네이버 검색',
    reviewParticipation: false,
    safetyRead: true,
  };
  assert.equal(
    (await action({ type: 'save_survey', answers, pageDone: [1, 2, 3, 4], submit: true })).status,
    400,
  );
  db.database
    .prepare(
      "INSERT INTO uploads(id,shoot_id,kind,object_key,name,content_type,size,uploaded_by) VALUES('survey-proof','demo-payment','survey','demo/survey','가상 얼굴 사진','image/jpeg',1,'demo-payment')",
    )
    .run();
  assert.equal(
    (await action({ type: 'save_survey', answers, pageDone: [1, 2, 3, 4], submit: true })).status,
    200,
  );
  for (const [key, invalid] of [
    ['purposes', []],
    ['referral', ''],
    ['safetyRead', false],
  ]) {
    assert.equal(
      (
        await action({
          type: 'save_survey',
          answers: { ...answers, [String(key)]: invalid },
          pageDone: [1, 2, 3, 4],
          submit: true,
        })
      ).status,
      400,
      `Required survey field: ${key}`,
    );
  }
  db.database
    .prepare(
      "INSERT INTO shoot_addons(shoot_id,addon_id,name,quantity,unit_price) VALUES('demo-payment','rental','의상 대여',1,25000)",
    )
    .run();
  const wardrobeAnswers = {
    ...answers,
    height: 178,
    weight: 72,
    topSize: 'L',
    bottomSize: '32',
    shoeSize: 270,
    budget: 500000,
  };
  for (const key of ['height', 'weight', 'topSize', 'bottomSize', 'shoeSize', 'budget']) {
    assert.equal(
      (
        await action({
          type: 'save_survey',
          answers: { ...wardrobeAnswers, [key]: '' },
          pageDone: [1, 2, 3, 4],
          submit: true,
        })
      ).status,
      400,
      `Required wardrobe field: ${key}`,
    );
  }
  assert.equal(
    (
      await action({
        type: 'save_survey',
        answers: wardrobeAnswers,
        pageDone: [1, 2, 3, 4],
        submit: true,
      })
    ).status,
    200,
  );
  Object.assign(answers, wardrobeAnswers);
  assert.equal(
    (
      await action(
        { type: 'share_plan', concept: '로컬 콘셉트', outfits: '가상 착장', note: '' },
        director,
      )
    ).status,
    200,
  );
  assert.equal(
    (await action({ type: 'save_survey', answers, pageDone: [1, 2, 3, 4], submit: true })).status,
    200,
  );
  assert.equal(
    db.database.prepare("SELECT status FROM shoots WHERE id='demo-payment'").get()?.status,
    'preparing',
  );
  assert.equal(
    (await action({ type: 'save_survey', answers: {}, pageDone: [1, 2, 3, 4], submit: true }))
      .status,
    400,
  );
});

test('all staff roles can create and read an internal photo across assignments', async () => {
  const { api, db, env, objects } = setup();
  const customer = await customerLogin(api, 'demo-result-access', '1004');
  const admin = await login(api, 'admin');
  const staff = await login(api, 'staff');
  const director = await login(api, 'director');
  await expectError(await sendPhoto(env, customer, 'internal_photo'), 403, 'FORBIDDEN');
  for (const kind of ['candidate', 'original', 'retouched', 'revision', 'review']) {
    await expectError(await sendPhoto(env, director, kind), 403, 'FORBIDDEN');
    await expectError(await sendPhoto(env, customer, kind), 403, 'FORBIDDEN');
  }
  const urls: string[] = [];
  for (const cookie of [admin, staff, director]) {
    const response = await sendPhoto(env, cookie, 'internal_photo');
    assert.equal(response.status, 201, await response.clone().text());
    const { data } = (await response.json()) as { data: { url: string } };
    urls.push(data.url);
  }
  assert.equal(objects.size, 3);
  for (const url of urls) {
    for (const cookie of [admin, staff, director])
      assert.equal((await api(url, { cookie })).status, 200);
    await expectError(await api(url, { cookie: customer }), 404, 'NOT_FOUND');
  }
  db.database.prepare("UPDATE shoots SET director_id=NULL WHERE id='demo-result'").run();
  assert.equal((await api(urls[0]!, { cookie: director })).status, 200);
  assert.equal((await sendPhoto(env, director, 'internal_photo')).status, 201);
  assert.equal(objects.size, 4);
});

test('retries keep exactly one internal photo and conflicting or failed requests leave R2 consistent', async () => {
  const { env, api, db, objects } = setup();
  const staff = await login(api, 'staff');
  const key = crypto.randomUUID();
  const upload = () => sendPhoto(env, staff, 'internal_photo', { key });
  const responses = await Promise.all([upload(), upload(), upload()]);
  const ids = await Promise.all(
    responses.map(async (response) => {
      assert.equal(response.status, 201, await response.clone().text());
      return ((await response.json()) as { data: { id: string } }).data.id;
    }),
  );
  assert.equal(new Set(ids).size, 1);
  await expectError(
    await sendPhoto(env, staff, 'internal_photo', { key, name: '다른 사진.jpg' }),
    409,
    'UPLOAD_KEY_REUSED',
  );
  await expectError(
    await sendPhoto(env, staff, 'internal_photo', { key, bytes: [255, 216, 255, 0] }),
    409,
    'UPLOAD_KEY_REUSED',
  );
  await expectError(
    await sendPhoto(env, staff, 'internal_photo', { key: 'invalid' }),
    400,
    'INVALID_UPLOAD_KEY',
  );
  assert.equal(objects.size, 1);
  const before = await api(`/api/uploads/${ids[0]}/blob`, { cookie: staff });
  assert.deepEqual([...new Uint8Array(await before.arrayBuffer())], [255, 216, 255]);
  db.database.exec(
    "CREATE TRIGGER reject_upload BEFORE INSERT ON uploads WHEN NEW.kind='internal_photo' BEGIN SELECT RAISE(ABORT,'rejected upload'); END",
  );
  const failed = await sendPhoto(env, staff, 'internal_photo');
  assert.equal(failed.ok, false);
  assert.equal(objects.size, 1);
  assert.equal(
    db.database
      .prepare(
        "SELECT COUNT(*) AS n FROM uploads WHERE kind='internal_photo' AND shoot_id='demo-result'",
      )
      .get()?.n,
    1,
  );
});
