// 실제 예약 스키마로 확인 필요 목록의 기준 시각, 완료 제외와 체험 데이터 격리를 검사합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { staffDemoStorage } from '../apps/server/src/database/staff-demo-storage.ts';
import { schedule } from '../apps/server/src/shoots/schedule.ts';
import { setup } from './helpers/booking-db.ts';

const staff = { kind: 'staff', id: 'demo-staff', name: '운영', role: 'staff' } as const;

test('확인 필요 예약은 최근 20건 및 조회 주와 독립적이고, 경과 시각이 오래된 순으로 정렬된다', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  function booking(id: string, submitted: string | null, options: string[]) {
    db.prepare("INSERT INTO customers(id,name,phone) VALUES(?,'예약 고객',?)").run(id, id);
    db.prepare(
      `INSERT INTO shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,
         total_amount,director_id,created_at)
       VALUES(?,?,?,'survey_pending','one','{"name":"판매 상품"}',95000,'demo-director',?)`,
    ).run(id, id, id, id.startsWith('new-') ? '2021-01-01' : '2000-01-01');
    db.prepare(
      "INSERT INTO payments(id,shoot_id,kind,channel,amount,state) VALUES(?,?,'base','bank',95000,'confirmed')",
    ).run(id, id);
    db.prepare('INSERT INTO surveys(shoot_id,submitted_at) VALUES(?,?)').run(id, submitted);
    for (const [index, start] of options.entries()) {
      db.prepare('INSERT INTO booking_time_options(id,booking_id,starts_at) VALUES(?,?,?)').run(
        id + '-' + index,
        id,
        start,
      );
    }
  }
  const submitted = '2009-01-01 15:00:00';
  const future = '2099-01-01T15:00:00+09:00';
  booking('queue-a', submitted, [future]);
  booking('queue-b', submitted, []);
  booking('queue-expired', submitted, ['2010-02-03T07:00:00+09:00', '2010-02-02T23:00:00Z']);
  booking('queue-expired-no-survey', null, ['2010-02-05T23:00:00Z']);
  booking('queue-partially-expired', null, ['2010-01-01T10:00:00Z', future]);
  booking('queue-confirmed', submitted, [future]);
  db.prepare(
    `INSERT INTO booking_confirmations(booking_id,option_id,confirmed_by_staff_id,location,confirmed_at,occupancy_starts_at,occupancy_ends_at)
     VALUES('queue-confirmed','queue-confirmed-0','demo-director','스튜디오',?,?,?)`,
  ).run(submitted, future, '2099-01-01T18:00:00+09:00');
  for (const id of ['fixed', 'cancelled', 'finished', 'unpaid', 'unassigned']) {
    booking('queue-' + id, submitted, []);
  }
  db.exec(`UPDATE shoots SET starts_at='2099-01-01T14:00:00Z' WHERE id='queue-fixed';
    UPDATE shoots SET status='cancelled' WHERE id='queue-cancelled';
    UPDATE shoots SET status='shoot_complete' WHERE id='queue-finished';
    UPDATE payments SET state='pending' WHERE shoot_id='queue-unpaid';
    UPDATE shoots SET director_id=NULL WHERE id='queue-unassigned';`);
  for (let n = 0; n < 21; n++) booking('new-' + n, null, [future]);

  const page = await schedule(env, staff, '2070-11-11');
  assert.equal(page.recentAssignments.length, 20);
  assert.ok(page.recentAssignments.every(({ id }) => !id.startsWith('queue-')));
  const queue = page.attentionAssignments.filter(({ id }) => id.startsWith('queue-'));
  assert.deepEqual(
    queue.map(({ id, reason, waitingSince }) => [id, reason, waitingSince]),
    [
      ['queue-a', 'awaiting_confirmation', '2009-01-01T15:00:00.000Z'],
      ['queue-b', 'awaiting_confirmation', '2009-01-01T15:00:00.000Z'],
      ['queue-expired', 'options_expired', '2010-02-02T23:00:00.000Z'],
      ['queue-expired-no-survey', 'options_expired', '2010-02-05T23:00:00.000Z'],
    ],
  );
  assert.equal(queue[0].packageName, '판매 상품');
  assert.equal(queue[0].customerName, '예약 고객');

  db.prepare(
    "UPDATE booking_time_options SET starts_at=? WHERE id='queue-expired-no-survey-0'",
  ).run(future);
  const reloaded = await schedule(env, staff, '2070-11-18');
  assert.ok(!reloaded.attentionAssignments.some(({ id }) => id === 'queue-expired-no-survey'));
});

test('체험 직원의 목록은 체험 예약만 읽는다', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const shoot = 'demo-preparation';
  for (const prefix of ['', 'staff_demo_']) {
    db.exec(`DELETE FROM ${prefix}booking_confirmations WHERE booking_id='${shoot}';
      DELETE FROM ${prefix}booking_time_options WHERE booking_id='${shoot}';
      UPDATE ${prefix}shoots SET starts_at=NULL,status='survey_submitted' WHERE id='${shoot}';
      UPDATE ${prefix}surveys SET submitted_at='2011-04-04' WHERE shoot_id='${shoot}'`);
  }
  db.prepare('UPDATE staff_demo_surveys SET submitted_at=? WHERE shoot_id=?').run(
    '2014-03-01',
    shoot,
  );
  const read = async (source: typeof env) =>
    (await schedule(source, staff, '2070-11-11')).attentionAssignments.find(
      ({ id }) => id === shoot,
    );
  assert.equal((await read(env))?.waitingSince, '2011-04-04T00:00:00.000Z');
  assert.equal(
    (await read({ ...env, ...staffDemoStorage(env) }))?.waitingSince,
    '2014-03-01T00:00:00.000Z',
  );
});
