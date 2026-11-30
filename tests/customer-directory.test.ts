// 가입 회원만 조회하는 목록의 정렬·페이지 경계와 검색 조건에 맞는 예약의 연결을 검사합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { listCustomers } from '../apps/server/src/shoots/customers.ts';
import { setup } from './helpers/booking-db.ts';

const staff = { kind: 'staff', role: 'staff', id: 'demo-staff', name: '운영' } as const;

test('only signed-up customers appear across pages and filters, including members without bookings', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  db.exec(`
    INSERT INTO customers(id,name,phone) VALUES('new-member','새회원','01000001111');
    INSERT INTO customer_social_accounts(id,customer_id,provider,provider_subject,created_at) VALUES
      ('a','demo-customer-1','google','a','2026-01-01 12:00:00'),
      ('b','demo-customer-1','kakao','b','2026-11-01 12:00:00'),
      ('c','demo-customer-2','google','c','2026-07-01 12:00:00'),
      ('d','new-member','google','d','2026-07-01 12:00:00');
    UPDATE shoots SET created_at='2099-01-01' WHERE id='demo-payment';
    UPDATE shoots SET package_id='allday',package_snapshot='{"name":"올데이"}',
      starts_at='2080-01-15T03:00:00Z' WHERE id='demo-result';
  `);
  const page = new URLSearchParams({ limit: '1' });
  const ids: string[] = [];
  for (let i = 0; i < 3; i++) {
    const result = await listCustomers(env, staff, page);
    const [customer] = result.customers;
    assert.ok(customer);
    ids.push(customer.id);
    if (i === 0) {
      assert.equal(customer.joinedAt, '2026-07-01T12:00:00.000Z');
      assert.equal(customer.shoot, null);
      assert.equal(customer.phoneMasked, '010-****-1111');
    }
    if (i === 2) assert.equal(customer.joinedAt, '2026-01-01T12:00:00.000Z');
    if (i === 2) assert.equal(result.nextCursor, undefined);
    else {
      assert.ok(result.nextCursor);
      page.set('cursor', result.nextCursor);
    }
  }
  assert.deepEqual(ids, ['new-member', 'demo-customer-2', 'demo-customer-1']);
  for (const filter of ['q=최test', 'q=1004', 'packageId=allday', 'shootDate=2080-01-15']) {
    const result = await listCustomers(
      env,
      staff,
      new URLSearchParams(filter + '&includePackages=true'),
    );
    assert.deepEqual(result.customers, [], filter);
    assert.equal(result.nextCursor, undefined);
    assert.deepEqual(result.packages?.map((p) => p.id).sort(), ['hybrid', 'one']);
  }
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
    INSERT INTO shoot_workspace(shoot_id,profile_json) VALUES('demo-preparation','{"bookingName":"예약 별칭"}')
    ON CONFLICT(shoot_id) DO UPDATE SET profile_json=excluded.profile_json;
  `);
  const list = (query: string) => listCustomers(env, staff, new URLSearchParams(query));
  const unfiltered = await list('q=1001');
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
  assert.equal((await list('q=1002')).customers[0]?.id, 'demo-customer-1');
  assert.equal((await list('q=01000001002')).customers.length, 0);
  assert.equal((await list('q=예약 별칭&shootDate=2026-12-01')).customers.length, 0);
});
