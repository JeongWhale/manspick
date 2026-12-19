// 저장소의 운영 API 설정값으로 체험 로그인과 테스트 결제가 거부되는지 확인합니다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { datePlusDays, koreaDate } from '@manspick/domain';
import type { Env } from '../apps/server/src/runtime/env.ts';
import customerViteConfig from '../apps/frontend-customer-page/vite.config.ts';
import { setup } from './helpers/booking-db.ts';
import { handleRequest } from './helpers/server.ts';

const demoFlags = ['BOOKING_TEST_CHECKOUT', 'CUSTOMER_FIXTURE_LOGIN', 'STAFF_FIXTURE_LOGIN'];

function workerVars(file: string) {
  const text = readFileSync(new URL(`../infra/${file}`, import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n')
    .replace(/,(\s*[}\]])/g, '$1');
  return (JSON.parse(text) as { vars: Record<string, string> }).vars;
}

function seed(name: string) {
  return readFileSync(new URL(`../infra/fixtures/${name}`, import.meta.url), 'utf8');
}

async function errorCode(response: Response) {
  return ((await response.json()) as { error?: { code?: string } }).error?.code;
}

test('production and example worker configs keep every demo flag off', () => {
  for (const file of ['wrangler.production.jsonc', 'wrangler.production.example.jsonc']) {
    const vars = workerVars(file);
    for (const flag of demoFlags) assert.equal(vars[flag], 'false', `${file} ${flag}`);
  }
});

test('production worker vars reject fixture logins and simulated checkout', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const vars = workerVars('wrangler.production.jsonc');
  const production: Env = { ...env, ...vars, LOCAL_DEMO: 'false' };
  db.exec(seed('production-customer-pages.sql'));
  db.exec(seed('production-staff-accounts.sql'));

  const admin = vars.STAFF_APP_ORIGIN!;
  const adminHeaders = { Origin: admin, 'X-Manspick-Surface': 'admin' };
  const options = await handleRequest(
    new Request(admin + '/api/auth/staff/options', { headers: adminHeaders }),
    production,
  );
  assert.equal(options.status, 200);
  const optionData = ((await options.json()) as { data: Record<string, unknown> }).data;
  assert.equal(optionData.fixtureAccounts, undefined);
  assert.equal(optionData.localTestAccounts, undefined);
  assert.equal(optionData.staffWorkspace, undefined);
  assert.equal(optionData.demo, false);
  for (const username of ['ceo', 'staff', 'director']) {
    const login = await handleRequest(
      new Request(admin + '/api/auth/staff/login', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ username, password: username }),
      }),
      production,
    );
    assert.equal(login.status, 401, username);
    assert.equal(login.headers.has('Set-Cookie'), false);
  }

  const customer = vars.CUSTOMER_APP_ORIGIN!;
  const customerHeaders = { Origin: customer, 'X-Manspick-Surface': 'user' };
  const fixtureLogin = await handleRequest(
    new Request(customer + '/api/auth/customer/demo', {
      method: 'POST',
      headers: { ...customerHeaders, 'X-Manspick-Customer-Fixture': '1' },
      body: JSON.stringify({ last4: '1001' }),
    }),
    production,
  );
  assert.equal(fixtureLogin.status, 404);
  assert.equal(await errorCode(fixtureLogin), 'NOT_FOUND');

  const catalog = await handleRequest(
    new Request(customer + '/api/catalog', { headers: customerHeaders }),
    production,
  );
  assert.equal(catalog.status, 200);
  assert.equal(
    ((await catalog.json()) as { data: { testCheckoutEnabled: boolean } }).data.testCheckoutEnabled,
    false,
  );
  const phone = '01070119988';
  const booking = await handleRequest(
    new Request(customer + '/api/bookings', {
      method: 'POST',
      headers: { ...customerHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: '운영 설정 고객',
        phone,
        packageId: 'hybrid',
        timeOptions: [{ date: datePlusDays(koreaDate(new Date()), 18), time: '13:00' }],
        privacyConsent: true,
        serviceNotificationConsent: true,
        paymentChannel: 'pg',
        testCheckoutApproved: true,
        testCheckoutAmountKrw: 185000,
      }),
    }),
    production,
  );
  assert.equal(booking.status, 503);
  assert.equal(await errorCode(booking), 'PAYMENT_PROVIDER_UNAVAILABLE');
  assert.equal(db.prepare('SELECT count(*) AS n FROM customers WHERE phone=?').get(phone)?.n, 0);
});

test('customer production build enables demo login only when explicitly requested', async (t) => {
  const previous = process.env.MANSPICK_PRODUCTION_DEMO_LOGIN;
  t.after(() => {
    if (previous === undefined) delete process.env.MANSPICK_PRODUCTION_DEMO_LOGIN;
    else process.env.MANSPICK_PRODUCTION_DEMO_LOGIN = previous;
  });
  const configure = customerViteConfig as unknown as (env: { command: 'build'; mode: string }) => {
    define: Record<string, string>;
  };
  const flag = (value?: string) => {
    if (value === undefined) delete process.env.MANSPICK_PRODUCTION_DEMO_LOGIN;
    else process.env.MANSPICK_PRODUCTION_DEMO_LOGIN = value;
    return configure({ command: 'build', mode: 'production' }).define[
      'process.env.MANSPICK_PRODUCTION_DEMO_LOGIN'
    ];
  };
  assert.equal(flag(), '"false"');
  assert.equal(flag(''), '"false"');
  assert.equal(flag('false'), '"false"');
  assert.equal(flag('1'), '"false"');
  assert.equal(flag('true'), '"true"');
});
