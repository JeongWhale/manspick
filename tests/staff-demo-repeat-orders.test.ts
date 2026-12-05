// 반복 주문 체험 데이터의 고객 검색·예약별 단계·재실행 및 운영 공간 격리를 확인합니다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { staffDemoEnvironment } from '../apps/server/src/security/staff-fixtures.ts';
import { listCustomers } from '../apps/server/src/shoots/customers.ts';
import { customerBookingHistory } from '../apps/server/src/shoots/history.ts';
import { shootDetail } from '../apps/server/src/shoots/queries.ts';
import { setup } from './helpers/booking-db.ts';

const fixture = readFileSync(
  new URL('../infra/fixtures/staff-demo-repeat-orders.sql', import.meta.url),
  'utf8',
);
const staff = { kind: 'staff', role: 'staff', id: 'demo-staff', name: '운영' } as const;

test('반복 주문 고객을 검색하면 각 주문의 실제 촬영 단계와 메모가 보인다', async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  db.exec(fixture);
  db.exec(
    "UPDATE staff_demo_customers SET name='3번주문유저' WHERE id IN ('demo-repeat-customer-3','demo-repeat-contact-3-2')",
  );
  db.exec(fixture);
  assert.equal(
    db.prepare("SELECT name FROM staff_demo_customers WHERE id='demo-repeat-contact-3-2'").get()
      ?.name,
    '3번째 주문유저',
  );
  const demo = staffDemoEnvironment(env);
  for (const [total, stages] of [
    [2, [2, 6]],
    [3, [1, 2, 6]],
    [4, [2, 4, 5, 6]],
  ] as const) {
    const name = total + '번째 주문유저';
    const [entry] = (await listCustomers(demo, staff, new URLSearchParams({ q: name }))).customers;
    assert.equal(entry?.name, name);
    assert.equal(entry.id, 'demo-repeat-customer-' + total);
    const latest = 'demo-repeat-' + total + '-' + total;
    assert.equal(entry.shoot?.id, latest);
    const { bookings } = await customerBookingHistory(
      demo,
      staff,
      latest,
      new URLSearchParams({ limit: '10' }),
    );
    assert.deepEqual(
      bookings.map(({ boardStage }) => boardStage),
      stages,
    );
    assert.equal(new Set(bookings.map(({ id }) => id)).size, total);
  }
  assert.equal((await shootDetail(demo, staff, 'demo-repeat-3-3', false)).notes.length, 2);
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM orders WHERE id GLOB 'demo-repeat-*'").get()?.n,
    0,
  );
  assert.equal(
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM staff_demo_payments WHERE shoot_id GLOB 'demo-repeat-*' AND provider='test_checkout'",
      )
      .get()?.n,
    9,
  );
  db.exec(
    "UPDATE staff_demo_booking_notes SET text='직원이 편집한 내용' WHERE id='demo-repeat-3-3-note-1'",
  );
  db.exec(fixture);
  assert.equal(
    db.prepare("SELECT text FROM staff_demo_booking_notes WHERE id='demo-repeat-3-3-note-1'").get()
      ?.text,
    '직원이 편집한 내용',
  );

  db.exec(
    "INSERT INTO customers(id,name,phone) VALUES('demo-schedule-customer-2','일정 테스트','01000006202')",
  );
  db.exec(fixture.replaceAll('staff_demo_', ''));
  const local = await customerBookingHistory(
    env,
    staff,
    'demo-repeat-3-3',
    new URLSearchParams({ limit: '10' }),
  );
  assert.deepEqual(
    local.bookings.map(({ boardStage }) => boardStage),
    [1, 2, 6],
  );
});
