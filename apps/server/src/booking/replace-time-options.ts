// 고객이 기존 예약에서 더 이상 확정할 수 없는 희망 일정을 다시 제출합니다.
import { datePlusDays, DomainError, holdExpiry, koreaDate } from '@manspick/domain';
import type { Actor, ReplacementCalendarDTO } from '@manspick/contracts';
import { timelineStatement } from '../activity/records.ts';
import { mutate } from '../database/mutations.ts';
import { first, statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { id } from '../security/crypto.ts';
import { customer } from '../security/permissions.ts';
import { operationsPolicy } from '../settings/operations-policy.ts';
import { accessibleShoot } from '../shoots/access.ts';
import {
  availableSlots,
  bookingItemIds,
  customerScheduleDirector,
  matchingSlots,
  requestedTimes,
  savedOptions,
  schedulableOptions,
  scheduleOption,
} from './schedule-options.ts';

async function replacementContext(env: Env, actor: Actor, shootId: string) {
  customer(actor);
  const shoot = await accessibleShoot(env, actor, shootId);
  const directorId = customerScheduleDirector(shoot);
  if (!directorId) throw closedOptions();
  const [saved, confirmed, items, policy] = await Promise.all([
    savedOptions(env, shootId),
    first(env, 'SELECT 1 FROM booking_confirmations WHERE booking_id=?', shootId),
    bookingItemIds(env, shootId),
    operationsPolicy(env),
  ]);
  const order = saved[0];
  if (confirmed || !order?.duration) throw closedOptions();
  const now = new Date();
  const candidates = schedulableOptions(saved, items, policy, now.toISOString());
  const original = candidates.length
    ? matchingSlots(
        directorId,
        candidates.map((c) => c.slot),
        items,
        shootId,
        now.toISOString(),
      )
    : null;
  return { shoot, directorId, saved, original, items, policy, now, duration: order.duration };
}

function closedOptions() {
  return new DomainError(
    'TIME_OPTIONS_CLOSED',
    '확정 전 예약의 희망 일정만 다시 제출할 수 있습니다.',
    409,
  );
}

async function requireExhausted(env: Env, original: ReturnType<typeof matchingSlots> | null) {
  if (original && (await first(env, original.sql, ...original.values)))
    throw new DomainError(
      'TIME_OPTIONS_STILL_AVAILABLE',
      '담당 디렉터가 확정할 수 있는 희망 일정이 남아 있습니다.',
      409,
    );
}

export async function replacementCalendar(
  env: Env,
  actor: Actor,
  shootId: string,
): Promise<ReplacementCalendarDTO> {
  const { shoot, directorId, original, items, policy, now, duration } = await replacementContext(
    env,
    actor,
    shootId,
  );
  await requireExhausted(env, original);
  const today = koreaDate(now);
  const horizonWeeks = policy.bookingHorizonWeeks;
  const days = Array.from({ length: horizonWeeks * 7 }, (_, index) => ({
    date: datePlusDays(today, index + 1),
    slots: policy.slotTimes.map((time) => ({ time, available: false })),
  }));
  const options = [];
  const cells = [];
  for (const day of days) {
    for (const cell of day.slots) {
      try {
        const slot = scheduleOption(
          day.date,
          cell.time,
          shoot.package_id,
          duration,
          items.includes('shopping'),
          policy,
        );
        holdExpiry(now, new Date(slot.startsAt), policy);
        options.push(slot);
        cells.push(cell);
      } catch (error) {
        if (!(error instanceof DomainError && ['INVALID_SLOT', 'TOO_LATE'].includes(error.code)))
          throw error;
      }
    }
  }
  const open = await availableSlots(env, directorId, options, items, shootId, now.toISOString());
  cells.forEach((cell, index) => {
    cell.available = open[index];
  });
  return { horizonWeeks, days };
}

export async function replaceTimeOptions(
  env: Env,
  actor: Actor,
  shootId: string,
  body: Record<string, unknown>,
) {
  const { shoot, directorId, saved, original, items, policy, now, duration } =
    await replacementContext(env, actor, shootId);
  if (!Array.isArray(body.timeOptions) || !Array.isArray(body.previousOptionIds))
    throw new DomainError('INVALID_TIME_OPTIONS', '기존 후보와 새 희망 일시를 확인해주세요.');
  const options = requestedTimes(body, now, policy).map(({ date, time }) => {
    const option = scheduleOption(
      date,
      time,
      shoot.package_id,
      duration,
      items.includes('shopping'),
      policy,
    );
    holdExpiry(now, new Date(option.startsAt), policy);
    return option;
  });
  const selected = new Set(options.map((option) => option.startsAt));
  if (saved.length === selected.size && saved.every((option) => selected.has(option.startsAt)))
    return { saved: true };
  const expected = new Set(body.previousOptionIds);
  if (expected.size !== saved.length || !saved.every((option) => expected.has(option.id)))
    throw new DomainError(
      'TIME_OPTIONS_CHANGED',
      '희망 일정이 변경됐습니다. 다시 확인해주세요.',
      409,
    );
  await requireExhausted(env, original);
  const proposed = matchingSlots(directorId, options, items, shootId, now.toISOString());
  if (!(await first(env, proposed.sql, ...proposed.values)))
    throw new DomainError(
      'NO_AVAILABLE_TIME_OPTION',
      '담당 디렉터가 가능한 시간을 선택해주세요.',
      409,
    );
  const condition = {
    sql: `NOT EXISTS(SELECT 1 FROM booking_confirmations WHERE booking_id=?)
      AND EXISTS(${proposed.sql})${original ? ` AND NOT EXISTS(${original.sql})` : ''}`,
    values: [shootId, ...proposed.values, ...(original?.values ?? [])],
  };
  await mutate(
    env,
    shoot,
    [
      statement(env, 'DELETE FROM booking_time_options WHERE booking_id=?', shootId),
      statement(
        env,
        `INSERT INTO booking_time_options(id,booking_id,starts_at)
      SELECT value->>'$.id',?,value->>'$.startsAt' FROM json_each(?)`,
        shootId,
        JSON.stringify(options.map(({ startsAt }) => ({ id: id(), startsAt }))),
      ),
      timelineStatement(
        env,
        shootId,
        actor,
        shoot.status,
        shoot.status,
        '고객이 희망 일정을 다시 제출',
      ),
    ],
    condition,
  );
  return { saved: true };
}
