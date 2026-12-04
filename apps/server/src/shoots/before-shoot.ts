// 촬영 시작 전인지 업무 상태와 실제 예약 시각을 함께 확인합니다.
import { statusInRange, type ShootStatus } from '@manspick/domain';

export function isBeforeShoot(status: ShootStatus, startsAt: string | null, now = Date.now()) {
  if (!statusInRange(status, 'new_inquiry', 'shoot_day')) return false;
  if (!startsAt) return true;
  const timestamp = startsAt.includes(' ') ? startsAt.replace(' ', 'T') + 'Z' : startsAt;
  return Date.parse(timestamp) > now;
}
