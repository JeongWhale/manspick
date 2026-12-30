// 발송 가능한 경로를 고르고 기존 알림의 수신자와 데이터를 승인된 알림톡 템플릿에 맞춥니다.
import { dateTime } from '@manspick/domain';
import { first } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import type { AlimtalkMessage } from './solapi-api.ts';
import { hasSolapiCredentials, isLiveAlimtalkEnvironment, sendAlimtalk } from './send-alimtalk.ts';

export type DeliveryProvider = 'gateway' | 'solapi';
type QueueResult = 'accepted' | 'failed' | 'pending';

function providers(env: Env, gateway: Env['STAFF_KAKAO'], solapiConfigured: boolean) {
  if (!isLiveAlimtalkEnvironment(env)) return null;
  const legacy = gateway ? 'gateway' : null;
  const solapi = solapiConfigured && hasSolapiCredentials(env) ? 'solapi' : null;
  return legacy || solapi ? ([legacy, solapi] as const) : null;
}

// 이전 기간의 대체 경로입니다. 계정에 번호가 없는 직원만 secret의 번호로 보냅니다.
function legacyStaffRecipients(env: Env): Record<string, string> | null {
  try {
    const recipients = JSON.parse(env.SOLAPI_STAFF_RECIPIENTS ?? 'null');
    if (!recipients || typeof recipients !== 'object' || Array.isArray(recipients)) return null;
    const values = Object.values(recipients);
    return values.length && values.every((value) => typeof value === 'string' && value.trim())
      ? recipients
      : null;
  } catch {
    return null;
  }
}

// 수신 번호는 발송 시점에 직원 계정에서 읽으므로 새 직원도 재배포 없이 대상에 포함됩니다.
export async function staffRecipient(env: Env, staffId: string) {
  const staff = await first<{ phone: string | null }>(
    env,
    'SELECT phone FROM staff WHERE id=? AND active=1',
    staffId,
  );
  if (!staff) return null;
  return staff.phone || legacyStaffRecipients(env)?.[staffId] || null;
}

export function staffDeliveryProviders(env: Env) {
  return providers(
    env,
    env.STAFF_KAKAO,
    Boolean(
      env.SOLAPI_TEMPLATE_ASSIGNMENT?.trim() && env.SOLAPI_TEMPLATE_SCHEDULE_CONFIRMED?.trim(),
    ),
  );
}

export function bookingLinkDeliveryProviders(env: Env) {
  if (!env.BOOKING_LINK_ENCRYPTION_KEY) return null;
  return providers(env, env.KAKAO_ALIMTALK, Boolean(env.SOLAPI_TEMPLATE_BOOKING_RECEIVED?.trim()));
}

export async function sendGatewayNotification(
  gateway: NonNullable<Env['STAFF_KAKAO']>,
  url: string,
  key: string,
  body: string | ArrayBuffer,
): Promise<QueueResult> {
  const response = await gateway.fetch(
    new Request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
    }),
  );
  if (response.ok) return 'accepted';
  if (response.status >= 400 && response.status < 500 && ![408, 425, 429].includes(response.status))
    return 'failed';
  return 'pending';
}

async function submit(env: Env, message: AlimtalkMessage): Promise<QueueResult> {
  const result = await sendAlimtalk(env, message);
  if (result.status === 'accepted') return 'accepted';
  if (result.status === 'retryable' || result.status === 'disabled') return 'pending';
  // 응답이 유실된 건은 솔라피 원장에 남기고 자동 재발송을 끝냅니다.
  return 'failed';
}

export async function sendStaffSolapi(env: Env, id: string, payload: string): Promise<QueueResult> {
  const item = JSON.parse(payload);
  if (!item || typeof item.staffId !== 'string') return 'failed';
  if (typeof item.bookingId !== 'string' || !item.bookingId) return 'failed';
  // 번호가 없는 직원은 보낼 곳이 없으므로 재시도하지 않고 실패로 남겨 수신함에서 확인하게 합니다.
  const to = await staffRecipient(env, item.staffId);
  if (!to) return 'failed';
  const deliveryKey = 'staff:' + id;
  const variables: Record<string, string> = { '#{bookingId}': item.bookingId };
  if (item.template === 'assignment' && env.SOLAPI_TEMPLATE_ASSIGNMENT)
    return submit(env, { deliveryKey, to, templateId: env.SOLAPI_TEMPLATE_ASSIGNMENT, variables });
  if (
    item.template !== 'schedule_confirmed' ||
    !env.SOLAPI_TEMPLATE_SCHEDULE_CONFIRMED ||
    typeof item.location !== 'string' ||
    !item.location.trim() ||
    typeof item.startsAt !== 'string' ||
    !Number.isFinite(Date.parse(item.startsAt))
  )
    return 'failed';
  variables['#{startsAt}'] = dateTime(item.startsAt);
  variables['#{location}'] = item.location;
  return submit(env, {
    deliveryKey,
    to,
    templateId: env.SOLAPI_TEMPLATE_SCHEDULE_CONFIRMED,
    variables,
  });
}

export async function sendBookingLinkSolapi(
  env: Env,
  shootId: string,
  body: ArrayBuffer,
): Promise<QueueResult> {
  const item = JSON.parse(new TextDecoder().decode(body));
  if (
    item?.template !== 'booking_received' ||
    !env.SOLAPI_TEMPLATE_BOOKING_RECEIVED ||
    typeof item.to !== 'string' ||
    typeof item.variables?.url !== 'string' ||
    !item.variables.url
  )
    return 'failed';
  return submit(env, {
    deliveryKey: 'booking-link:' + shootId,
    to: item.to,
    templateId: env.SOLAPI_TEMPLATE_BOOKING_RECEIVED,
    variables: { '#{url}': item.variables.url },
  });
}
