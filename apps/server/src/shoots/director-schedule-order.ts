// 담당 촬영을 업무 우선순위와 촬영·접수 시각으로 정렬하고 같은 키로 다음 페이지를 엽니다.
import type { ShootSummary } from '@manspick/contracts';
import { bookingCreatedAt } from './history.ts';

export const schedulePriorities = [
  'today',
  'confirm',
  'scheduled',
  'followUp',
  'complete',
  'other',
] as const satisfies ReadonlyArray<NonNullable<ShootSummary['schedulePriority']>>;

export interface ScheduleOrderRow {
  priority_rank: number;
  sort_time: number;
  received_at: string;
  id: string;
}

export function scheduleCursor(row: ScheduleOrderRow) {
  return [row.priority_rank, row.sort_time, row.received_at, row.id];
}

export function directorSchedulePage(matches: string, cursor: unknown) {
  const after =
    Array.isArray(cursor) &&
    cursor.length === 4 &&
    Number.isInteger(cursor[0]) &&
    Number.isFinite(cursor[1]) &&
    typeof cursor[2] === 'string' &&
    typeof cursor[3] === 'string'
      ? (cursor as [number, number, string, string])
      : [];
  const sortColumns = 'priority_rank,sort_time,received_at,id';
  const sql = `WITH ranked AS MATERIALIZED (
    SELECT s.*, ${bookingCreatedAt} AS received_at, CASE
      WHEN board_stage IN (2,3) AND date(scheduled_at,'+09:00')=date('now','+09:00') THEN 0
      WHEN board_stage=1 THEN 1
      WHEN board_stage IN (2,3) THEN 2
      WHEN board_stage IN (4,5) THEN 3
      WHEN board_stage=6 THEN 4
      ELSE 5 END AS priority_rank
    FROM (SELECT s.* ${matches}) s LEFT JOIN bookings b ON b.id=s.id
  ), ordered AS (
    SELECT ranked.*,COALESCE(CASE
      WHEN priority_rank IN (1,5) THEN julianday(received_at)
      WHEN priority_rank=4 THEN -julianday(scheduled_at)
      ELSE julianday(scheduled_at) END,1e10) AS sort_time FROM ranked
  ) SELECT * FROM ordered
    ${after.length ? `WHERE (${sortColumns})>(?,?,?,?)` : ''}
    ORDER BY ${sortColumns} LIMIT ?`;
  return { sql, after };
}
