// 로컬 체험 보드와 디렉터·CS의 개인 달력에 같은 예약이 보이고 재실행 시 변경값이 유지되는지 검사합니다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { myDaysOff } from '../apps/server/src/settings/staff-days-off.ts';
import { listBoardShoots } from '../apps/server/src/shoots/queries.ts';
import { setup } from './helpers/booking-db.ts';

test('local demo seeds distinct board customers and confirmed schedules for each employee', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  function seed(file: string) {
    db.exec(readFileSync(new URL('../infra/' + file, import.meta.url), 'utf8'));
  }
  seed('seed-customer-pages.sql');
  seed('fixtures/board-customers.sql');
  const scheduleSeed = 'fixtures/local-director-schedules.sql';
  seed(scheduleSeed);
  const manager = { kind: 'staff', role: 'admin', id: 'demo-admin', name: '대표' } as const;
  const board = await listBoardShoots(env, manager, new URLSearchParams('kanban=true'));
  assert.ok(new Set(board.shoots.map((shoot) => shoot.customerName)).size >= 10);
  for (const [booking, director, cs, csRole] of [
    ['demo-schedule-1', 'demo-director', 'demo-admin', 'admin'],
    ['demo-schedule-2', 'demo-board-director-2', 'demo-staff', 'staff'],
  ] as const) {
    assert.ok(board.shoots.some((shoot) => shoot.id === booking));
    const confirmed = db
      .prepare(
        `SELECT date(occupancy_starts_at,'+9 hours') AS day FROM booking_confirmations
        WHERE booking_id=? AND confirmed_by_staff_id=? AND julianday(occupancy_starts_at)>julianday('now')`,
      )
      .get(booking, director);
    assert.ok(confirmed);
    const date = String(confirmed.day);
    for (const [id, role] of [
      [director, 'director'],
      [cs, csRole],
    ] as const) {
      const calendar = await myDaysOff(
        env,
        { kind: 'staff', id, name: id, role },
        date.slice(0, 7),
      );
      assert.ok(calendar.bookedDates.includes(date));
      assert.ok(
        db
          .prepare(
            "SELECT 1 FROM staff_notifications WHERE booking_id=? AND staff_id=? AND kind='assignment'",
          )
          .get(booking, id),
      );
    }
  }
  db.exec(`UPDATE booking_staff SET released_at=CURRENT_TIMESTAMP WHERE booking_id='demo-schedule-1' AND role='cs';
    UPDATE booking_confirmations SET location='변경된 장소' WHERE booking_id='demo-schedule-1'`);
  const notificationCount = () =>
    db.prepare('SELECT COUNT(*) AS n FROM staff_notifications').get()?.n;
  const before = notificationCount();
  seed(scheduleSeed);
  assert.equal(notificationCount(), before);
  assert.ok(
    db
      .prepare(
        "SELECT 1 FROM booking_confirmations WHERE booking_id='demo-schedule-1' AND location='변경된 장소'",
      )
      .get(),
  );
  assert.equal(
    db
      .prepare(
        "SELECT 1 FROM booking_staff WHERE booking_id='demo-schedule-1' AND role='cs' AND released_at IS NULL",
      )
      .get(),
    undefined,
  );
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});
