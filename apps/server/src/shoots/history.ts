// 같은 고객의 예약과 개별 촬영의 변경 기록을 최신순으로 나누어 조회합니다.
import type {
  Actor,
  CustomerBookingHistoryPageDTO,
  ShootTimelinePageDTO,
  TimelineDTO,
} from '@manspick/contracts';
import { DomainError } from '@manspick/domain';
import { first, rows } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { operator } from '../security/permissions.ts';
import { parseJSON } from '../shared/json.ts';
import {
  basePaymentState,
  boardStageSql,
  bookingCustomerId,
  scheduledStart,
  scope,
  type ShootRow,
} from './access.ts';

const bookingSource = `FROM shoots s LEFT JOIN bookings b ON b.id=s.id
  LEFT JOIN orders o ON o.id=b.order_id`;
export const bookingCreatedAt =
  "strftime('%Y-%m-%dT%H:%M:%fZ',COALESCE(b.created_at,s.created_at))";

function cursorValues(cursor: string | null): string[] {
  if (cursor === null) return [];
  const key = parseJSON<unknown>(cursor, null);
  if (!Array.isArray(key) || key.length !== 2 || !key.every((item) => typeof item === 'string'))
    throw new DomainError('INVALID_CURSOR', '다음 페이지 위치를 확인해주세요.');
  return key as string[];
}

function historyPage<T extends { id: string; createdAt: string }>(result: T[], limit: number) {
  const items = result.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    ...(result.length > limit && last && { nextCursor: JSON.stringify([last.createdAt, last.id]) }),
  };
}

export async function customerBookingHistory(
  env: Env,
  actor: Actor,
  shootId: string,
  params: URLSearchParams,
): Promise<CustomerBookingHistoryPageDTO> {
  operator(actor);
  const access = scope(actor);
  const anchor = await first<{ customerId: string; total: number }>(
    env,
    `WITH anchor AS (
       SELECT ${bookingCustomerId} AS customerId ${bookingSource} WHERE s.id=? AND ${access.sql}
     )
     SELECT customerId, (SELECT COUNT(*) ${bookingSource}
       WHERE ${bookingCustomerId}=anchor.customerId AND ${access.sql}) AS total FROM anchor`,
    shootId,
    ...access.values,
    ...access.values,
  );
  if (!anchor) throw new DomainError('NOT_FOUND', '촬영을 찾을 수 없습니다.', 404);
  const after = cursorValues(params.get('cursor'));
  const requested = Number(params.get('limit') ?? 1);
  const limit = Number.isInteger(requested) ? Math.max(1, Math.min(requested, 20)) : 1;
  const result = await rows<CustomerBookingHistoryPageDTO['bookings'][number]>(
    env,
    `WITH page AS (
       SELECT s.id,s.status,${bookingCreatedAt} AS createdAt,${scheduledStart} AS scheduled_at,${basePaymentState} AS payment_state,
       COALESCE(o.package_name,CASE WHEN json_valid(s.package_snapshot) THEN json_extract(s.package_snapshot,'$.name') END,s.package_id) AS packageName
     ${bookingSource} WHERE ${bookingCustomerId}=? AND ${access.sql}
       ${after.length ? `AND (${bookingCreatedAt},s.id)<(?,?)` : ''}
       ORDER BY createdAt DESC,s.id DESC LIMIT ?
     )
     SELECT id,status,createdAt,scheduled_at AS startsAt,packageName,
       ${boardStageSql("date('now','+09:00')")} AS boardStage
     FROM page ORDER BY createdAt DESC,id DESC`,
    anchor.customerId,
    ...access.values,
    ...after,
    limit + 1,
  );
  const { items, ...page } = historyPage(result, limit);
  return { bookings: items, total: anchor.total, ...page };
}

export async function shootTimelinePage(
  env: Env,
  shoot: Pick<ShootRow, 'id'>,
  cursor: string | null,
  limit = 5,
): Promise<ShootTimelinePageDTO> {
  const after = cursorValues(cursor);
  const result = await rows<TimelineDTO>(
    env,
    `SELECT id,from_status AS "from",to_status AS "to",actor_name AS actorName,reason,created_at AS createdAt
     FROM timeline WHERE shoot_id=? ${after.length ? 'AND (created_at,id)<(?,?)' : ''}
     ORDER BY created_at DESC,id DESC LIMIT ?`,
    shoot.id,
    ...after,
    limit + 1,
  );
  return historyPage(result, limit);
}
