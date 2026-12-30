// 유효한 직원 배정의 알림을 처음 선택한 발송 경로로 전송하고 결과를 수신함에 기록합니다.
import { first, rows, statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { customerFixtureSnapshot } from '../security/customer-fixture.ts';
import { awaitingPaymentConfirmation } from '../shoots/payment-confirmation.ts';
import {
  sendGatewayNotification,
  sendStaffSolapi,
  staffDeliveryProviders,
  type DeliveryProvider,
} from './solapi-templates.ts';

// 마이그레이션 직후 이전 Worker가 시도한 건도 당시의 어댑터에서만 재시도합니다.
const providerAvailable =
  "((delivery_provider IS NULL AND delivery_attempts=0) OR COALESCE(delivery_provider,'gateway') IN (?,?))";
// 결제 확인을 기다리는 예약의 알림은 대기 상태로 두었다가 직원이 결제를 확인하면 보냅니다.
const paymentSettled = `NOT ${awaitingPaymentConfirmation('staff_notifications.booking_id')}`;

export function staffKakaoActivationTime(env: Env, providers = staffDeliveryProviders(env)) {
  if (!providers) return null;
  const at = env.STAFF_KAKAO_START_AT ?? '';
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(at)) return null;
  const time = Date.parse(at);
  return Number.isFinite(time) && new Date(time).toISOString().replace('.000Z', 'Z') === at
    ? time / 1000
    : null;
}

async function deliver(
  env: Env,
  providers: NonNullable<ReturnType<typeof staffDeliveryProviders>>,
  id: string,
  start: number,
) {
  const now = Date.now();
  const claim = await first<{
    status: string;
    delivery_payload: string;
    delivery_attempts: number;
    delivery_provider: DeliveryProvider;
  }>(
    env,
    `UPDATE staff_notifications SET
      status=CASE WHEN delivery_payload IS NOT NULL AND EXISTS(
        SELECT 1 FROM booking_staff b JOIN staff st ON st.id=b.staff_id JOIN shoots s ON s.id=b.booking_id
        WHERE b.booking_id=staff_notifications.booking_id AND b.staff_id=staff_notifications.staff_id
        AND b.released_at IS NULL AND st.active=1 AND s.status!='cancelled' AND NOT COALESCE(${customerFixtureSnapshot},0)
        AND ((b.role='director' AND st.role='director') OR (b.role='cs' AND st.role IN ('admin','staff')))
      ) THEN 'pending' ELSE 'cancelled' END,
      delivery_provider=COALESCE(delivery_provider,CASE WHEN delivery_attempts>0 THEN 'gateway' END,?,?),
      delivery_attempts=delivery_attempts+1,delivery_due_at=?
      WHERE id=? AND status='pending' AND delivery_due_at<=? AND unixepoch(created_at)>=?
        AND ${providerAvailable} AND ${paymentSettled}
      RETURNING status,delivery_payload,delivery_attempts,delivery_provider`,
    ...providers,
    now + 60_000,
    id,
    now,
    start,
    ...providers,
  );
  if (!claim || claim.status !== 'pending') return;
  let status = 'pending';
  try {
    const result =
      claim.delivery_provider === 'gateway'
        ? await sendGatewayNotification(
            env.STAFF_KAKAO!,
            'https://staff-kakao.internal/notifications',
            id,
            claim.delivery_payload,
          )
        : await sendStaffSolapi(env, id, claim.delivery_payload);
    status = result === 'accepted' ? 'sent' : result;
  } catch {
    // 저장소 또는 어댑터 일시 장애는 선점한 발송 경로와 같은 키로 재시도합니다.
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
  const providers = staffDeliveryProviders(env);
  const start = staffKakaoActivationTime(env, providers);
  if (!providers || start === null || start > Date.now() / 1000) return;
  const due = await rows<{ id: string }>(
    env,
    `SELECT id FROM staff_notifications WHERE status='pending'
    AND delivery_due_at<=? AND unixepoch(created_at)>=? AND ${providerAvailable} AND ${paymentSettled}
    ORDER BY delivery_due_at,id LIMIT 20`,
    Date.now(),
    start,
    ...providers,
  );
  for (const { id } of due) await deliver(env, providers, id, start);
}
