// 공개 예약 API의 결제 경로, 가상 승인 금액, 예약 완료 시점을 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { BookingResultDTO, SessionDTO } from '@manspick/contracts';
import { datePlusDays, koreaDate } from '../packages/domain/src/index.ts';
import { metrics } from '../apps/server/src/analytics/analytics.ts';
import { setup } from './helpers/booking-db.ts';
import { handleRequest } from './helpers/server.ts';

const order = {
  name: '체크아웃 테스트',
  packageId: 'hybrid',
  addons: [{ id: 'rental', quantity: 1 }],
  timeOptions: [{ date: datePlusDays(koreaDate(new Date()), 18), time: '13:00' }],
  privacyConsent: true,
  serviceNotificationConsent: true,
};

function submit(body: object, origin = 'http://localhost') {
  return new Request(origin + '/api/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Manspick-Surface': 'user' },
    body: JSON.stringify({ ...order, ...body }),
  });
}

async function receipt(response: Response) {
  assert.equal(response.status, 201);
  return ((await response.json()) as { data: BookingResultDTO }).data;
}

test('direct test checkout requires explicit approval at the displayed price and completes exactly once', async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const phone = '01070112233';
  const checkout = { phone, paymentChannel: 'pg', testCheckoutAmountKrw: 185000 };
  const records = () =>
    db
      .prepare(
        `SELECT s.id, s.status, s.starts_at, p.amount, p.state, p.provider,
              p.provider_transaction_id, p.confirmed_at, p.confirmed_by
       FROM customers c JOIN shoots s ON s.customer_id=c.id
       JOIN payments p ON p.shoot_id=s.id AND p.kind='base' WHERE c.phone=?`,
      )
      .all(phone);
  assert.equal((await handleRequest(submit(checkout), env)).status, 400);
  assert.equal(
    (
      await handleRequest(
        submit({ ...checkout, testCheckoutApproved: true, testCheckoutAmountKrw: 180000 }),
        env,
      )
    ).status,
    409,
  );
  const approved = { ...checkout, testCheckoutApproved: true };
  assert.equal(
    (
      await handleRequest(submit(approved, 'https://customer.example'), {
        ...env,
        LOCAL_DEMO: 'false',
      })
    ).status,
    503,
  );
  assert.equal(records().length, 0);
  const publicTest = {
    ...env,
    LOCAL_DEMO: 'false',
    CUSTOMER_TEST: true,
    CUSTOMER_APP_ORIGIN: 'https://customer.example',
  };
  const create = () => handleRequest(submit(approved, 'https://customer.example'), publicTest);
  const results = await Promise.all([create(), create()]);
  const receipts = await Promise.all(results.map(receipt));
  assert.equal(receipts.filter((r) => r.bookingStatus === 'complete').length, 1);
  for (const result of receipts) {
    assert.equal('bookingAccess' in result, false);
    assert.equal('localAccess' in result, false);
  }
  const [paid] = records();
  assert.equal(records().length, 1);
  assert.equal(paid.status, 'survey_pending');
  assert.equal(paid.starts_at, null);
  assert.equal(paid.amount, 185000);
  assert.equal(paid.state, 'confirmed');
  assert.equal(paid.provider, 'test_checkout');
  assert.ok(paid.provider_transaction_id);
  assert.ok(paid.confirmed_at);
  assert.equal(paid.confirmed_by, null);
  assert.equal(
    db.prepare('SELECT COUNT(*) AS n FROM booking_confirmations WHERE booking_id=?').get(paid.id)
      ?.n,
    0,
  );
});

test('public external reservations bypass checkout and wait for staff payment confirmation', async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const before = (await metrics(env)).confirmedPayments;
  const channels = ['kmong', 'soomgo', 'frip', 'smartstore'];
  for (const [i, channel] of channels.entries()) {
    const phone = '0107011224' + i;
    const res = await handleRequest(
      submit({ phone, paymentChannel: channel, platformNickname: '민수', paymentAmount: 170000 }),
      env,
    );
    const data = await receipt(res);
    assert.equal(data.bookingStatus, 'complete');
    const info = db
      .prepare(
        `SELECT s.status, s.starts_at, o.platform_nickname, o.sales_channel, o.total_amount_krw, p.amount, p.state, p.provider_transaction_id, p.confirmed_at, p.confirmed_by
       FROM shoots s JOIN orders o ON o.id=s.id JOIN payments p ON p.order_id=o.id
       JOIN customers c ON c.id=s.customer_id WHERE c.phone=?`,
      )
      .get(phone);
    assert.ok(info);
    assert.equal(info.status, 'survey_pending');
    assert.equal(info.starts_at, null);
    assert.equal(info.sales_channel, channel);
    assert.equal(info.platform_nickname, '민수');
    assert.equal(info.total_amount_krw, 185000);
    assert.equal(info.amount, 170000);
    assert.equal(info.state, 'pending');
    assert.equal(info.confirmed_at, null);
    assert.equal(info.provider_transaction_id, null);
    assert.equal(info.confirmed_by, null);
  }
  assert.equal((await metrics(env)).confirmedPayments, before);
});

test('new and repeated orders issue no login credentials when a customer number is reused', async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const origin = 'https://customer.example';
  const production = { ...env, LOCAL_DEMO: 'false', CUSTOMER_APP_ORIGIN: origin };
  const phone = '01000001001';
  const input = {
    name: '이번 예약자',
    phone,
    paymentChannel: 'soomgo',
    platformNickname: '테스트',
  };
  db.prepare("UPDATE shoots SET status='shoot_complete' WHERE id='demo-payment'").run();

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await handleRequest(submit(input, origin), production);
    const data = await receipt(response);
    assert.equal(data.accepted, true);
    assert.equal('bookingStatus' in data, false);
    assert.equal('bookingAccess' in data, false);
    assert.equal('localAccess' in data, false);
    assert.equal(response.headers.has('Set-Cookie'), false);
  }
  const newBookings = db
    .prepare(
      "SELECT s.id FROM shoots s JOIN customers c ON c.id=s.customer_id WHERE c.phone=? AND s.id!='demo-payment'",
    )
    .all(phone);
  assert.equal(newBookings.length, 1);
  const [newBooking] = newBookings;
  assert.ok(newBooking);
  const session = await handleRequest(
    new Request(origin + '/api/auth/customer', {
      method: 'POST',
      headers: { Origin: origin, 'X-Manspick-Surface': 'user' },
      body: JSON.stringify({ token: 'demo-payment-access', last4: '1001' }),
    }),
    production,
  );
  assert.equal(session.status, 200);
  const {
    data: { shootId },
  } = (await session.json()) as { data: SessionDTO };
  assert.equal(shootId, 'demo-payment');
  const headers = {
    Cookie: session.headers.get('Set-Cookie')!.split(';')[0]!,
    'X-Manspick-Surface': 'user',
  };
  const read = (path: string) =>
    handleRequest(new Request(origin + '/api' + path, { headers }), production);
  assert.equal((await read('/shoots/' + newBooking.id)).status, 404);
});
