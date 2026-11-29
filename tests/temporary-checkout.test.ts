// 결제사 연동 전 고객 주문에서 모의 결제를 허용하고 실수납 집계와 로그인 권한을 분리합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { datePlusDays, koreaDate } from '@manspick/domain';
import { metrics } from '../apps/server/src/analytics/analytics.ts';
import { isCustomerTestRequest } from '../apps/server/src/runtime/env.ts';
import { setup } from './helpers/booking-db.ts';
import { handleRequest } from './helpers/server.ts';

test('configured customer checkout accepts a simulated payment without granting test access or counting a receipt', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const production = { ...env, LOCAL_DEMO: 'false', BOOKING_TEST_CHECKOUT: 'true' };
  const origin = 'https://customer.example';
  const headers = { 'X-Manspick-Surface': 'user', Origin: origin };
  const catalog = new Request(`${origin}/api/catalog`, { headers });
  const getCapability = async (request: Request, bindings = production) => {
    const response = await handleRequest(request, bindings);
    assert.equal(response.status, 200);
    return ((await response.json()) as { data: { testCheckoutEnabled: boolean } }).data
      .testCheckoutEnabled;
  };
  assert.equal(await getCapability(catalog), true);
  assert.equal(
    await getCapability(catalog, { ...production, BOOKING_TEST_CHECKOUT: 'false' }),
    false,
  );
  assert.equal(
    await getCapability(new Request('http://customer.example/api/catalog', { headers })),
    false,
  );
  for (const surface of ['landing', 'admin']) {
    assert.equal(
      await getCapability(new Request(catalog, { headers: { 'X-Manspick-Surface': surface } })),
      false,
    );
  }
  assert.equal(isCustomerTestRequest(catalog, production), false);

  const before = (await metrics(production)).confirmedPayments;
  const phone = '01070115566';
  const create = () =>
    handleRequest(
      new Request(`${origin}/api/bookings`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: '모의 결제 고객',
          phone,
          packageId: 'hybrid',
          timeOptions: [{ date: datePlusDays(koreaDate(new Date()), 18), time: '13:00' }],
          addons: [{ id: 'rental', quantity: 1 }],
          privacyConsent: true,
          serviceNotificationConsent: true,
          paymentChannel: 'pg',
          testCheckoutApproved: true,
          testCheckoutAmountKrw: 185000,
        }),
      }),
      production,
    );
  for (const response of await Promise.all([create(), create()])) {
    assert.equal(response.status, 201);
    assert.equal(response.headers.has('Set-Cookie'), false);
  }
  const rows = db
    .prepare(
      `SELECT s.status, p.state, p.amount, p.provider FROM shoots s
       JOIN payments p ON p.shoot_id=s.id JOIN customers c ON c.id=s.customer_id WHERE c.phone=?`,
    )
    .all(phone);
  assert.deepEqual(
    rows.map((row) => ({ ...row })),
    [{ status: 'survey_pending', state: 'confirmed', amount: 185000, provider: 'test_checkout' }],
  );
  assert.equal((await metrics(production)).confirmedPayments, before);
});
