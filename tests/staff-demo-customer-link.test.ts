// 직원이 발급한 체험 고객 링크의 본인 확인, 촬영 소유권, 세션 교체를 실제 라우터에서 확인합니다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setup } from './helpers/booking-db.ts';
import { handleRequest } from './helpers/server.ts';

test('staff demo links open the shared customer app using only their own synthetic booking', async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const admin = 'https://admin.example.invalid';
  const user = 'https://customer.example.invalid';
  env.STAFF_APP_ORIGIN = admin;
  env.CUSTOMER_APP_ORIGIN = user;
  env.STAFF_FIXTURE_LOGIN = 'true';
  env.GOOGLE_CLIENT_ID = 'production-client';
  env.GOOGLE_CLIENT_SECRET = 'production-secret';
  db.exec(
    readFileSync(
      new URL('../infra/fixtures/production-staff-accounts.sql', import.meta.url),
      'utf8',
    ),
  );
  db.exec("UPDATE customers SET name='실제 데이터' WHERE id='demo-customer-2'");
  const realBefore = db
    .prepare("SELECT access_token_hash,token_version FROM shoots WHERE id='demo-preparation'")
    .get();
  const req = (origin: string, surface: string, path: string, cookie = '', payload?: object) =>
    handleRequest(
      new Request(origin + '/api/' + path, {
        method: payload ? 'POST' : 'GET',
        headers: { Origin: origin, Cookie: cookie, 'X-Manspick-Surface': surface },
        body: payload && JSON.stringify(payload),
      }),
      env,
    );
  const cookieOf = (r: Response) => r.headers.get('Set-Cookie')!.split(';')[0]!;
  async function data<T>(r: Response) {
    assert.equal(r.status, 200, await r.clone().text());
    return ((await r.json()) as { data: T }).data;
  }
  const operator = cookieOf(
    await req(admin, 'admin', 'auth/staff/login', '', { username: 'staff', password: 'staff' }),
  );
  const issue = async () => {
    const { url } = await data<{ url: string }>(
      await req(admin, 'admin', 'auth/customer-link/demo-preparation', operator, {}),
    );
    const link = new URL(url);
    assert.equal(link.origin, user);
    assert.match(link.pathname, /^\/user\/ws-[a-zA-Z0-9]{10}$/);
    return link.pathname.split('/').at(-1)!;
  };
  const token = await issue();
  const verify = (token: string, last4 = '1002', cookie = '') =>
    req(user, 'user', 'auth/customer', cookie, { token, last4 });
  assert.equal((await verify(token, '0000')).status, 401);
  assert.equal(
    (await req(admin, 'admin', 'auth/customer', '', { token, last4: '1002' })).status,
    401,
  );
  const response = await verify(token);
  assert.equal((await data<{ shootId: string }>(response)).shootId, 'demo-preparation');
  const customer = cookieOf(response);
  assert.match(customer, /^manspick_customer=ws-customer\./);
  const overview = await data<{ customerName: string }>(
    await req(user, 'user', 'bookings/demo-preparation/overview', customer),
  );
  assert.equal(overview.customerName, '박test');
  assert.equal((await req(user, 'user', 'shoots/demo-payment', customer)).ok, false);
  assert.equal((await req(user, 'user', 'staff', customer)).status, 403);
  assert.deepEqual(await data(await req(user, 'user', 'auth/customer/social', customer)), {
    providers: [],
    verified: false,
  });
  assert.equal(
    (await req(user, 'user', 'auth/customer/social/google/start', customer, {})).status,
    403,
  );
  assert.equal((await req(admin, 'admin', 'session', customer)).status, 401);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get()?.n, 0);
  const freshToken = await issue();
  assert.notEqual(freshToken, token);
  assert.equal((await req(user, 'user', 'session', customer)).status, 401);
  assert.equal((await verify(token)).status, 401);
  const fresh = cookieOf(await verify(freshToken));
  await data(await req(user, 'user', 'auth/logout', fresh, {}));
  assert.equal((await req(user, 'user', 'session', fresh)).status, 401);
  assert.deepEqual(
    db
      .prepare("SELECT access_token_hash,token_version FROM shoots WHERE id='demo-preparation'")
      .get(),
    realBefore,
  );
  const actual = await verify('demo-preparation-access', '1002', fresh);
  const actualSession = await data<{ actor: { name: string } }>(actual);
  assert.equal(actualSession.actor.name, '실제 데이터');
  assert.match(cookieOf(actual), /^manspick_customer=[a-f0-9]{64}$/);
  assert.equal((await req(user, 'user', 'session', fresh)).status, 401);
  env.STAFF_FIXTURE_LOGIN = 'false';
  assert.equal((await verify(freshToken)).status, 401);
  assert.equal((await verify('demo-preparation-access', '1002', fresh)).status, 200);
  assert.match(
    (await req(user, 'user', 'auth/logout', fresh, {})).headers.get('Set-Cookie')!,
    /Max-Age=0/,
  );
});
