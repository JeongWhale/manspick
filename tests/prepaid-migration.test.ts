// 기존 수동 입금 대기 건만 한 번 이관하고 일정과 결제 이력을 보존하는지 확인합니다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setup } from './helpers/booking-db.ts';

test('prepaid migration preserves slots, earlier receipts, cancelled orders and provider transactions', (t) => {
  const { db } = setup();
  t.after(() => db.close());
  db.exec(`
    UPDATE shoots SET status='payment_pending' WHERE id IN ('demo-payment','demo-selection');
    UPDATE shoots SET status='cancelled' WHERE id='demo-result';
    UPDATE payments SET state='pending',confirmed_at=NULL,held_until='2000-01-01'
      WHERE shoot_id IN ('demo-payment','demo-result','demo-selection');
    UPDATE payments SET provider='gateway',provider_transaction_id='gateway-reference'
      WHERE shoot_id='demo-selection';
    INSERT INTO requests(id,shoot_id,type,message) VALUES('old-report','demo-payment','deposit','원본');
  `);
  const receipts = () =>
    db.prepare('SELECT * FROM payments WHERE shoot_id!=? ORDER BY id').all('demo-payment');
  const slots = () => db.prepare('SELECT * FROM slots ORDER BY id').all();
  const before = { receipts: receipts(), slots: slots() };
  const migration = readFileSync(
    new URL('../infra/migrations/0033_prepaid_bookings.sql', import.meta.url),
    'utf8',
  );
  db.exec(migration);
  db.exec(migration);
  const migrated = db
    .prepare(
      `SELECT s.status,p.state,p.amount,p.held_until,p.provider FROM shoots s
    JOIN payments p ON p.shoot_id=s.id WHERE s.id='demo-payment'`,
    )
    .get();
  assert.deepEqual(
    { ...migrated },
    {
      status: 'survey_pending',
      state: 'confirmed',
      amount: 95000,
      held_until: null,
      provider: 'prepaid_registration',
    },
  );
  assert.deepEqual({ receipts: receipts(), slots: slots() }, before);
  assert.equal(
    db
      .prepare("SELECT COUNT(*) AS n FROM booking_events WHERE id='prepaid-booking-demo-payment'")
      .get()?.n,
    1,
  );
  assert.equal(
    db.prepare("SELECT message FROM requests WHERE id='old-report'").get()?.message,
    '원본',
  );
});
