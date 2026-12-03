// 개인 휴무와 디렉터 스케줄이 같은 날짜를 읽고, 이미 잡힌 촬영을 보호합니다.
import { datePlusDays, DomainError, SLOT_TIMES } from '@manspick/domain';
import type { Actor, StaffDaysOffDTO } from '@manspick/contracts';
import { auditStatement } from '../activity/audit.ts';
import { reclaimableHold, releaseExpiredHolds } from '../booking/holds.ts';
import { conflictingReservations } from '../booking/reservations.ts';
import { batch, first, rows, statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { id } from '../security/crypto.ts';

function staffId(actor: Actor) {
  if (actor.kind !== 'staff') throw new DomainError('FORBIDDEN', '직원 계정이 필요합니다.', 403);
  return actor.id;
}

// 희망 일시는 점유하지 않습니다. 촬영·확정 점유 구간의 끝이 자정이면 다음 날은 비어 있습니다.
function bookedStaffDates(person: string, days: string[], now: string) {
  return {
    sql: `WITH assigned AS (
      SELECT s.id,s.starts_at,s.ends_at FROM shoots s
      WHERE (s.director_id=? OR s.id IN (
        SELECT booking_id FROM booking_staff WHERE staff_id=? AND released_at IS NULL
      ))
        AND s.status!='cancelled' AND NOT ${reclaimableHold}
    ), occupied(first_day,last_day) AS (
      SELECT date(a.starts_at,'+09:00'),COALESCE(date(a.ends_at,'+09:00','-0.001 seconds'),date(a.starts_at,'+09:00'))
        FROM assigned a
      UNION ALL
      SELECT date(c.occupancy_starts_at,'+09:00'),date(c.occupancy_ends_at,'+09:00','-0.001 seconds')
        FROM booking_confirmations c JOIN assigned a ON a.id=c.booking_id
      UNION ALL
      SELECT l.date,l.date FROM slots l JOIN shoots s ON s.id=l.shoot_id
        WHERE (l.director_id=? OR l.shoot_id IN (SELECT a.id FROM assigned a))
          AND s.status!='cancelled' AND NOT ${reclaimableHold}
    )
    SELECT DISTINCT d.value AS date FROM occupied o JOIN json_each(?) d
      ON d.value BETWEEN o.first_day AND o.last_day ORDER BY date`,
    values: [person, person, now, person, now, JSON.stringify(days)],
  };
}

export async function myDaysOff(env: Env, actor: Actor, month: string): Promise<StaffDaysOffDTO> {
  const person = staffId(actor);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw new DomainError('INVALID_DATE', '조회할 연월을 확인해주세요.');
  const days = Array.from({ length: 31 }, (_, i) => datePlusDays(month + '-01', i)).filter((day) =>
    day.startsWith(month),
  );
  const booked = bookedStaffDates(person, days, new Date().toISOString());
  const [dates, bookedDates] = await Promise.all([
    rows<{ date: string }>(
      env,
      'SELECT date FROM director_days_off WHERE director_id=? AND date BETWEEN ? AND ? ORDER BY date',
      person,
      days[0]!,
      days.at(-1)!,
    ),
    rows<{ date: string }>(env, booked.sql, ...booked.values),
  ]);
  return {
    month,
    dates: dates.map((row) => row.date),
    bookedDates: bookedDates.map((row) => row.date),
  };
}

export async function dayOffStatements(
  env: Env,
  person: string,
  date: string,
  unavailable: unknown,
) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    throw new DomainError('INVALID_DATE', '휴무 날짜를 확인해주세요.');
  if (typeof unavailable !== 'boolean')
    throw new DomainError('INVALID_INPUT', '휴무 여부를 확인해주세요.');
  if (!unavailable)
    return [
      statement(env, 'DELETE FROM director_days_off WHERE director_id=? AND date=?', person, date),
    ];

  const interval = {
    startsAt: `${date}T00:00:00+09:00`,
    endsAt: `${datePlusDays(date, 1)}T00:00:00+09:00`,
  };
  const conflicts = conflictingReservations(person, date, [...SLOT_TIMES], interval);
  const now = new Date().toISOString();
  await releaseExpiredHolds(env, now, conflicts);
  const booked = bookedStaffDates(person, [date], now);
  if (await first(env, booked.sql, ...booked.values))
    throw new DomainError(
      'DAY_OCCUPIED',
      '이미 배정된 일정이 있어 근무 불가일로 지정할 수 없습니다.',
      409,
    );
  const guard = id();
  return [
    statement(
      env,
      `INSERT INTO mutation_guards(id,ok) SELECT ?,NOT EXISTS(${booked.sql})`,
      guard,
      ...booked.values,
    ),
    statement(
      env,
      'INSERT INTO director_days_off(director_id,date) VALUES(?,?) ON CONFLICT DO NOTHING',
      person,
      date,
    ),
    statement(env, 'DELETE FROM mutation_guards WHERE id=?', guard),
  ];
}

export async function setMyDayOff(
  env: Env,
  actor: Actor,
  date: string,
  body: Record<string, unknown>,
) {
  const person = staffId(actor);
  if (Object.keys(body).some((key) => key !== 'unavailable'))
    throw new DomainError('INVALID_INPUT', '본인의 휴무 여부만 변경할 수 있습니다.');
  const changes = await dayOffStatements(env, person, date, body.unavailable);
  await batch(env, [
    ...changes,
    auditStatement(env, actor, {
      action: 'update',
      targetType: 'staff_day_off',
      targetId: person,
      next: { date, unavailable: body.unavailable },
    }),
  ]);
  return myDaysOff(env, actor, date.slice(0, 7));
}
