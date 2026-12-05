// 업무별 응답의 범위와 예약 소유권, 오래된 설문 및 메모 재시도를 검증합니다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Actor } from '@manspick/contracts';
import { setup } from './helpers/booking-db.ts';
import {
  bookingOverview,
  saveBookingSurvey,
  saveBookingNote,
} from '../apps/server/src/shoots/booking-resources.ts';

const booking = 'demo-preparation';
const customer: Actor = {
  id: booking,
  kind: 'customer',
  role: 'customer',
  shootId: booking,
  name: '고객',
};
const staff: Actor = { id: 'demo-staff', kind: 'staff', role: 'staff', name: '운영' };

test('survey cleanup preserves other answers and edit history in both workspaces', (t) => {
  const { db } = setup();
  t.after(() => db.close());
  const migration = readFileSync(
    new URL('../infra/migrations/0032_remove_survey_first_impression.sql', import.meta.url),
    'utf8',
  );
  for (const prefix of ['', 'staff_demo_']) {
    const id = String(db.prepare(`SELECT id FROM ${prefix}shoots LIMIT 1`).get()?.id);
    const table = `${prefix}booking_surveys`;
    const prior = { firstImpression: prefix ? null : 5, purposes: ['프로필'], age: 31 };
    db.prepare(
      `INSERT OR REPLACE INTO ${table}(booking_id,answers_json,page_done_json,submitted_at,updated_at,revision)
       VALUES(?,?,'[1,2,3,4]','2026-11-20','2026-11-21',7)`,
    ).run(id, JSON.stringify(prior));
  }
  const snapshot = (prefix: string) =>
    db
      .prepare(
        `SELECT v.rowid,v.page_done_json,v.submitted_at,v.updated_at,v.revision,
              (SELECT COUNT(*) FROM ${prefix}analytics_events) AS events
       FROM ${prefix}booking_surveys v WHERE v.booking_id=(SELECT id FROM ${prefix}shoots LIMIT 1)`,
      )
      .get();
  const before = ['', 'staff_demo_'].map(snapshot);
  db.exec(migration);
  db.exec(migration);
  for (const [index, prefix] of ['', 'staff_demo_'].entries()) {
    assert.deepEqual(snapshot(prefix), before[index]);
    const row = db
      .prepare(
        `SELECT answers_json FROM ${prefix}booking_surveys WHERE booking_id=(SELECT id FROM ${prefix}shoots LIMIT 1)`,
      )
      .get();
    assert.deepEqual(JSON.parse(String(row?.answers_json)), { purposes: ['프로필'], age: 31 });
  }
});

test('overview omits private detail and rejects a different booking', async () => {
  const { env } = setup();
  const result = await bookingOverview(env, customer, booking);
  assert.equal(result.id, booking);
  for (const key of ['uploads', 'timeline', 'notes', 'assignmentCandidates', 'answers'])
    assert.ok(!(key in result));
  assert.ok(!result.survey || !('answers' in result.survey));
  await assert.rejects(bookingOverview(env, customer, 'demo-payment'), { code: 'NOT_FOUND' });
});

test('survey retries discard the retired rating and stale tabs cannot overwrite other answers', async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const input = { revision: 0, answers: { occupation: '학생', firstImpression: 5 }, pageDone: [1] };
  const saved = await saveBookingSurvey(env, customer, booking, input, false);
  assert.deepEqual(saved.survey.answers, { occupation: '학생' });
  const stored = db
    .prepare('SELECT answers_json FROM booking_surveys WHERE booking_id=?')
    .get(booking);
  assert.deepEqual(JSON.parse(String(stored?.answers_json)), { occupation: '학생' });
  assert.equal(saved.survey.revision, 1);
  const retry = await saveBookingSurvey(env, customer, booking, input, false);
  assert.deepEqual(retry, saved);
  await assert.rejects(
    saveBookingSurvey(env, customer, booking, { ...input, answers: {} }, false),
    { status: 409 },
  );
  await assert.rejects(saveBookingSurvey(env, staff, booking, input, false), { status: 403 });
});

test('a survey edit between validation and commit preserves the newer draft', async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const first = await saveBookingSurvey(
    env,
    customer,
    booking,
    { revision: 0, answers: { age: 24 }, pageDone: [] },
    false,
  );
  const d1 = env.DB as unknown as { beforeBatch?: () => Promise<void> };
  d1.beforeBatch = async () => {
    delete d1.beforeBatch;
    db.prepare('UPDATE surveys SET answers_json=? WHERE shoot_id=?').run('{"age":26}', booking);
  };
  await assert.rejects(
    saveBookingSurvey(
      env,
      customer,
      booking,
      { revision: first.survey.revision, answers: { age: 25 }, pageDone: [] },
      false,
    ),
    { status: 409 },
  );
  assert.equal(
    db.prepare('SELECT answers_json FROM booking_surveys WHERE booking_id=?').get(booking)
      ?.answers_json,
    '{"age":26}',
  );
});

test('an internal note retry returns its own row without another timeline entry', async () => {
  const { env, db } = setup();
  const key = crypto.randomUUID();
  const first = await saveBookingNote(env, staff, booking, key, { text: '확인 완료' });
  assert.equal(first.note.text, '확인 완료');
  assert.deepEqual(await saveBookingNote(env, staff, booking, key, { text: '확인 완료' }), first);
  await assert.rejects(saveBookingNote(env, staff, booking, key, { text: '다른 메모' }), {
    status: 409,
  });
  await assert.rejects(saveBookingNote(env, customer, booking, key, { text: '확인 완료' }), {
    status: 403,
  });
  assert.equal(
    db
      .prepare("SELECT COUNT(*) n FROM timeline WHERE shoot_id=? AND reason='내부 메모 추가'")
      .get(booking)?.n,
    1,
  );
});
