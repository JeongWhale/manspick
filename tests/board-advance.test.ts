// 보드 완료 버튼이 해당 단계의 촬영만 이동시키고 이력을 한 번만 남기는지 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Actor } from '@manspick/contracts';
import type { Env } from '../apps/server/src/runtime/env.ts';
import { writeShootAction } from '../apps/server/src/shoots/actions.ts';
import { listBoardShoots } from '../apps/server/src/shoots/queries.ts';
import { LocalD1 } from './helpers/local-d1.ts';

test('board completion advances the current stage once and rejects stale or unauthorized writes', async () => {
  const db = new LocalD1();
  const env = { DB: db } as unknown as Env;
  const staff: Actor = { kind: 'staff', role: 'staff', id: 'demo-staff', name: '운영' };
  const shootId = 'demo-result';
  const advance = (fromStage: number, actor = staff) =>
    writeShootAction(env, actor, shootId, { type: 'advance_board_stage', fromStage });
  const history = db.database.prepare(
    `SELECT from_status,to_status,reason,actor_id FROM timeline
     WHERE shoot_id=? AND reason IN ('보정 전달 완료','후기 및 설문 완료') ORDER BY to_status`,
  );
  const setStatus = db.database.prepare('UPDATE shoots SET status=? WHERE id=?');
  setStatus.run('shoot_complete', shootId);
  const board = () => listBoardShoots(env, staff, new URLSearchParams({ kanban: 'true' }));
  const before = await board();
  assert.equal(before.shoots.find((shoot) => shoot.id === shootId)?.boardStage, 4);
  await assert.rejects(advance(3), { code: 'INVALID_INPUT' });
  await assert.rejects(advance(5), { code: 'CONFLICT' });
  await assert.rejects(
    advance(4, { kind: 'customer', role: 'customer', id: 'customer', name: '고객', shootId }),
    { code: 'FORBIDDEN' },
  );
  await advance(4);
  await advance(4);
  const delivered = await board();
  assert.equal(delivered.shoots.find((shoot) => shoot.id === shootId)?.boardStage, 5);
  assert.equal(delivered.matchesByStage[3], before.matchesByStage[3]! - 1);
  assert.equal(delivered.matchesByStage[4], before.matchesByStage[4]! + 1);
  await advance(5);
  await advance(5);
  await assert.rejects(advance(4), { code: 'CONFLICT' });
  const reviewed = await board();
  assert.equal(reviewed.shoots.find((shoot) => shoot.id === shootId)?.boardStage, 6);
  assert.equal(reviewed.matchesByStage[4], before.matchesByStage[4]);
  assert.equal(reviewed.matchesByStage[5], before.matchesByStage[5]! + 1);
  assert.equal(
    db.database.prepare('SELECT status FROM shoots WHERE id=?').get(shootId)?.status,
    'review_confirmed',
  );
  assert.deepEqual(
    history.all(shootId).map((entry) => ({ ...entry })),
    [
      {
        from_status: 'shoot_complete',
        to_status: 'delivered',
        reason: '보정 전달 완료',
        actor_id: staff.id,
      },
      {
        from_status: 'delivered',
        to_status: 'review_confirmed',
        reason: '후기 및 설문 완료',
        actor_id: staff.id,
      },
    ],
  );
  for (const status of ['review_requested', 'review_pending']) {
    setStatus.run(status, shootId);
    await advance(5);
    assert.ok(history.all(shootId).some((entry) => entry.from_status === status));
  }
  setStatus.run('cancelled', shootId);
  await assert.rejects(advance(5), { code: 'CANCELLED' });
  assert.ok(!(await board()).shoots.some((shoot) => shoot.id === shootId));
});

test('delivery follows the confirmed shoot date at the time of the write', async (t) => {
  const db = new LocalD1();
  t.after(() => db.database.close());
  const env = { DB: db } as unknown as Env;
  const actor: Actor = { kind: 'staff', role: 'staff', id: 'demo-staff', name: '운영' };
  const shootId = 'demo-preparation';
  const deliver = () =>
    writeShootAction(env, actor, shootId, { type: 'advance_board_stage', fromStage: 4 });
  db.database.exec(`
    UPDATE shoots SET starts_at=NULL WHERE id='demo-preparation';
    INSERT INTO booking_time_options(id,booking_id,starts_at) VALUES('past-option','demo-preparation','2000-01-01T00:00:00Z');
  `);
  await assert.rejects(deliver(), { code: 'CONFLICT' });
  db.database.exec(`
    INSERT INTO booking_confirmations(booking_id,option_id,confirmed_by_staff_id,location,confirmed_at,occupancy_starts_at,occupancy_ends_at)
    VALUES('demo-preparation','past-option','demo-director','스튜디오','1999-12-01T00:00:00Z','2000-01-01T00:00:00Z','2000-01-01T02:00:00Z');
  `);
  db.beforeBatch = async () => {
    db.database.exec(
      "UPDATE booking_time_options SET starts_at='2999-01-01T00:00:00Z' WHERE id='past-option'",
    );
  };
  await assert.rejects(deliver(), { code: 'CONFLICT' });
  db.beforeBatch = undefined;
  db.database.exec(
    "UPDATE booking_time_options SET starts_at='2000-01-01T00:00:00Z' WHERE id='past-option'",
  );
  await deliver();
  await deliver();
  const events = db.database
    .prepare(
      "SELECT from_status,to_status FROM timeline WHERE shoot_id=? AND reason='보정 전달 완료'",
    )
    .all(shootId);
  assert.deepEqual(
    events.map((row) => ({ ...row })),
    [{ from_status: 'preparing', to_status: 'delivered' }],
  );
});
