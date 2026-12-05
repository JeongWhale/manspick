// 예약 가능한 날짜와 점유 시간을 계산합니다.
import { DomainError } from './errors.ts';
import { datePlusDays, koreaDate } from './dates.ts';
import { DEFAULT_OPERATIONS_POLICY, SLOT_TIMES } from './operations-policy.ts';
import type { OperationsPolicy } from './operations-policy.ts';

export { SLOT_TIMES } from './operations-policy.ts';

export function requiredSlots(
  packageId: string,
  time: string,
  shopping: boolean,
  policy: Pick<OperationsPolicy, 'slotTimes'> = DEFAULT_OPERATIONS_POLICY,
): string[] {
  const start = SLOT_TIMES.findIndex((slot) => slot === time);
  if (!policy.slotTimes.includes(time) || start === -1)
    throw new DomainError('INVALID_SLOT', '예약 가능한 시간을 선택해주세요.');
  if (packageId === 'allday') {
    if (time !== '11:00') throw new DomainError('INVALID_SLOT', '올데이는 11시에 시작합니다.');
    return [...SLOT_TIMES];
  }
  return shopping && start > 0 ? [time, SLOT_TIMES[start - 1]] : [time];
}

export function validateBookingDate(
  date: string,
  now = new Date(),
  policy: Pick<OperationsPolicy, 'bookingHorizonWeeks'> = DEFAULT_OPERATIONS_POLICY,
) {
  const today = koreaDate(now);
  const parsed = new Date(`${date}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date ||
    date < datePlusDays(today, 1) ||
    date > datePlusDays(today, policy.bookingHorizonWeeks * 7)
  )
    throw new DomainError(
      'INVALID_DATE',
      `내일부터 ${policy.bookingHorizonWeeks}주 이내의 날짜를 선택해주세요.`,
    );
}
