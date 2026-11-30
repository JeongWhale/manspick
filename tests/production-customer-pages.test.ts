// 운영용 체험 예약을 다시 넣거나 기존 데이터와 충돌할 때 입력과 실거래를 보호하는지 검사합니다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { DatabaseSync } from 'node:sqlite';
import { LocalD1 } from './helpers/local-d1.ts';

const seed = readFileSync(
  new URL('../infra/fixtures/production-customer-pages.sql', import.meta.url),
  'utf8',
);

function applySeed(db: DatabaseSync) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(seed);
    db.exec('COMMIT');
  } catch (cause) {
    db.exec('ROLLBACK');
    throw cause;
  }
}

function operationalCounts(db: DatabaseSync) {
  return db
    .prepare(
      `SELECT
    (SELECT count(*) FROM staff) AS staff,
    (SELECT count(*) FROM payments) AS payments,
    (SELECT sum(total_amount_krw) FROM orders) AS sales,
    (SELECT count(*) FROM slots) AS slots,
    (SELECT count(*) FROM booking_confirmations) AS confirmations,
    (SELECT count(*) FROM booking_time_options) AS time_options,
    (SELECT count(*) FROM booking_staff) AS assignments,
    (SELECT count(*) FROM notifications) AS notifications,
    (SELECT count(*) FROM booking_link_notifications) AS link_notifications,
    (SELECT count(*) FROM staff_notifications) AS staff_notifications`,
    )
    .get();
}

test('production customer fixtures preserve survey edits and rotated links with no payments, staff, or occupancy', () => {
  const db = new LocalD1().database;
  const before = operationalCounts(db);
  applySeed(db);
  const rows = db
    .prepare(
      `SELECT s.id, s.status, v.submitted_at FROM shoots s
    JOIN booking_surveys v ON v.booking_id=s.id WHERE s.id IN ('demo-page-survey','demo-page-prep') ORDER BY s.id`,
    )
    .all();
  assert.deepEqual(
    rows.map((row) => [row.id, row.status, row.submitted_at !== null]),
    [
      ['demo-page-prep', 'preparing', true],
      ['demo-page-survey', 'survey_pending', false],
    ],
  );
  db.exec(`UPDATE booking_surveys SET answers_json='{"occupation":"photographer"}' WHERE booking_id='demo-page-survey';
    UPDATE shoots SET access_token_hash='rotated' WHERE id='demo-page-survey'`);
  applySeed(db);
  assert.equal(
    db.prepare("SELECT answers_json FROM booking_surveys WHERE booking_id='demo-page-survey'").get()
      ?.answers_json,
    '{"occupation":"photographer"}',
  );
  assert.equal(
    db.prepare("SELECT access_token_hash FROM shoots WHERE id='demo-page-survey'").get()
      ?.access_token_hash,
    'rotated',
  );
  assert.deepEqual(operationalCounts(db), before);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();
});

test('fixture collisions reject both bookings and leave existing customers, staff, and orders intact', () => {
  const conflicts = [
    "INSERT INTO customers(id,name,phone) VALUES('existing-customer','Existing','01000011002')",
    "INSERT INTO customers(id,name,phone) VALUES('demo-page-prep-customer','Existing','01055551111')",
    "INSERT INTO staff(id,name,email,role) VALUES('demo-page-prep','Existing','existing@example.invalid','staff')",
    `INSERT INTO orders(id,package_id,total_amount_krw,created_at,updated_at)
       VALUES('demo-page-prep','one',12345,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`,
    `INSERT INTO customers(id,name,phone) VALUES('demo-page-prep-customer','강test','01000011002');
     INSERT INTO shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount)
       VALUES('demo-page-prep','demo-page-prep-customer','unrelated','preparing','hybrid','{}',12345)`,
  ];
  for (const sql of conflicts) {
    const db = new LocalD1().database;
    db.exec(sql);
    const before = operationalCounts(db);
    assert.throws(() => applySeed(db), /CHECK constraint failed/);
    assert.deepEqual(operationalCounts(db), before);
    assert.equal(
      db.prepare("SELECT id FROM customers WHERE id='demo-page-survey-customer'").get(),
      undefined,
    );
    assert.equal(
      db.prepare("SELECT id FROM mutation_guards WHERE id='seed-production-customer-pages'").get(),
      undefined,
    );
    db.close();
  }
});
