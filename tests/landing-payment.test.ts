// 랜딩 결제의 서버 견적, 결제사 요청, 서명 통보와 예약 API 격리를 확인합니다.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { setup } from './helpers/booking-db.ts';
import { handleRequest } from './helpers/server.ts';
import type { Env } from '../apps/server/src/runtime/env.ts';

const site = 'https://manspick-landing.manspick.workers.dev';
const configured = {
  LUCY_MID: 'sample-merchant',
  LUCY_API_KEY: 'sample-key',
  LUCY_NOTI_SECRET: 'sample-secret',
};
const buyer = {
  pkg: 'hybrid',
  'clothes-rental': 2,
  addons: ['hair'],
  name: '테스트',
  tel: '010-0000-0000',
  mobile: true,
};

function post(
  env: Env,
  path: string,
  body: unknown,
  origin: string | null = site,
  surface = 'landing',
) {
  return handleRequest(
    new Request(site + '/api/pay/' + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Manspick-Surface': surface,
        ...(origin ? { Origin: origin } : {}),
      },
      body: JSON.stringify(body),
    }),
    env,
  );
}

test('landing checkout requires all credentials, a landing request and its browser origin', async (context) => {
  const { env } = setup();
  const fetch = context.mock.method(globalThis, 'fetch', async () => {
    throw new Error('unexpected provider call');
  });
  context.mock.method(console, 'error', () => {});
  for (const missing of ['LUCY_API_KEY', 'LUCY_MID', 'LUCY_NOTI_SECRET']) {
    const res = await post({ ...env, ...configured, [missing]: undefined }, 'checkout', buyer);
    assert.equal(res.status, 503);
    assert.equal(((await res.json()) as { error: { code: string } }).error.code, 'NOT_CONFIGURED');
  }
  const live = { ...env, ...configured };
  assert.equal((await post(live, 'checkout', buyer, null)).status, 403);
  assert.equal((await post(live, 'checkout', buyer, 'https://elsewhere.example')).status, 403);
  assert.equal((await post(live, 'checkout', buyer, site, 'user')).status, 403);
  assert.equal((await post(live, 'checkout', { ...buyer, pkg: 'unknown' })).status, 400);
  assert.equal((await post(live, 'checkout', { ...buyer, tel: '010' })).status, 400);
  assert.equal(fetch.mock.callCount(), 0);
});

test('landing checkout recomputes the quote and exchanges its server token for a payment window', async (context) => {
  const { env } = setup();
  const calls: { url: string; headers: Headers; data: Record<string, string> }[] = [];
  context.mock.method(console, 'info', () => {});
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, headers: new Headers(init.headers), data: JSON.parse(String(init.body)) });
    return Response.json(
      url.endsWith('/ready')
        ? { resultCode: '0000', token: 'single-use' }
        : { resultCode: '0000', paymentUrl: 'https://dev.lucypayments.com/window' },
    );
  });
  const res = await post({ ...env, ...configured }, 'checkout', { ...buyer, amount: 1 });
  assert.equal(res.status, 200);
  const { data } = (await res.json()) as {
    data: { orderNo: string; amount: number; paymentUrl: string };
  };
  assert.match(data.orderNo, /^MP\d{8}-[A-F0-9]+$/);
  assert.equal(data.amount, 280000);
  assert.equal(data.paymentUrl, 'https://dev.lucypayments.com/window');
  assert.equal(calls.length, 2);
  assert.equal(calls[0]!.url, 'https://dev.lucypayments.com/api/pay/ready');
  assert.equal(calls[0]!.headers.get('Authorization'), 'Bearer sample-key');
  assert.deepEqual(calls[0]!.data, { mid: configured.LUCY_MID });
  assert.equal(calls[1]!.headers.get('TOKEN'), 'single-use');
  assert.equal(calls[1]!.data.amount, '280000');
  assert.equal(calls[1]!.data.reservedIndex, 'hybrid|2|0|hair');
  assert.equal(calls[1]!.data.type, 'M');
  assert.equal(
    calls[1]!.data.successUrl,
    site + '/pay-result?result=success&orderNo=' + data.orderNo,
  );
  assert.equal(calls[1]!.data.failUrl, site + '/pay-result?result=fail&orderNo=' + data.orderNo);
});

test('only signed matching notifications are acknowledged, including repeated partial cancellations', async (context) => {
  const { env, db } = setup();
  const live = { ...env, ...configured };
  const approval = {
    mid: configured.LUCY_MID,
    tid: 'test-transaction',
    auth_no: 'test-auth',
    status: 'APPROVE',
    order_no: 'MP20261130-TEST0001',
    reserved_index_1: 'one|0|0|',
    approve_amount: '85,000.00',
    approve_date: '2026-11-30',
  };
  const signature = (amount: string, date: string) =>
    createHmac('sha256', configured.LUCY_NOTI_SECRET)
      .update([configured.LUCY_MID, approval.tid, approval.auth_no, amount, date].join('|'))
      .digest('hex');
  const signed = { ...approval, signature: signature('85000', '20261130') };
  const partial = {
    ...signed,
    status: 'PARTIAL_CANCEL',
    cancel_amount: 3000,
    cancel_date: '2026-12-01',
    signature: signature('3000', '20261201'),
  };
  const info = context.mock.method(console, 'info', () => {});
  context.mock.method(console, 'error', () => {});
  assert.equal((await post(env, 'notify', signed, null)).status, 503);
  assert.equal((await post(live, 'notify', { ...signed, mid: 'different' }, null)).status, 403);
  assert.equal((await post(live, 'notify', approval, null)).status, 401);
  assert.equal((await post(live, 'notify', { ...signed, tid: 'different' }, null)).status, 401);
  assert.equal(
    (await post(live, 'notify', { ...signed, reserved_index_1: 'allday|0|0|' }, null)).status,
    409,
  );
  assert.equal((await post(live, 'notify', signed, null, 'admin')).status, 403);
  assert.equal(info.mock.callCount(), 0);
  const payments = db.prepare('SELECT count(*) AS total FROM payments');
  const before = payments.get()?.total;
  for (const body of [signed, partial, partial]) {
    const res = await post(live, 'notify', body, null);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  }
  assert.equal(payments.get()?.total, before);
  assert.equal(info.mock.callCount(), 3);
});

test('a signed first approval credits its issued production checkout once', async (context) => {
  const { db, env } = setup();
  context.after(() => db.close());
  context.mock.method(console, 'info', () => {});
  context.mock.method(globalThis, 'fetch', async (url: string) =>
    Response.json(
      url.endsWith('/ready')
        ? { resultCode: '0000', token: 'unused-test-token' }
        : { resultCode: '0000', paymentUrl: 'https://pay.lucypayments.com/test' },
    ),
  );
  const live = { ...env, ...configured, LUCY_API_BASE: 'https://pay.lucypayments.com' };
  async function issue(settings: Env, sessionId: string) {
    const response = await post(settings, 'checkout', { ...buyer, sessionId });
    assert.equal(response.status, 200);
    return ((await response.json()) as { data: { orderNo: string } }).data.orderNo;
  }
  const firstSession = crypto.randomUUID();
  const order = await issue(live, firstSession);
  const second = await issue(live, crypto.randomUUID());
  const sandboxOrder = await issue({ ...env, ...configured }, firstSession);
  const matched = db.prepare(
    'SELECT order_no,session_id FROM landing_checkout_attributions WHERE approved_at IS NOT NULL',
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM landing_checkout_attributions').get()?.n, 2);
  const tid = 'approved-transaction';
  const signature = createHmac('sha256', configured.LUCY_NOTI_SECRET)
    .update([configured.LUCY_MID, tid, 'test-auth', '280000', '20261201'].join('|'))
    .digest('hex');
  const approval = {
    mid: configured.LUCY_MID,
    tid,
    auth_no: 'test-auth',
    status: 'APPROVE',
    order_no: order,
    reserved_index_1: 'hybrid|2|0|hair',
    approve_amount: '280000',
    approve_date: '2026-12-01',
    signature,
  };
  assert.equal(
    (await post(live, 'notify', { ...approval, signature: '0'.repeat(64) }, null)).status,
    401,
  );
  for (const modification of [{ status: 'DECLINED' }, { order_no: sandboxOrder }])
    assert.equal((await post(live, 'notify', { ...approval, ...modification }, null)).status, 200);
  assert.equal(matched.all().length, 0);
  for (const orderNo of [order, order, second])
    assert.equal(
      (await post(live, 'notify', { ...approval, order_no: orderNo }, null)).status,
      200,
    );
  assert.deepEqual(
    matched.all().map((row) => ({ ...row })),
    [{ order_no: order, session_id: firstSession }],
  );
});
