// 이전 주문에서 이미 대기 중인 예약 링크 알림톡의 재시도를 마칩니다.
import { first, rows, statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';

const encoder = new TextEncoder();

async function encryptionKey(env: Env) {
  const bytes = Uint8Array.from(atob(env.BOOKING_LINK_ENCRYPTION_KEY ?? ''), (c) =>
    c.charCodeAt(0),
  );
  if (bytes.length !== 32) throw new Error('Invalid booking link encryption key');
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function sendBookingLinkNotification(env: Env, shootId: string) {
  const gateway = env.KAKAO_ALIMTALK;
  if (!gateway || !env.BOOKING_LINK_ENCRYPTION_KEY) return 'pending' as const;
  const now = Date.now();
  // 재시도 작업들이 같은 건을 동시에 보내지 않도록 짧게 선점합니다.
  const claim = await first<{ payload: string; attempts: number }>(
    env,
    `UPDATE booking_link_notifications SET next_attempt_at=?,attempts=attempts+1
     WHERE shoot_id=? AND state='pending' AND next_attempt_at<=? RETURNING payload,attempts`,
    now + 60_000,
    shootId,
    now,
  );
  if (!claim) {
    const current = await first<{ state: string }>(
      env,
      'SELECT state FROM booking_link_notifications WHERE shoot_id=?',
      shootId,
    );
    return current?.state === 'accepted'
      ? 'accepted'
      : current?.state === 'pending'
        ? 'pending'
        : 'unavailable';
  }
  let state: 'accepted' | 'failed' | 'pending' = 'pending';
  try {
    const bytes = Uint8Array.from(atob(claim.payload), (c) => c.charCodeAt(0));
    const body = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: encoder.encode(shootId) },
      await encryptionKey(env),
      bytes.subarray(12),
    );
    const response = await gateway.fetch(
      new Request('https://alimtalk.internal/booking-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': shootId },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
      }),
    );
    if (response.ok) state = 'accepted';
    else if (
      response.status >= 400 &&
      response.status < 500 &&
      ![408, 425, 429].includes(response.status)
    )
      state = 'failed';
  } catch {
    // 일시적인 발송 장애여도 고객은 이미 발급된 링크로 예약을 이어갈 수 있습니다.
  }
  const next = Date.now() + Math.min(60, 2 ** Math.min(6, claim.attempts - 1)) * 60_000;
  await statement(
    env,
    `UPDATE booking_link_notifications SET state=?,payload=CASE WHEN ?='pending' THEN payload END,next_attempt_at=?
     WHERE shoot_id=? AND state='pending' AND attempts=?`,
    state,
    state,
    next,
    shootId,
    claim.attempts,
  ).run();
  return state === 'failed' ? 'unavailable' : state;
}

export async function retryBookingLinkNotifications(env: Env) {
  if (!env.KAKAO_ALIMTALK || !env.BOOKING_LINK_ENCRYPTION_KEY) return;
  const due = await rows<{ shoot_id: string }>(
    env,
    "SELECT shoot_id FROM booking_link_notifications WHERE state='pending' AND next_attempt_at<=? ORDER BY next_attempt_at LIMIT 20",
    Date.now(),
  );
  for (const row of due) await sendBookingLinkNotification(env, row.shoot_id);
}
