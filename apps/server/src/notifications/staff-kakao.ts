// 배정이 유효한 직원의 새 알림만 카카오 어댑터에 보내고 응답 유실 시 같은 키로 재시도합니다.
import { first, rows, statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';

export function staffKakaoActivationTime(env: Env) {
  if (!env.STAFF_KAKAO || env.ADMIN_TEST || env.CUSTOMER_TEST || env.LOCAL_DEMO === 'true')
    return null;
  const at = env.STAFF_KAKAO_START_AT ?? '';
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(at)) return null;
  const time = Date.parse(at);
  return Number.isFinite(time) && new Date(time).toISOString().replace('.000Z', 'Z') === at
    ? time / 1000
    : null;
}

async function deliver(
  env: Env,
  gateway: NonNullable<Env['STAFF_KAKAO']>,
  id: string,
  start: number,
) {
  const now = Date.now();
  const claim = await first<{
    status: string;
    delivery_payload: string;
    delivery_attempts: number;
  }>(
    env,
    `UPDATE staff_notifications SET
      status=CASE WHEN delivery_payload IS NOT NULL AND EXISTS(
        SELECT 1 FROM booking_staff b JOIN staff s ON s.id=b.staff_id JOIN shoots sh ON sh.id=b.booking_id
        WHERE b.booking_id=staff_notifications.booking_id AND b.staff_id=staff_notifications.staff_id
        AND b.released_at IS NULL AND s.active=1 AND sh.status!='cancelled'
        AND ((b.role='director' AND s.role='director') OR (b.role='cs' AND s.role IN ('admin','staff')))
      ) THEN 'pending' ELSE 'cancelled' END,
      delivery_attempts=delivery_attempts+1,delivery_due_at=? WHERE id=? AND status='pending'
       AND delivery_due_at<=? AND unixepoch(created_at)>=?
      RETURNING status,delivery_payload,delivery_attempts`,
    now + 60_000,
    id,
    now,
    start,
  );
  if (!claim || claim.status !== 'pending') return;
  let status = 'pending';
  try {
    const response = await gateway.fetch(
      new Request('https://staff-kakao.internal/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': id },
        body: claim.delivery_payload,
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
      }),
    );
    if (response.ok) status = 'sent';
    else if (
      response.status >= 400 &&
      response.status < 500 &&
      ![408, 425, 429].includes(response.status)
    )
      status = 'failed';
  } catch {
    // 발송사가 이미 수락한 경우에도 같은 알림 키의 재시도는 한 건으로 처리합니다.
  }
  if (status === 'pending' && claim.delivery_attempts >= 8) status = 'failed';
  const next = Date.now() + Math.min(60, 2 ** (claim.delivery_attempts - 1)) * 60_000;
  await statement(
    env,
    `UPDATE staff_notifications SET status=?,sent_at=CASE WHEN ?='sent' THEN CURRENT_TIMESTAMP ELSE sent_at END,
    delivery_due_at=? WHERE id=? AND status='pending' AND delivery_attempts=?`,
    status,
    status,
    next,
    id,
    claim.delivery_attempts,
  ).run();
}

export async function retryStaffNotifications(env: Env) {
  const start = staffKakaoActivationTime(env);
  const gateway = env.STAFF_KAKAO;
  if (!gateway || start === null || start > Date.now() / 1000) return;
  const due = await rows<{ id: string }>(
    env,
    `SELECT id FROM staff_notifications WHERE status='pending'
    AND delivery_due_at<=? AND unixepoch(created_at)>=? ORDER BY delivery_due_at,id LIMIT 20`,
    Date.now(),
    start,
  );
  for (const { id } of due) await deliver(env, gateway, id, start);
}
