// 가입 순서와 페이지 경계, 미가입 고객과 검색 조건에 맞는 예약의 연결을 검사합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { CustomerDirectoryEntryDTO } from '@manspick/contracts';
import { createSession } from '../apps/server/src/security/sessions.ts';
import { staffDemoEnvironment } from '../apps/server/src/security/staff-fixtures.ts';
import { getCustomer, listCustomers } from '../apps/server/src/shoots/customers.ts';
import { customerBookingHistory } from '../apps/server/src/shoots/history.ts';
import { listBoardShoots, listShoots, shootDetail } from '../apps/server/src/shoots/queries.ts';
import { setup } from './helpers/booking-db.ts';
import { handleRequest } from './helpers/server.ts';

const staff = { kind: 'staff', role: 'staff', id: 'demo-staff', name: '운영' } as const;

test('staff customer URLs resolve only that customer’s latest or selected booking', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  db.exec(`
    UPDATE orders SET customer_id='demo-customer-1' WHERE id='demo-preparation';
    UPDATE bookings SET created_at='2099-01-01' WHERE id='demo-payment';
    UPDATE shoots SET status='cancelled' WHERE id='demo-payment';
    INSERT INTO customers(id,name,phone) VALUES('no-booking','새 회원','01055551234');
  `);
  const url = 'http://localhost/api/customers/';
  const customer = {
    kind: 'customer',
    role: 'customer',
    id: 'demo-payment',
    name: '고객',
  } as const;
  const cookie = async (actor: typeof staff | typeof customer, version: number) => {
    const session = await createSession(new Request(url), env, actor, version);
    assert.ok(session);
    return session.cookie.split(';')[0]!;
  };
  const staffCookie = await cookie(staff, 0);
  const request = (path: string, value = staffCookie) =>
    handleRequest(new Request(url + path, { headers: { Cookie: value } }), env);
  async function readCustomer(path: string) {
    const response = await request(path);
    assert.equal(response.status, 200);
    return ((await response.json()) as { data: CustomerDirectoryEntryDTO }).data;
  }

  assert.equal((await readCustomer('demo-customer-1')).shoot?.id, 'demo-payment');
  assert.equal(
    (await readCustomer('demo-customer-1?shoot=demo-preparation')).shoot?.id,
    'demo-preparation',
  );
  assert.deepEqual(await readCustomer('no-booking'), {
    id: 'no-booking',
    name: '새 회원',
    phoneMasked: '010-****-1234',
    phone: '010-5555-1234',
    joinedAt: null,
    shoot: null,
  });
  for (const path of [
    'missing-customer',
    'demo-customer-2?shoot=demo-preparation',
    'no-booking?shoot=demo-payment',
    'demo-customer-1?shoot=',
  ]) {
    assert.equal((await request(path)).status, 404);
  }
  assert.equal((await request('demo-customer-1', '')).status, 401);
  assert.equal((await request('demo-customer-1', await cookie(customer, 1))).status, 403);
  for (const list of [
    await listShoots(env, staff),
    await listBoardShoots(env, staff, new URLSearchParams()),
  ]) {
    assert.equal(
      list.shoots.find(({ id }) => id === 'demo-preparation')?.customerId,
      'demo-customer-1',
    );
  }
  assert.equal(
    (await shootDetail(env, staff, 'demo-preparation', false)).customerId,
    'demo-customer-1',
  );
  assert.equal((await shootDetail(env, customer, 'demo-payment', false)).customerId, undefined);
  const workspace = staffDemoEnvironment(env);
  assert.equal(
    (await getCustomer(workspace, staff, 'demo-page-survey-customer', null)).shoot?.id,
    'demo-page-survey',
  );
  await assert.rejects(getCustomer(workspace, staff, 'no-booking', null), { code: 'NOT_FOUND' });
});

test('first signup determines customer order, including members without bookings and guests after members', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  db.exec(`
    INSERT INTO customers(id,name,phone) VALUES('new-member','새회원','01000001111');
    INSERT INTO customers(id,name,phone) VALUES('temp-contact','임시 고객','01000002222');
    INSERT INTO customer_social_accounts(id,customer_id,provider,provider_subject,created_at) VALUES
      ('a','demo-customer-1','google','a','2026-01-01 12:00:00'),
      ('b','demo-customer-1','kakao','b','2026-11-01 12:00:00'),
      ('c','demo-customer-2','google','c','2026-07-01 12:00:00'),
      ('d','new-member','google','d','2026-07-01 12:00:00');
    UPDATE shoots SET created_at='2099-01-01' WHERE id='demo-payment';
  `);
  const page = new URLSearchParams({ limit: '1' });
  const ids: string[] = [];
  for (let i = 0; i < 6; i++) {
    const result = await listCustomers(env, staff, page);
    const [customer] = result.customers;
    assert.ok(customer);
    ids.push(customer.id);
    if (i === 0) {
      assert.equal(customer.joinedAt, '2026-07-01T12:00:00.000Z');
      assert.equal(customer.shoot, null);
      assert.equal(customer.phoneMasked, '010-****-1111');
      assert.equal(customer.phone, '010-0000-1111');
    }
    if (i === 2) assert.equal(customer.joinedAt, '2026-01-01T12:00:00.000Z');
    if (i > 2) assert.equal(customer.joinedAt, null);
    if (i === 5) assert.equal(result.nextCursor, undefined);
    else {
      assert.ok(result.nextCursor);
      page.set('cursor', result.nextCursor);
    }
  }
  assert.deepEqual(ids, [
    'new-member',
    'demo-customer-2',
    'demo-customer-1',
    'temp-contact',
    'demo-customer-4',
    'demo-customer-3',
  ]);
  const temporary = await listCustomers(env, staff, new URLSearchParams({ q: '임시 고객' }));
  assert.deepEqual(temporary.customers, [
    {
      id: 'temp-contact',
      name: '임시 고객',
      phone: '010-0000-2222',
      phoneMasked: '010-****-2222',
      joinedAt: null,
      shoot: null,
    },
  ]);
  await assert.rejects(listCustomers(env, { ...staff, kind: 'customer', role: 'customer' }, page), {
    code: 'FORBIDDEN',
  });
});

test('search keeps the latest matching booking, including orders authenticated under an existing member', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  db.exec(`
    INSERT INTO customer_social_accounts(id,customer_id,provider,provider_subject)
    VALUES('account','demo-customer-1','google','google-1');
    UPDATE orders SET customer_id='demo-customer-1' WHERE id='demo-preparation';
    UPDATE shoots SET starts_at='2026-12-01T15:00:00Z',created_at='2000-01-01' WHERE id='demo-preparation';
    UPDATE shoots SET created_at='2099-01-01' WHERE id='demo-payment';
    UPDATE shoots SET status='cancelled' WHERE id='demo-result';
    UPDATE bookings SET created_at='2099-01-01' WHERE id='demo-payment';
    INSERT INTO shoot_workspace(shoot_id,profile_json) VALUES('demo-preparation','{"bookingName":"예약 별칭"}')
    ON CONFLICT(shoot_id) DO UPDATE SET profile_json=excluded.profile_json;
  `);
  const list = (query: string) => listCustomers(env, staff, new URLSearchParams(query));
  const unfiltered = await list('q=1001');
  assert.equal(unfiltered.customers[0]?.phone, '010-0000-1001');
  assert.deepEqual(
    unfiltered.customers.map((c) => c.shoot?.id),
    ['demo-payment'],
  );
  const filtered = await list(
    'q=예약 별칭&shootDate=2026-12-02&packageId=hybrid&includePackages=true',
  );
  assert.deepEqual(
    filtered.customers.map((c) => [c.id, c.shoot?.id, c.shoot?.startsAt]),
    [['demo-customer-1', 'demo-preparation', '2026-12-01T15:00:00Z']],
  );
  assert.deepEqual(filtered.packages?.map((p) => p.id).sort(), ['hybrid', 'one']);
  assert.deepEqual(
    (await list('q=1002')).customers.map((c) => c.id),
    ['demo-customer-1'],
  );
  assert.deepEqual((await list('q=1004')).customers, []);
  assert.equal((await list('q=01000001002')).customers.length, 0);
  assert.equal((await list('q=예약 별칭&shootDate=2026-12-01')).customers.length, 0);
});

test('customer search opens the newest reservation including cancellations while booking filters keep their match', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  db.exec(`
    UPDATE orders SET customer_id='demo-customer-2',package_name='마지막 주문' WHERE id='demo-payment';
    UPDATE shoots SET starts_at='2029-03-03T05:00:00Z',status='cancelled',created_at='2020-01-01' WHERE id='demo-payment';
    UPDATE bookings SET created_at='2030-01-01' WHERE id='demo-payment';
    UPDATE shoots SET starts_at='2029-02-01T05:00:00Z',created_at='2031-01-01' WHERE id='demo-preparation';
    UPDATE bookings SET created_at='2029-01-01' WHERE id='demo-preparation';
    INSERT INTO shoot_workspace(shoot_id,profile_json) VALUES('demo-preparation','{"bookingName":"이전 예약자"}')
      ON CONFLICT(shoot_id) DO UPDATE SET profile_json=excluded.profile_json;
  `);
  const list = async (query: string) =>
    (await listCustomers(env, staff, new URLSearchParams(query))).customers.find(
      (c) => c.id === 'demo-customer-2',
    )?.shoot;
  const [latest] = (
    await customerBookingHistory(env, staff, 'demo-preparation', new URLSearchParams())
  ).bookings;
  assert.equal(latest?.id, 'demo-payment');
  for (const query of ['', 'q=1002', 'q=이전 예약자']) {
    assert.deepEqual(await list(query), {
      id: 'demo-payment',
      packageName: '마지막 주문',
      startsAt: '2029-03-03T05:00:00Z',
    });
  }
  assert.equal((await list('packageId=hybrid'))?.id, 'demo-preparation');
  assert.equal((await list('shootDate=2029-02-01'))?.id, 'demo-preparation');
  assert.equal(await list('shootDate=2029-03-03'), undefined);
});
