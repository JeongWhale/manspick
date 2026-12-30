// 로그인한 직원의 개인 알림과 연결된 촬영을 조회하고 최초 확인 시각을 보존합니다.
import type {
  Actor,
  StaffInboxDTO,
  StaffInboxItemDTO,
  StaffInboxReadDTO,
  StaffInboxUnreadCountDTO,
} from '@manspick/contracts';
import { DomainError } from '@manspick/domain';
import { first, rows } from '../database/statements.ts';
import { staffKakaoActivationTime } from '../notifications/staff-kakao.ts';
import type { Env } from '../runtime/env.ts';
import { operator } from '../security/permissions.ts';
import { parseJSON } from '../shared/json.ts';
import { bookingCustomerName, scheduledStart } from '../shoots/access.ts';
import { awaitingPaymentConfirmation } from '../shoots/payment-confirmation.ts';

const pageSize = 100;
const receivedAt = "strftime('%Y-%m-%dT%H:%M:%fZ',n.created_at)";
// 결제 확인을 기다리는 예약의 알림은 직원이 결제를 확인한 뒤 수신함에 나타납니다.
const paymentSettled = `NOT ${awaitingPaymentConfirmation('n.booking_id')}`;

function inboxPageStart(cursor: string | null, staffId: string) {
  if (cursor === null) return { clause: '', values: [], legacy: false };
  if (!cursor.startsWith('[')) {
    // 이전에 내려간 ID 커서는 해당 페이지 체인이 끝날 때까지 기존 시간순으로 이어갑니다.
    return {
      clause:
        'AND (n.created_at,n.id)<(SELECT created_at,id FROM staff_notifications WHERE staff_id=? AND id=?)',
      values: [staffId, cursor],
      legacy: true,
    };
  }
  const key = parseJSON<unknown>(cursor, null);
  if (
    !Array.isArray(key) ||
    key.length !== 3 ||
    (key[0] !== 0 && key[0] !== 1) ||
    typeof key[1] !== 'string' ||
    typeof key[2] !== 'string'
  ) {
    throw new DomainError('INVALID_CURSOR', '다음 페이지 위치를 확인해주세요.');
  }
  return {
    clause: `AND (n.read_at IS NULL,${receivedAt},n.id)<(?,?,?)`,
    values: [key[0], key[1], key[2]],
    legacy: false,
  };
}

export async function staffInboxUnreadCount(
  env: Env,
  actor: Actor,
): Promise<StaffInboxUnreadCountDTO> {
  operator(actor);
  const row = await first<StaffInboxUnreadCountDTO>(
    env,
    `SELECT count(*) AS unreadCount FROM staff_notifications n
     WHERE n.staff_id=? AND n.status!='cancelled' AND n.read_at IS NULL AND ${paymentSettled}`,
    actor.id,
  );
  return { unreadCount: row!.unreadCount };
}

export async function staffInbox(
  env: Env,
  actor: Actor,
  cursor: string | null,
  unreadOnly = false,
): Promise<StaffInboxDTO> {
  operator(actor);
  const start = staffKakaoActivationTime(env);
  const after = inboxPageStart(cursor, actor.id);
  const [messages, count] = await Promise.all([
    rows<StaffInboxItemDTO>(
      env,
      `SELECT n.id,n.booking_id AS bookingId,n.kind,n.body,n.status,
         ${receivedAt} AS createdAt,
         n.read_at AS readAt,${bookingCustomerName} AS customerName,${scheduledStart} AS startsAt,
         CASE WHEN n.delivery_due_at IS NOT NULL AND unixepoch(n.created_at)>=? THEN 1 ELSE 0 END AS deliveryQueued
       FROM staff_notifications n JOIN shoots s ON s.id=n.booking_id JOIN customers c ON c.id=s.customer_id
       WHERE n.staff_id=? AND n.status!='cancelled' AND ${paymentSettled}
         ${unreadOnly ? 'AND n.read_at IS NULL' : ''}
         ${after.clause}
       ORDER BY ${after.legacy ? 'n.created_at DESC' : '(n.read_at IS NULL) DESC,createdAt DESC'},n.id DESC LIMIT ?`,
      start,
      actor.id,
      ...after.values,
      pageSize + 1,
    ),
    staffInboxUnreadCount(env, actor),
  ]);
  const items = messages.slice(0, pageSize);
  const last = items.at(-1);
  return {
    items,
    ...count,
    ...(messages.length > pageSize &&
      last && {
        nextCursor: after.legacy
          ? last.id
          : JSON.stringify([last.readAt === null ? 1 : 0, last.createdAt, last.id]),
      }),
    externalMessages: start !== null && start <= Date.now() / 1000,
  };
}

export async function readStaffInboxItem(
  env: Env,
  actor: Actor,
  id: string,
): Promise<StaffInboxReadDTO> {
  operator(actor);
  const item = await first<{ readAt: string }>(
    env,
    `UPDATE staff_notifications SET read_at=COALESCE(read_at,?)
     WHERE staff_id=? AND id=? AND status!='cancelled' RETURNING read_at AS readAt`,
    new Date().toISOString(),
    actor.id,
    id,
  );
  if (!item) throw new DomainError('NOT_FOUND', '알림을 찾을 수 없습니다.', 404);
  return { ...item, ...(await staffInboxUnreadCount(env, actor)) };
}
