// 촬영의 실제 시간과 추가 점유 슬롯을 함께 사용해 디렉터 일정 충돌을 검사합니다.
import { koreaDate } from '@manspick/domain';
import { rows } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';

type Interval = { startsAt: string; endsAt: string };

export function occupiedInterval(interval: Interval, date: string, slots: string[]): Interval {
  const first = [...slots].sort()[0];
  const slotStart = first ? new Date(`${date}T${first}:00+09:00`).toISOString() : interval.startsAt;
  return {
    ...interval,
    startsAt: Date.parse(slotStart) < Date.parse(interval.startsAt) ? slotStart : interval.startsAt,
  };
}

// 이전 쇼핑 슬롯도 실제 업무가 시작되는 시간으로 취급합니다.
const occupiedStart = `min(julianday(s.starts_at),COALESCE((
  SELECT MIN(julianday(l.date||'T'||l.time||':00+09:00')) FROM slots l
  WHERE l.director_id=s.director_id AND l.date=date(s.starts_at,'+09:00') AND l.shoot_id=s.id
),julianday(s.starts_at)))`;

export function overlapsOccupiedShoot(end: string, start: string) {
  return `${occupiedStart}<julianday(${end}) AND julianday(s.ends_at)>julianday(${start})`;
}

export async function reservedIntervals(env: Env, interval: Interval) {
  return rows<{
    directorId: string;
    shootId: string;
    startsAt: string;
    endsAt: string;
  }>(
    env,
    `SELECT s.director_id AS directorId,s.id AS shootId,
       strftime('%Y-%m-%dT%H:%M:%fZ',${occupiedStart}) AS startsAt,s.ends_at AS endsAt
     FROM shoots s WHERE s.director_id IS NOT NULL AND s.status!='cancelled'
       AND ${overlapsOccupiedShoot('?', '?')}`,
    interval.endsAt,
    interval.startsAt,
  );
}

export function lastOccupiedDate(date: string, interval: Interval | null) {
  return interval ? koreaDate(new Date(Date.parse(interval.endsAt) - 1)) : date;
}
