// 공개 경로의 외부 플랫폼 접수가 직원 확인 전에는 결제 완료·알림이 되지 않고, 접수 제한과 재접수 기록이 남는지 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ShootBoardDTO, ShootDetail } from '@manspick/contracts';
import { datePlusDays, koreaDate } from '../packages/domain/src/index.ts';
import { bookedShootId, setup } from './helpers/booking-db.ts';
import { handleRequest } from './helpers/server.ts';

const origin = 'http://localhost:3002';
const channels = ['kmong', 'frip', 'soomgo', 'smartstore'];

function api(
  env: ReturnType<typeof setup>['env'],
  path: string,
  options: { method?: string; body?: unknown; cookie?: string; ip?: string; origin?: string } = {},
) {
  const headers = new Headers({ Origin: options.origin ?? origin });
  if (options.cookie) headers.set('Cookie', options.cookie);
  if (options.ip) headers.set('CF-Connecting-IP', options.ip);
  if (options.body !== undefined) headers.set('Content-Type', 'application/json');
  return handleRequest(
    new Request('http://localhost:8787' + path, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    }),
    env,
  );
}

function order(phone: string, paymentChannel: string, extra: object = {}) {
  return {
    name: '플랫폼 고객',
    phone,
    packageId: 'one',
    paymentChannel,
    platformNickname: '구매자',
    addons: [],
    timeOptions: [{ date: datePlusDays(koreaDate(new Date()), 15), time: '13:00' }],
    privacyConsent: true,
    serviceNotificationConsent: true,
    ...extra,
  };
}

async function login(env: ReturnType<typeof setup>['env'], role: string) {
  const response = await api(env, '/api/demo/session', { method: 'POST', body: { role } });
  assert.equal(response.status, 200);
  return response.headers.get('Set-Cookie')!.split(';')[0]!;
}

function basePayment(db: ReturnType<typeof setup>['db'], shootId: string) {
  return db
    .prepare(
      "SELECT state,confirmed_at,confirmed_by FROM payments WHERE shoot_id=? AND kind='base'",
    )
    .get(shootId) as { state: string; confirmed_at: string | null; confirmed_by: string | null };
}

test('anonymous external bookings never create a confirmed payment or start notifications', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  for (const [index, channel] of channels.entries()) {
    const phone = '0107300100' + index;
    const created = await api(env, '/api/bookings', {
      method: 'POST',
      // 공개 요청이 결제 상태나 등록 직원을 스스로 주장해도 무시해야 합니다.
      body: order(phone, channel, {
        state: 'confirmed',
        paymentState: 'confirmed',
        registeredBy: { id: 'demo-admin', kind: 'staff', role: 'admin', name: '사칭' },
      }),
    });
    assert.equal(created.status, 201, await created.clone().text());
    const shootId = bookedShootId(db, phone);
    assert.deepEqual(
      { ...basePayment(db, shootId) },
      { state: 'pending', confirmed_at: null, confirmed_by: null },
    );
    assert.equal(
      db
        .prepare("SELECT COUNT(*) AS n FROM notifications WHERE shoot_id=? AND kind='booking'")
        .get(shootId)?.n,
      0,
    );
  }
  assert.equal(
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM payments p JOIN shoots s ON s.id=p.shoot_id
         JOIN customers c ON c.id=s.customer_id WHERE c.phone LIKE '0107300100%' AND p.state='confirmed'`,
      )
      .get()?.n,
    0,
  );
});

test('staff-registered external bookings stay confirmed with the registering actor', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const staff = await login(env, 'staff');
  const phone = '01073001010';
  const created = await api(env, '/api/staff/bookings', {
    method: 'POST',
    cookie: staff,
    body: order(phone, 'kmong'),
  });
  assert.equal(created.status, 201, await created.clone().text());
  const shootId = bookedShootId(db, phone);
  assert.equal(basePayment(db, shootId).state, 'confirmed');
  assert.ok(basePayment(db, shootId).confirmed_at);
  assert.equal(
    db.prepare("SELECT body FROM notifications WHERE shoot_id=? AND kind='booking'").get(shootId)
      ?.body,
    '예약 접수 완료',
  );
});

test('staff confirm a pending platform order once and only staff may do so', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const phone = '01073001020';
  assert.equal(
    (await api(env, '/api/bookings', { method: 'POST', body: order(phone, 'soomgo') })).status,
    201,
  );
  const shootId = bookedShootId(db, phone);
  const staff = await login(env, 'staff');

  const detail = async () => {
    const response = await api(env, `/api/shoots/${shootId}`, { cookie: staff });
    assert.equal(response.status, 200);
    return ((await response.json()) as { data: ShootDetail }).data;
  };
  const pending = await detail();
  assert.equal(pending.paymentState, 'pending');
  assert.ok(pending.capabilities.includes('confirm_platform_payment'));

  // 결제 확인 대기 예약은 진행 보드의 단계 밖 열에 보여야 직원이 처리할 수 있습니다.
  const board = await api(env, '/api/shoots/board?kanban=true', { cookie: staff });
  assert.equal(board.status, 200, await board.clone().text());
  const row = ((await board.json()) as { data: ShootBoardDTO }).data.shoots.find(
    (item) => item.id === shootId,
  );
  assert.ok(row, 'pending platform orders must be visible on the kanban board');
  assert.equal(row.boardStage, null);
  assert.equal(row.paymentState, 'pending');

  const issued = await api(env, '/api/auth/customer-link/' + shootId, {
    method: 'POST',
    cookie: staff,
  });
  assert.equal(issued.status, 200);
  const token = new URL(((await issued.json()) as { data: { url: string } }).data.url).pathname
    .split('/')
    .at(-1)!;
  const verified = await api(env, '/api/auth/customer', {
    method: 'POST',
    body: { token, last4: phone.slice(-4) },
  });
  assert.equal(verified.status, 200);
  const customer = verified.headers.get('Set-Cookie')!.split(';')[0]!;
  const confirm = (cookie: string) =>
    api(env, `/api/shoots/${shootId}/actions`, {
      method: 'POST',
      cookie,
      body: { type: 'confirm_platform_payment' },
    });
  assert.equal((await confirm(customer)).status, 403);
  assert.equal(basePayment(db, shootId).state, 'pending');

  const confirmed = await confirm(staff);
  assert.equal(confirmed.status, 200, await confirmed.clone().text());
  const payment = basePayment(db, shootId);
  assert.equal(payment.state, 'confirmed');
  assert.ok(payment.confirmed_at);
  assert.equal(payment.confirmed_by, 'demo-staff');
  const after = ((await confirmed.json()) as { data: ShootDetail }).data;
  assert.equal(after.paymentState, 'confirmed');
  assert.equal(after.capabilities.includes('confirm_platform_payment'), false);
  assert.equal(
    db
      .prepare('SELECT actor_id FROM timeline WHERE shoot_id=? AND reason=?')
      .get(shootId, '숨고 결제 확인 완료')?.actor_id,
    'demo-staff',
  );

  const again = await confirm(staff);
  assert.equal(again.status, 409);
  assert.equal(
    ((await again.json()) as { error: { code: string } }).error.code,
    'PAYMENT_NOT_PENDING',
  );
  assert.equal(
    db
      .prepare("SELECT COUNT(*) AS n FROM notifications WHERE shoot_id=? AND kind='booking'")
      .get(shootId)?.n,
    1,
  );
});

test('a dropped resubmission for an active number keeps the same response and leaves a staff record', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  env.LOCAL_DEMO = 'false';
  const phone = '01073001030';
  const submit = (time: string) =>
    api(env, '/api/bookings', {
      method: 'POST',
      origin: 'http://localhost:8787',
      body: {
        ...order(phone, 'kmong'),
        timeOptions: [{ date: datePlusDays(koreaDate(new Date()), 15), time }],
      },
    });
  const first = await submit('13:00');
  assert.equal(first.status, 201);
  const accepted = await first.json();
  const shootId = bookedShootId(db, phone);
  const records = () =>
    db
      .prepare(
        "SELECT actor_id,reason FROM timeline WHERE shoot_id=? AND reason LIKE '같은 연락처%'",
      )
      .all(shootId);
  assert.equal(records().length, 0);
  for (const time of ['15:00', '17:00']) {
    const repeated = await submit(time);
    assert.equal(repeated.status, 201);
    assert.deepEqual(await repeated.json(), accepted);
  }
  assert.equal(
    db
      .prepare(
        'SELECT COUNT(*) AS n FROM shoots s JOIN customers c ON c.id=s.customer_id WHERE c.phone=?',
      )
      .get(phone)?.n,
    1,
  );
  // 같은 예약에는 한 시간에 한 번만 남겨 반복 요청으로 이력이 가득 차지 않게 합니다.
  assert.deepEqual(
    records().map((row) => ({ ...row })),
    [
      {
        actor_id: 'system',
        reason:
          '같은 연락처로 새 예약 접수 시도 · 진행 중인 예약이 있어 저장하지 않음 · 결제 경로 kmong',
      },
    ],
  );
});

test('public booking submissions are limited to twenty per address every ten minutes', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const phone = '01073001040';
  const submit = (ip: string) =>
    api(env, '/api/bookings', { method: 'POST', ip, body: order(phone, 'frip') });
  for (let attempt = 1; attempt <= 20; attempt++)
    assert.equal((await submit('198.51.100.7')).status, 201, `attempt ${attempt}`);
  const limited = await submit('198.51.100.7');
  assert.equal(limited.status, 429);
  assert.equal(((await limited.json()) as { error: { code: string } }).error.code, 'RATE_LIMITED');
  // 다른 주소는 같은 시간대에도 접수할 수 있습니다.
  assert.equal((await submit('198.51.100.8')).status, 201);
  // 제한 시간이 지나면 같은 주소의 횟수를 다시 셉니다.
  db.prepare("UPDATE rate_limits SET resets_at=? WHERE key LIKE 'start:%'").run(
    new Date(Date.now() - 1000).toISOString(),
  );
  assert.equal((await submit('198.51.100.7')).status, 201);
  assert.equal(
    db
      .prepare(
        'SELECT COUNT(*) AS n FROM shoots s JOIN customers c ON c.id=s.customer_id WHERE c.phone=?',
      )
      .get(phone)?.n,
    1,
  );
});
