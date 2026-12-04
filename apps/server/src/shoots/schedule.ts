// 운영자에게 확인이 필요한 배정과 최근 배정, 주간 디렉터 일정을 보여줍니다.
import { datePlusDays, DomainError, SLOT_TIMES, STATUSES } from '@manspick/domain';
import type { Actor, ScheduleDTO } from '@manspick/contracts';
import { reclaimableHold } from '../booking/holds.ts';
import { reservedIntervals } from '../booking/reservations.ts';
import { rows } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { operator } from '../security/permissions.ts';
import { staffFixtureActor } from '../security/staff-fixtures.ts';
import { operationsPolicy } from '../settings/operations-policy.ts';
import { listShoots } from './queries.ts';
import { activeOperators } from './assignment.ts';
import { bookingCustomerName, scheduledStart, scope } from './access.ts';
import { isBeforeShoot } from './before-shoot.ts';

async function attentionAssignments(env: Env, actor: Actor, now: string) {
  if (staffFixtureActor in actor) return [];
  const access = scope(actor);
  const beforeShoot = STATUSES.filter(({ id }) => isBeforeShoot(id, null)).map(({ id }) => id);
  return rows<ScheduleDTO['attentionAssignments'][number]>(
    env,
    `WITH pending AS MATERIALIZED (
       SELECT s.id,${bookingCustomerName} AS customerName,COALESCE(o.package_name,s.package_id) AS packageName,
         julianday(v.submitted_at) AS submitted,
         (SELECT MAX(julianday(t.starts_at)) FROM booking_time_options t
          WHERE t.booking_id=s.id AND t.id NOT GLOB 'staff-schedule-*'
          HAVING MAX(julianday(t.starts_at))<=julianday(?)) AS expired
       FROM shoots s JOIN customers c ON c.id=s.customer_id JOIN bookings b ON b.id=s.id
       JOIN orders o ON o.id=b.order_id LEFT JOIN surveys v ON v.shoot_id=s.id
       WHERE ${access.sql} AND s.director_id IS NOT NULL
         AND s.status IN (${beforeShoot.map(() => '?').join(',')})
         AND EXISTS(SELECT 1 FROM payments p WHERE p.shoot_id=s.id AND p.kind='base' AND p.state='confirmed')
         AND ${scheduledStart} IS NULL
     )
     SELECT id,customerName,packageName,
       CASE WHEN expired IS NOT NULL THEN 'options_expired' ELSE 'awaiting_confirmation' END AS reason,
       strftime('%Y-%m-%dT%H:%M:%fZ',COALESCE(expired,submitted)) AS waitingSince
     FROM pending WHERE expired IS NOT NULL OR submitted IS NOT NULL ORDER BY waitingSince,id`,
    now,
    ...access.values,
    ...beforeShoot,
  );
}

export async function schedule(env: Env, actor: Actor, week: string): Promise<ScheduleDTO> {
  operator(actor);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(week) ||
    Number.isNaN(Date.parse(week)) ||
    new Date(week).toISOString().slice(0, 10) !== week
  )
    throw new DomainError('INVALID_DATE', '주간 시작 날짜를 확인해주세요.');
  const end = datePlusDays(week, 6);
  const now = new Date().toISOString();
  const [directors, locks, off, list, attention, occupied, windows, policy] = await Promise.all([
    rows<{ id: string; name: string }>(
      env,
      "SELECT id,name FROM staff WHERE role='director' AND active=1 ORDER BY id",
    ),
    rows<{ directorId: string; date: string; time: string; shootId: string; pending: number }>(
      env,
      `SELECT l.director_id AS directorId,l.date,l.time,l.shoot_id AS shootId,
        EXISTS(SELECT 1 FROM payments p WHERE p.shoot_id=l.shoot_id AND p.kind='base' AND p.state='pending') AS pending
       FROM slots l JOIN shoots s ON s.id=l.shoot_id WHERE l.date>=? AND l.date<=? AND NOT ${reclaimableHold}`,
      week,
      end,
      now,
    ),
    rows<{ directorId: string; date: string }>(
      env,
      'SELECT director_id AS directorId,date FROM director_days_off WHERE date>=? AND date<=?',
      week,
      end,
    ),
    listShoots(env, actor, false, { assignedOnly: true, pageSize: 20 }),
    attentionAssignments(env, actor, now),
    reservedIntervals(
      env,
      {
        startsAt: `${week}T00:00:00+09:00`,
        endsAt: `${datePlusDays(end, 1)}T00:00:00+09:00`,
      },
      now,
    ),
    rows<{ directorId: string; startsAt: string; endsAt: string }>(
      env,
      'SELECT director_id AS directorId, starts_at AS startsAt, ends_at AS endsAt FROM director_availability',
    ),
    operationsPolicy(env),
  ]);
  const slots: ScheduleDTO['slots'] = directors.flatMap((person) => {
    const shifts = windows.filter((window) => window.directorId === person.id);
    return Array.from({ length: 7 }, (_, i) => datePlusDays(week, i)).flatMap((date) =>
      SLOT_TIMES.map((time) => {
        const slotStart = Date.parse(`${date}T${time}:00+09:00`);
        const lock =
          locks.find(
            (item) => item.directorId === person.id && item.date === date && item.time === time,
          ) ??
          occupied.find(
            (item) =>
              item.directorId === person.id &&
              Date.parse(item.startsAt) <= slotStart &&
              slotStart < Date.parse(item.endsAt),
          );
        return {
          directorId: person.id,
          date,
          time,
          state: lock
            ? lock.pending
              ? ('held' as const)
              : ('reserved' as const)
            : !policy.slotTimes.includes(time) ||
                off.some((item) => item.directorId === person.id && item.date === date) ||
                (shifts.length > 0 &&
                  !shifts.some(
                    (shift) =>
                      Date.parse(shift.startsAt) <= slotStart &&
                      slotStart < Date.parse(shift.endsAt),
                  ))
              ? ('unavailable' as const)
              : ('available' as const),
          ...(lock ? { shootId: lock.shootId } : {}),
        };
      }),
    );
  });
  return {
    directors,
    operators: await activeOperators(env),
    slots,
    attentionAssignments: attention,
    recentAssignments: list.shoots,
  };
}
