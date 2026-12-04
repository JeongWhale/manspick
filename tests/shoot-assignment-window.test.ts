// 예약별 담당자 변경 가능 시간과 상세 화면·저장 권한이 일치하는지 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { writeShootAction } from '../apps/server/src/shoots/actions.ts';
import { assignmentOptions } from '../apps/server/src/shoots/assignment.ts';
import { shootDetail } from '../apps/server/src/shoots/queries.ts';
import { setup } from './helpers/booking-db.ts';

test('staff can reassign only a booking whose shoot has not started', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const staff = { kind: 'staff', role: 'staff', id: 'demo-staff', name: '운영' } as const;
  const id = 'demo-payment';
  const set = db.prepare('UPDATE shoots SET status=?,starts_at=? WHERE id=?');
  const future = new Date(Date.now() + 86400000).toISOString();
  const past = new Date(Date.now() - 60000).toISOString();
  const assign = () =>
    writeShootAction(env, staff, id, { type: 'assign_staff', csId: staff.id, reason: '예약 담당' });
  for (const [status, startsAt] of [
    ['preparing', past],
    ['arrived', future],
    ['shooting', null],
    ['shoot_complete', null],
    ['cancelled', future],
  ] as const) {
    set.run(status, startsAt, id);
    assert.ok(!(await shootDetail(env, staff, id, false)).capabilities.includes('assign_staff'));
    await assert.rejects(() => assignmentOptions(env, staff, id), { code: 'ASSIGNMENT_CLOSED' });
    await assert.rejects(assign, {
      code: status === 'cancelled' ? 'CANCELLED' : 'ASSIGNMENT_CLOSED',
    });
  }
  for (const startsAt of [null, future]) {
    set.run('shoot_day', startsAt, id);
    assert.ok((await shootDetail(env, staff, id, false)).capabilities.includes('assign_staff'));
    assert.ok((await assignmentOptions(env, staff, id)).operators.length);
    await assign();
  }
});
