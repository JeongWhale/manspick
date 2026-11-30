// 개인 휴무와 디렉터 스케줄이 같은 날짜를 읽고, 이미 잡힌 촬영을 보호합니다.
import { datePlusDays, DomainError, SLOT_TIMES } from '@manspick/domain';
import type { Actor, StaffDaysOffDTO } from '@manspick/contracts';
import { auditStatement } from '../activity/audit.ts';
import { releaseExpiredHolds } from '../booking/holds.ts';
import { conflictingReservations } from '../booking/reservations.ts';
import { batch, first, rows, statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { id } from '../security/crypto.ts';

function staffId(actor: Actor) {
  if (actor.kind !== 'staff') throw new DomainError('FORBIDDEN', '직원 계정이 필요합니다.', 403);
  return actor.id;
}

export async function myDaysOff(env: Env, actor: Actor, month: string): Promise<StaffDaysOffDTO> {
  const person = staffId(actor);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw new DomainError('INVALID_DATE', '조회할 연월을 확인해주세요.');
  const dates = await rows<{ date: string }>(
    env,
    'SELECT date FROM director_days_off WHERE director_id=? AND date BETWEEN ? AND ? ORDER BY date',
    person,
    month + '-01',
    month + '-31',
  );
  return { month, dates: dates.map((row) => row.date) };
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
  await releaseExpiredHolds(env, new Date().toISOString(), conflicts);
  const query = `SELECT s.id FROM shoots s WHERE ${conflicts.sql}
    UNION ALL SELECT c.booking_id FROM booking_confirmations c JOIN shoots s ON s.id=c.booking_id
    WHERE s.director_id=? AND s.status!='cancelled'
      AND julianday(c.occupancy_starts_at)<julianday(?) AND julianday(c.occupancy_ends_at)>julianday(?)`;
  const values = [...conflicts.values, person, interval.endsAt, interval.startsAt];
  if (await first(env, `${query} LIMIT 1`, ...values))
    throw new DomainError('DAY_OCCUPIED', '예약된 촬영을 먼저 재배정해주세요.', 409);
  const guard = id();
  return [
    statement(
      env,
      `INSERT INTO mutation_guards(id,ok) SELECT ?,NOT EXISTS(${query})`,
      guard,
      ...values,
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
