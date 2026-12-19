// 선택한 예약의 배정 디렉터가 실제로 일할 수 있는 시간만 조회하고 일정 확정을 저장합니다.
import { dateTime, DomainError, validateBookingDate } from '@manspick/domain';
import type { Actor, StaffScheduleCalendarDTO } from '@manspick/contracts';
import {
  bookingItemIds,
  directorAvailability,
  directorCalendar,
  scheduleOption,
} from '../booking/schedule-options.ts';
import { first, statement } from '../database/statements.ts';
import { requiredText } from '../http/input.ts';
import { staffInboxEvent } from '../notifications/inbox-event.ts';
import type { Env } from '../runtime/env.ts';
import { id } from '../security/crypto.ts';
import { operationsPolicy } from '../settings/operations-policy.ts';
import { accessibleShoot, scheduledStart, type ShootRow } from './access.ts';
import { isBeforeShoot } from './before-shoot.ts';
import { scheduleStatements } from './commands/schedule-confirmation.ts';
import type { CommandContext, PreparedCommand } from './commands/types.ts';

function controlsDirector(actor: Actor, shoot: ShootRow) {
  return actor.kind === 'staff' && (actor.role !== 'director' || actor.id === shoot.director_id);
}

export function canSetStaffSchedule(
  actor: Actor,
  shoot: ShootRow,
  startsAt: string | null,
  surveySubmitted: boolean,
) {
  return (
    controlsDirector(actor, shoot) &&
    Boolean(shoot.director_id) &&
    isBeforeShoot(shoot.status, startsAt) &&
    Boolean(startsAt || surveySubmitted)
  );
}

async function scheduleContext(env: Env, actor: Actor, shoot: ShootRow) {
  if (!controlsDirector(actor, shoot))
    throw new DomainError(
      'FORBIDDEN',
      '운영 직원과 배정된 디렉터만 일정을 변경할 수 있습니다.',
      403,
    );
  const order = await first<{
    duration: number;
    submitted: string | null;
    startsAt: string | null;
    location: string | null;
  }>(
    env,
    `SELECT COALESCE(o.shoot_duration_minutes,
              CASE WHEN julianday(s.ends_at)>julianday(s.starts_at)
                THEN round((julianday(s.ends_at)-julianday(s.starts_at))*1440) END,
              p.shoot_duration_minutes) AS duration,v.submitted_at AS submitted,${scheduledStart} AS startsAt,
              confirmed.location
     FROM bookings b JOIN orders o ON o.id=b.order_id JOIN shoots s ON s.id=b.id
     JOIN packages p ON p.id=o.package_id LEFT JOIN surveys v ON v.shoot_id=b.id
     LEFT JOIN booking_confirmations confirmed ON confirmed.booking_id=b.id WHERE b.id=?`,
    shoot.id,
  );
  if (
    !shoot.director_id ||
    !order?.duration ||
    !canSetStaffSchedule(actor, shoot, order.startsAt, Boolean(order.submitted))
  )
    throw new DomainError(
      'SCHEDULE_CLOSED',
      '담당 디렉터와 설문 제출 여부, 촬영 시작 시각을 확인해주세요.',
      409,
    );
  const [items, policy] = await Promise.all([bookingItemIds(env, shoot.id), operationsPolicy(env)]);
  return {
    directorId: shoot.director_id,
    duration: order.duration,
    startsAt: order.startsAt,
    previousLocation: order.location,
    items,
    policy,
  };
}

export async function staffScheduleCalendar(
  env: Env,
  actor: Actor,
  shootId: string,
): Promise<StaffScheduleCalendarDTO> {
  const shoot = await accessibleShoot(env, actor, shootId);
  const { directorId, duration, items, policy } = await scheduleContext(env, actor, shoot);
  const calendar = await directorCalendar(
    env,
    shootId,
    directorId,
    shoot.package_id,
    duration,
    items,
    policy,
    new Date(),
  );
  return { ...calendar, revision: shoot.version };
}

export async function prepareStaffSchedule(context: CommandContext): Promise<PreparedCommand> {
  const { env, actor, shoot, shootId, body, now } = context;
  const { directorId, duration, startsAt, previousLocation, items, policy } = await scheduleContext(
    env,
    actor,
    shoot,
  );
  if (body.revision !== shoot.version)
    throw new DomainError(
      'SCHEDULE_CHANGED',
      '예약이 변경됐습니다. 가능 일정을 다시 확인해주세요.',
      409,
    );
  const date = requiredText(body, 'date', 10);
  const time = requiredText(body, 'time', 5);
  const location = requiredText(body, 'location', 500);
  validateBookingDate(date, new Date(now), policy);
  const slot = scheduleOption(
    date,
    time,
    shoot.package_id,
    duration,
    items.includes('shopping'),
    policy,
  );
  const rule = directorAvailability(directorId, slot, items, shootId);
  const condition = {
    sql: `${rule.sql} AND EXISTS(SELECT 1 FROM shoots s WHERE s.id=? AND s.director_id=? AND s.status=? AND
      ${scheduledStart} IS ? AND (? IS NOT NULL OR EXISTS(SELECT 1 FROM surveys v WHERE v.shoot_id=s.id AND v.submitted_at IS NOT NULL)))`,
    values: [...rule.values, shootId, directorId, shoot.status, startsAt, startsAt],
  };
  if (!(await first(env, `SELECT 1 WHERE ${condition.sql}`, ...condition.values)))
    throw new DomainError(
      'CONFIRMATION_UNAVAILABLE',
      '담당 디렉터가 가능한 날짜와 시간을 다시 선택해주세요.',
      409,
    );
  const existing = await first<{ id: string }>(
    env,
    'SELECT id FROM booking_time_options WHERE booking_id=? AND julianday(starts_at)=julianday(?)',
    shootId,
    slot.startsAt,
  );
  const optionId = existing?.id ?? 'staff-schedule-' + id();
  const scheduleChanged =
    !startsAt ||
    Date.parse(startsAt) !== Date.parse(slot.startsAt) ||
    previousLocation !== location;
  const notices: D1PreparedStatement[] = [];
  if (actor.role !== 'director' && scheduleChanged) {
    const next = `${dateTime(slot.startsAt, 'compact')} · ${location}`;
    const message = startsAt
      ? `변경 전 ${dateTime(startsAt, 'compact')} · ${previousLocation ?? '장소 기록 없음'} → 변경 후 ${next}`
      : `확정 일정 ${next}`;
    notices.push(staffInboxEvent(env, shootId, 'staff_schedule_updated', message));
  }
  return {
    condition,
    to: startsAt ? shoot.status : 'preparing',
    reason:
      actor.role === 'director'
        ? '담당 디렉터가 촬영 일시와 장소 확정'
        : '운영 직원이 촬영 일시와 장소 확정',
    // 직원 확정 알림은 기존처럼 담당 디렉터가 직접 확정한 경우에만 만듭니다.
    ...(actor.role === 'director' && { eventKind: 'director_schedule_confirmed' as const }),
    statements: [
      ...(existing
        ? []
        : [
            statement(
              env,
              'INSERT INTO booking_time_options(id,booking_id,starts_at) VALUES(?,?,?)',
              optionId,
              shootId,
              slot.startsAt,
            ),
          ]),
      ...scheduleStatements(context, directorId, slot, optionId, location, policy, true),
      ...notices,
      // 고객이 제출한 희망 날짜는 보존하고 직원이 이전에 지정한 후보만 정리합니다.
      statement(
        env,
        "DELETE FROM booking_time_options WHERE booking_id=? AND id LIKE 'staff-schedule-%' AND id!=?",
        shootId,
        optionId,
      ),
    ],
  };
}
