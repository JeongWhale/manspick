// 랜딩 결제의 검증된 최초 승인이 비회원 고객·주문·예약·결제를 한 번만 만들고 디렉터 관리 화면에 보이는지 확인합니다.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { createSession } from '../apps/server/src/security/sessions.ts';
import type { Env } from '../apps/server/src/runtime/env.ts';
import { setup } from './helpers/booking-db.ts';
import { handleRequest } from './helpers/server.ts';

const site = 'https://manspick-landing.manspick.workers.dev';
const kovan = {
  KOVAN_MID: 'kovan-merchant',
  KOVAN_API_KEY: '0123456789abcdef0123456789abcdef',
  KOVAN_PAY_URL: 'https://kovan.example.test/',
};
const lucy = {
  LUCY_MID: 'sample-merchant',
  LUCY_API_KEY: 'sample-key',
  LUCY_NOTI_SECRET: 'sample-secret',
};
const buyer = {
  pkg: 'hybrid',
  'clothes-rental': 2,
  addons: ['hair', 'shopping'],
  name: '랜딩구매자',
  tel: '010-7777-1234',
  mobile: false,
  termsConsent: true,
  privacyConsent: true,
};
const director = {
  kind: 'staff',
  role: 'director',
  id: 'demo-director',
  name: '정디렉터',
} as const;

function landing(env: Env, path: string, body: unknown, form = false) {
  return handleRequest(
    new Request(site + '/api/pay/' + path, {
      method: 'POST',
      headers: {
        'X-Manspick-Surface': 'landing',
        Origin: site,
        ...(form ? {} : { 'Content-Type': 'application/json' }),
      },
      body: form ? new URLSearchParams(body as Record<string, string>) : JSON.stringify(body),
    }),
    env,
  );
}

async function kovanCheckout(env: Env, body: Record<string, unknown> = {}) {
  const response = await landing(env, 'checkout', { ...buyer, provider: 'kovan', ...body });
  assert.equal(response.status, 200);
  const { data } = (await response.json()) as {
    data: { orderNo: string; amount: number; form: { fields: Record<string, string> } };
  };
  return data;
}

function kovanApproval(orderNo: string, fields: Record<string, string>, tid = 'kovan-tid-1') {
  return {
    RESULT_CODE: 'EC0000',
    TID: tid,
    ORDERNO: orderNo,
    MID: kovan.KOVAN_MID,
    RESERVED01: fields.reserved01!,
    APPROAMT: fields.buyReqamt!,
    CHECK_HASH: createHmac('sha256', kovan.KOVAN_API_KEY)
      .update('EC0000' + tid + orderNo)
      .digest('base64'),
  };
}

test('landing checkout requires both consents and stores the buyer for its issued order', async (context) => {
  const { env, db } = setup();
  context.after(() => db.close());
  context.mock.method(console, 'info', () => {});
  const live = { ...env, ...kovan };
  for (const missing of ['termsConsent', 'privacyConsent']) {
    const response = await landing(live, 'checkout', { ...buyer, [missing]: undefined });
    assert.equal(response.status, 400);
    assert.equal(
      ((await response.json()) as { error: { code: string } }).error.code,
      'CONSENT_REQUIRED',
    );
  }
  assert.equal((await landing(live, 'checkout', { ...buyer, tel: '0212345678' })).status, 400);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM landing_orders').get()?.n, 0);
  const { orderNo, amount } = await kovanCheckout(live);
  assert.deepEqual(
    { ...db.prepare('SELECT * FROM landing_orders').get() },
    {
      order_no: orderNo,
      provider: 'kovan',
      order_code: 'hybrid|2|0|hair,shopping',
      amount,
      buyer_name: '랜딩구매자',
      buyer_phone: '01077771234',
      terms_consent: 1,
      privacy_consent: 1,
      issued_at: db.prepare('SELECT issued_at FROM landing_orders').get()?.issued_at,
      transaction_id: null,
      approved_at: null,
      shoot_id: null,
      booking_error: null,
      customer_id: null,
      cancelled_amount: 0,
      cancelled_at: null,
      service_notification_consent: 0,
    },
  );
});

test('a verified Kovan approval books the buyer once and directors see the customer', async (context) => {
  const { env, db } = setup();
  context.after(() => db.close());
  context.mock.method(console, 'info', () => {});
  const live = { ...env, ...kovan };
  const { orderNo, amount, form } = await kovanCheckout(live);
  assert.equal(amount, 160000 + 25000 * 2 + 70000 + 100000);
  const approval = kovanApproval(orderNo, form.fields);
  const shoots = db.prepare('SELECT COUNT(*) AS n FROM shoots');
  const before = shoots.get()?.n;

  // 서명 없는 통보, 취소 통보, 발급하지 않은 주문은 예약을 만들지 않습니다.
  assert.equal(
    (await landing(live, 'kovan-notify', { ...approval, CHECK_HASH: '' }, true)).status,
    200,
  );
  assert.equal(
    (await landing(live, 'kovan-notify', { ...approval, CANCEL_AMT: String(amount) }, true)).status,
    200,
  );
  const unknown = 'MP20261216ABCDEF0123';
  assert.equal(
    (await landing(live, 'kovan-notify', kovanApproval(unknown, form.fields), true)).status,
    200,
  );
  assert.equal(shoots.get()?.n, before);

  // 재전송된 승인 통보도 예약은 하나만 만듭니다.
  for (let attempt = 0; attempt < 3; attempt++)
    assert.equal((await landing(live, 'kovan-notify', approval, true)).status, 200);
  assert.equal(shoots.get()?.n, Number(before) + 1);

  const order = db.prepare('SELECT * FROM landing_orders WHERE order_no=?').get(orderNo);
  assert.ok(order?.shoot_id);
  assert.equal(order.transaction_id, 'kovan:kovan-tid-1');
  assert.ok(order.approved_at);
  const shootId = String(order.shoot_id);
  // 비회원 결제도 예약한 고객은 남기지만 회원 주문으로 연결하지는 않습니다.
  assert.equal(
    order.customer_id,
    db.prepare('SELECT customer_id FROM shoots WHERE id=?').get(shootId)?.customer_id,
  );
  const shoot = db
    .prepare(
      `SELECT s.status,s.director_id,s.starts_at,s.total_amount,c.name,c.phone,o.customer_id AS member,
        o.sales_channel,o.package_price_krw,p.channel,p.state,p.provider,p.amount,p.provider_transaction_id
       FROM shoots s JOIN customers c ON c.id=s.customer_id JOIN orders o ON o.id=s.id
       JOIN payments p ON p.shoot_id=s.id AND p.kind='base' WHERE s.id=?`,
    )
    .get(shootId);
  assert.deepEqual(
    { ...shoot },
    {
      status: 'survey_pending',
      director_id: null,
      starts_at: null,
      total_amount: amount,
      name: '랜딩구매자',
      phone: '01077771234',
      member: null,
      sales_channel: 'pg',
      package_price_krw: 160000,
      channel: 'pg',
      state: 'confirmed',
      provider: 'kovan',
      amount,
      provider_transaction_id: 'kovan:kovan-tid-1',
    },
  );
  assert.deepEqual(
    db
      .prepare(
        'SELECT addon_id,quantity,unit_price FROM shoot_addons WHERE shoot_id=? ORDER BY addon_id',
      )
      .all(shootId)
      .map((row) => ({ ...row })),
    [
      { addon_id: 'hair', quantity: 1, unit_price: 70000 },
      { addon_id: 'rental', quantity: 2, unit_price: 25000 },
      { addon_id: 'shopping', quantity: 1, unit_price: 100000 },
    ],
  );
  const profile = JSON.parse(
    String(
      db.prepare('SELECT profile_json FROM shoot_workspace WHERE shoot_id=?').get(shootId)
        ?.profile_json,
    ),
  );
  assert.equal(profile.bookingName, '랜딩구매자');
  assert.equal(profile.privacyConsent, true);
  assert.equal(profile.landingOrder.orderNo, orderNo);
  assert.ok(profile.landingOrder.lines.some((line: { id: string }) => line.id === 'shopping'));

  // 디렉터 계정은 관리 화면의 고객 목록·고객 상세·보드에서 새 고객을 확인합니다.
  const session = await createSession(
    new Request('http://localhost/api/customers'),
    env,
    director,
    0,
  );
  assert.ok(session);
  const cookie = session.cookie.split(';')[0]!;
  const admin = (path: string) =>
    handleRequest(
      new Request('http://localhost/api/' + path, { headers: { Cookie: cookie } }),
      env,
    );

  const listed = await admin('customers?q=' + encodeURIComponent('랜딩구매자'));
  assert.equal(listed.status, 200);
  const list = JSON.stringify(await listed.json());
  assert.ok(list.includes('랜딩구매자'), list);
  assert.ok(list.includes(shootId), list);

  const customerId = String(
    db.prepare('SELECT customer_id FROM shoots WHERE id=?').get(shootId)?.customer_id,
  );
  const detail = await admin('customers/' + customerId);
  assert.equal(detail.status, 200);
  const customer = ((await detail.json()) as { data: { phone: string; shoot: { id: string } } })
    .data;
  assert.equal(customer.phone, '010-7777-1234');
  assert.equal(customer.shoot.id, shootId);

  const board = await admin('shoots/board');
  assert.equal(board.status, 200);
  const boardText = JSON.stringify(await board.json());
  assert.ok(boardText.includes(shootId), boardText.slice(0, 400));

  const shootDetail = await admin('shoots/' + shootId);
  assert.equal(shootDetail.status, 200);
  assert.ok(JSON.stringify(await shootDetail.json()).includes('랜딩구매자'));

  // 로그인하지 않은 요청은 관리 목록을 열 수 없습니다.
  assert.equal(
    (await handleRequest(new Request('http://localhost/api/customers'), env)).status,
    401,
  );
});

test('a signed Lucy approval books its issued order and a busy phone is flagged instead', async (context) => {
  const { env, db } = setup();
  context.after(() => db.close());
  context.mock.method(console, 'info', () => {});
  const warn = context.mock.method(console, 'warn', () => {});
  context.mock.method(globalThis, 'fetch', async (url: string) =>
    Response.json(
      url.endsWith('/ready')
        ? { resultCode: '0000', token: 'unused-test-token' }
        : { resultCode: '0000', paymentUrl: 'https://dev.lucypayments.com/window' },
    ),
  );
  const live = { ...env, ...lucy };
  async function issue(tel: string) {
    const response = await landing(live, 'checkout', {
      ...buyer,
      tel,
      pkg: 'one',
      'clothes-rental': 0,
      addons: [],
    });
    assert.equal(response.status, 200);
    return ((await response.json()) as { data: { orderNo: string } }).data.orderNo;
  }
  function notify(orderNo: string, tid: string) {
    const signature = createHmac('sha256', lucy.LUCY_NOTI_SECRET)
      .update([lucy.LUCY_MID, tid, 'auth', '95000', '20261216'].join('|'))
      .digest('hex');
    return landing(live, 'notify', {
      mid: lucy.LUCY_MID,
      tid,
      auth_no: 'auth',
      status: 'APPROVE',
      order_no: orderNo,
      reserved_index_1: 'one|0|0|',
      approve_amount: '95000',
      approve_date: '2026-12-16',
      signature,
    });
  }
  const first = await issue('01088881234');
  const second = await issue('01088881234');
  assert.equal((await notify(first, 'lucy-1')).status, 200);
  assert.equal((await notify(second, 'lucy-2')).status, 200);
  const rows = db
    .prepare(
      'SELECT order_no,shoot_id IS NOT NULL AS booked,booking_error,transaction_id FROM landing_orders ORDER BY order_no=?',
    )
    .all(second)
    .map((row) => ({ ...row }));
  assert.deepEqual(rows, [
    { order_no: first, booked: 1, booking_error: null, transaction_id: 'lucy-1' },
    { order_no: second, booked: 0, booking_error: 'ACTIVE_BOOKING', transaction_id: 'lucy-2' },
  ]);
  assert.equal(warn.mock.callCount(), 1);
  const payment = db
    .prepare(
      "SELECT p.provider,p.amount FROM payments p JOIN landing_orders l ON l.shoot_id=p.shoot_id WHERE l.order_no=? AND p.kind='base'",
    )
    .get(first);
  assert.deepEqual({ ...payment }, { provider: 'lucy', amount: 95000 });

  // 같은 서명의 전액 취소 통보는 재전송돼도 한 번만 반영하고 예약을 취소합니다.
  const cancelSignature = createHmac('sha256', lucy.LUCY_NOTI_SECRET)
    .update([lucy.LUCY_MID, 'lucy-1', 'auth', '95000', '20261217'].join('|'))
    .digest('hex');
  const cancel = {
    mid: lucy.LUCY_MID,
    tid: 'lucy-1',
    auth_no: 'auth',
    status: 'CANCEL',
    order_no: first,
    reserved_index_1: 'one|0|0|',
    approve_amount: '95000',
    approve_date: '2026-12-16',
    cancel_amount: '95000',
    cancel_date: '2026-12-17',
    signature: cancelSignature,
  };
  for (let i = 0; i < 2; i++) assert.equal((await landing(live, 'notify', cancel)).status, 200);
  assert.deepEqual(
    {
      ...db
        .prepare(
          `SELECT s.status,p.cancelled_amount FROM landing_orders l JOIN shoots s ON s.id=l.shoot_id
           JOIN payments p ON p.shoot_id=s.id AND p.kind='base' WHERE l.order_no=?`,
        )
        .get(first),
    },
    { status: 'cancelled', cancelled_amount: 95000 },
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM landing_order_cancellations').get()?.n, 1);
});

test('a member who joined with the same phone gets the landing order linked to the account', async (context) => {
  const { env, db } = setup();
  context.after(() => db.close());
  context.mock.method(console, 'info', () => {});
  const live = { ...env, ...kovan };
  db.exec(`INSERT INTO customers(id,name,phone,member_terms_agreed_at) VALUES('member-1','회원','01077771234','2026-12-16T00:00:00Z');
    INSERT INTO customer_social_accounts(id,customer_id,provider,provider_subject) VALUES('social-1','member-1','naver','naver-1');`);
  const { orderNo, form } = await kovanCheckout(live);
  assert.equal(
    (await landing(live, 'kovan-notify', kovanApproval(orderNo, form.fields), true)).status,
    200,
  );
  const linked = db
    .prepare(
      `SELECT l.customer_id AS landing,s.customer_id AS shoot,o.customer_id AS member,c.name
       FROM landing_orders l JOIN shoots s ON s.id=l.shoot_id JOIN orders o ON o.id=s.id
       JOIN customers c ON c.id=s.customer_id WHERE l.order_no=?`,
    )
    .get(orderNo);
  // 회원 이름은 결제 때 입력한 이름으로 바꾸지 않습니다.
  assert.deepEqual(
    { ...linked },
    { landing: 'member-1', shoot: 'member-1', member: 'member-1', name: '회원' },
  );
});

function kovanCancel(orderNo: string, orgTid: string, tid: string, amount: number) {
  return {
    RESULT_CODE: 'EC0000',
    TID: tid,
    ORG_TID: orgTid,
    ORDERNO: orderNo,
    MID: kovan.KOVAN_MID,
    CANCEL_AMT: String(amount),
    CHECK_HASH: createHmac('sha256', kovan.KOVAN_API_KEY)
      .update('EC0000' + tid + orderNo)
      .digest('base64'),
  };
}

test('landing order numbers follow MP-YYYYMMDD-NNN and count up within the day', async (context) => {
  const { env, db } = setup();
  context.after(() => db.close());
  context.mock.method(console, 'info', () => {});
  const live = { ...env, ...kovan };
  const first = await kovanCheckout(live);
  const second = await kovanCheckout(live);
  assert.match(first.orderNo, /^MP-\d{8}-001$/);
  assert.equal(second.orderNo, first.orderNo.replace(/-001$/, '-002'));
  assert.equal(first.form.fields.orderno, first.orderNo);
});

test('a verified full Kovan cancellation cancels the booking once and records the payment', async (context) => {
  const { env, db } = setup();
  context.after(() => db.close());
  context.mock.method(console, 'info', () => {});
  const live = { ...env, ...kovan };
  const { orderNo, amount, form } = await kovanCheckout(live);
  assert.equal(
    (await landing(live, 'kovan-notify', kovanApproval(orderNo, form.fields), true)).status,
    200,
  );
  const shootId = String(
    db.prepare('SELECT shoot_id FROM landing_orders WHERE order_no=?').get(orderNo)?.shoot_id,
  );
  db.prepare(
    "INSERT INTO slots(id,director_id,date,time,shoot_id) VALUES('slot-pg',(SELECT id FROM staff WHERE role='director' LIMIT 1),'2027-01-05','11:00',?)",
  ).run(shootId);

  // 서명이 없거나 다른 원거래의 취소는 반영하지 않습니다.
  const unsigned = { ...kovanCancel(orderNo, 'kovan-tid-1', 'cancel-1', amount), CHECK_HASH: '' };
  assert.equal((await landing(live, 'kovan-notify', unsigned, true)).status, 200);
  const other = kovanCancel(orderNo, 'other-tid', 'cancel-x', amount);
  assert.equal((await landing(live, 'kovan-notify', other, true)).status, 200);
  assert.equal(
    db.prepare('SELECT status FROM shoots WHERE id=?').get(shootId)?.status,
    'survey_pending',
  );

  const cancel = kovanCancel(orderNo, 'kovan-tid-1', 'cancel-1', amount);
  for (let i = 0; i < 2; i++)
    assert.equal((await landing(live, 'kovan-notify', cancel, true)).status, 200);
  assert.deepEqual(
    { ...db.prepare('SELECT status,cancelled_reason FROM shoots WHERE id=?').get(shootId) },
    { status: 'cancelled', cancelled_reason: '결제사 취소 통보' },
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM slots WHERE shoot_id=?').get(shootId)?.n, 0);
  assert.deepEqual(
    {
      ...db
        .prepare(
          'SELECT state,cancelled_amount,cancelled_at IS NOT NULL AS cancelled FROM payments WHERE shoot_id=?',
        )
        .get(shootId),
    },
    { state: 'confirmed', cancelled_amount: amount, cancelled: 1 },
  );
  assert.equal(
    db.prepare('SELECT cancelled_amount FROM landing_orders WHERE order_no=?').get(orderNo)
      ?.cancelled_amount,
    amount,
  );
  assert.equal(
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM timeline WHERE shoot_id=? AND to_status='cancelled' AND actor_id='system'",
      )
      .get(shootId)?.n,
    1,
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM landing_order_cancellations').get()?.n, 1);
});

test('a partial cancellation keeps the booking, and a cancellation before approval blocks it', async (context) => {
  const { env, db } = setup();
  context.after(() => db.close());
  context.mock.method(console, 'info', () => {});
  const live = { ...env, ...kovan };
  const paid = await kovanCheckout(live);
  await landing(live, 'kovan-notify', kovanApproval(paid.orderNo, paid.form.fields), true);
  const partial = kovanCancel(paid.orderNo, 'kovan-tid-1', 'cancel-p', 50000);
  assert.equal((await landing(live, 'kovan-notify', partial, true)).status, 200);
  const booked = db
    .prepare('SELECT shoot_id,cancelled_amount,cancelled_at FROM landing_orders WHERE order_no=?')
    .get(paid.orderNo);
  assert.equal(booked?.cancelled_amount, 50000);
  assert.equal(booked?.cancelled_at, null);
  assert.equal(
    db.prepare('SELECT status FROM shoots WHERE id=?').get(String(booked?.shoot_id))?.status,
    'survey_pending',
  );
  assert.match(
    String(
      db
        .prepare("SELECT reason FROM timeline WHERE shoot_id=? AND reason LIKE '%부분 취소%'")
        .get(String(booked?.shoot_id))?.reason,
    ),
    /부분 취소 50,000원/,
  );

  const early = await kovanCheckout(live, { tel: '010-5555-1234' });
  const cancel = kovanCancel(early.orderNo, 'kovan-tid-2', 'cancel-e', early.amount);
  assert.equal((await landing(live, 'kovan-notify', cancel, true)).status, 200);
  const approval = kovanApproval(early.orderNo, early.form.fields, 'kovan-tid-2');
  assert.equal((await landing(live, 'kovan-notify', approval, true)).status, 200);
  assert.equal(
    db.prepare('SELECT shoot_id FROM landing_orders WHERE order_no=?').get(early.orderNo)?.shoot_id,
    null,
  );
});

test('a signed-in member pays with the verified account and the order is linked to it', async (context) => {
  const { env, db } = setup();
  context.after(() => db.close());
  context.mock.method(console, 'info', () => {});
  const live = { ...env, ...kovan };
  db.prepare(
    "INSERT INTO customers(id,name,phone) VALUES('member-1','회원고객','01044445555')",
  ).run();
  db.prepare(
    "INSERT INTO customer_social_accounts(id,customer_id,provider,provider_subject) VALUES('sa-1','member-1','kakao','kakao-subject')",
  ).run();
  const session = await createSession(
    new Request(site + '/api/pay/checkout'),
    live,
    {
      kind: 'customer',
      id: 'member-1',
      customerId: 'member-1',
      name: '회원고객',
      role: 'customer',
    },
    0,
  );
  const cookie = String(session?.cookie).split(';')[0]!;
  const viewer = await handleRequest(
    new Request(site + '/api/pay/viewer', {
      headers: { 'X-Manspick-Surface': 'landing', Cookie: cookie },
    }),
    live,
  );
  assert.deepEqual(((await viewer.json()) as { data: unknown }).data, {
    signedIn: true,
    member: { name: '회원고객', phone: '01044445555' },
  });
  const guest = await handleRequest(
    new Request(site + '/api/pay/viewer', { headers: { 'X-Manspick-Surface': 'landing' } }),
    live,
  );
  assert.deepEqual(((await guest.json()) as { data: unknown }).data, {
    signedIn: false,
    member: null,
  });

  const response = await handleRequest(
    new Request(site + '/api/pay/checkout', {
      method: 'POST',
      headers: {
        'X-Manspick-Surface': 'landing',
        Origin: site,
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({ ...buyer, provider: 'kovan', name: '다른이름', tel: '01099998888' }),
    }),
    live,
  );
  assert.equal(response.status, 200);
  const { data } = (await response.json()) as {
    data: { orderNo: string; form: { fields: Record<string, string> } };
  };
  assert.deepEqual(
    {
      ...db
        .prepare('SELECT buyer_name,buyer_phone,customer_id FROM landing_orders WHERE order_no=?')
        .get(data.orderNo),
    },
    { buyer_name: '회원고객', buyer_phone: '01044445555', customer_id: 'member-1' },
  );
  await landing(live, 'kovan-notify', kovanApproval(data.orderNo, data.form.fields), true);
  const shootId = String(
    db.prepare('SELECT shoot_id FROM landing_orders WHERE order_no=?').get(data.orderNo)?.shoot_id,
  );
  assert.equal(
    db.prepare('SELECT customer_id FROM shoots WHERE id=?').get(shootId)?.customer_id,
    'member-1',
  );
  assert.equal(
    db.prepare('SELECT customer_id FROM orders WHERE id=?').get(shootId)?.customer_id,
    'member-1',
  );
});

test('a guest checkout keeps the service notification consent for the booking', async (context) => {
  const { env, db } = setup();
  context.after(() => db.close());
  context.mock.method(console, 'info', () => {});
  const live = { ...env, ...kovan };
  const { orderNo, form } = await kovanCheckout(live, { serviceNotificationConsent: true });
  assert.equal(
    db
      .prepare('SELECT service_notification_consent AS c FROM landing_orders WHERE order_no=?')
      .get(orderNo)?.c,
    1,
  );
  await landing(live, 'kovan-notify', kovanApproval(orderNo, form.fields), true);
  const shootId = String(
    db.prepare('SELECT shoot_id FROM landing_orders WHERE order_no=?').get(orderNo)?.shoot_id,
  );
  const profile = JSON.parse(
    String(
      db.prepare('SELECT profile_json FROM shoot_workspace WHERE shoot_id=?').get(shootId)
        ?.profile_json,
    ),
  );
  assert.equal(profile.serviceNotificationConsent, true);
});
