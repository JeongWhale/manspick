// 공개 경로로 받은 외부 플랫폼 결제를 직원이 확인하기 전까지 알림을 보류하고, 확인 명령을 준비합니다.
import { DomainError } from '@manspick/domain';
import { first, statement } from '../database/statements.ts';
import { id } from '../security/crypto.ts';
import { operator } from '../security/permissions.ts';
import type { CommandContext, PreparedCommand } from './commands/types.ts';

export const EXTERNAL_PAYMENT_CHANNELS = ['kmong', 'frip', 'soomgo', 'smartstore'];

const channelLabels: Record<string, string> = {
  kmong: '크몽',
  frip: '프립',
  soomgo: '숨고',
  smartstore: '스마트스토어',
};

// 결제가 확정된 예약에만 남기는 고객 안내 발송 확인 항목입니다.
export const BOOKING_RECEIVED_NOTICE = '예약 접수 완료';

// 기본 결제가 직원 확인을 기다리는 예약입니다. 이 동안 직원·고객 알림을 보내지 않습니다.
export function awaitingPaymentConfirmation(bookingIdColumn: string) {
  return `EXISTS(SELECT 1 FROM payments pending_payment WHERE pending_payment.shoot_id=${bookingIdColumn}
    AND pending_payment.kind='base' AND pending_payment.state='pending')`;
}

const pendingExternalPayment = `SELECT id,channel FROM payments WHERE shoot_id=? AND kind='base'
  AND state='pending' AND channel IN (${EXTERNAL_PAYMENT_CHANNELS.map(() => '?').join(',')})`;

export async function hasPendingExternalPayment(env: CommandContext['env'], shootId: string) {
  return Boolean(await first(env, pendingExternalPayment, shootId, ...EXTERNAL_PAYMENT_CHANNELS));
}

// 직원이 플랫폼 주문을 확인한 뒤 기본 결제를 확정하고, 보류한 접수 안내 확인 항목을 만듭니다.
export async function preparePaymentConfirmation({
  env,
  actor,
  shoot,
  shootId,
  now,
}: CommandContext): Promise<PreparedCommand> {
  operator(actor);
  const payment = await first<{ id: string; channel: string }>(
    env,
    pendingExternalPayment,
    shootId,
    ...EXTERNAL_PAYMENT_CHANNELS,
  );
  if (!payment)
    throw new DomainError('PAYMENT_NOT_PENDING', '확인을 기다리는 플랫폼 결제가 없습니다.', 409);
  return {
    to: shoot.status,
    reason: `${channelLabels[payment.channel] ?? payment.channel} 결제 확인 완료`,
    condition: {
      sql: "EXISTS(SELECT 1 FROM payments WHERE id=? AND state='pending')",
      values: [payment.id],
    },
    statements: [
      statement(
        env,
        `UPDATE payments SET state='confirmed',confirmed_at=?,confirmed_by=(SELECT id FROM staff WHERE id=?)
         WHERE id=? AND state='pending'`,
        now,
        actor.id,
        payment.id,
      ),
      statement(
        env,
        "INSERT INTO notifications(id,shoot_id,kind,body,send_at) VALUES(?,?,'booking',?,?)",
        id(),
        shootId,
        BOOKING_RECEIVED_NOTICE,
        now,
      ),
    ],
  };
}
