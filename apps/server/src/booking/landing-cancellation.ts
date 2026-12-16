// 서명이 확인된 결제사 취소 통보를 랜딩 주문·결제 기록에 남기고, 전액 취소면 연결된 예약을 취소합니다.
import { batch, first, statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { id } from '../security/crypto.ts';
import type { LandingProvider } from './landing-booking.ts';

export const PG_CANCEL_REASON = '결제사 취소 통보';

type CancelRow = {
  order_no: string;
  amount: number;
  transaction_id: string | null;
  shoot_id: string | null;
  cancelled_at: string | null;
};

export type LandingCancellation = {
  provider: LandingProvider;
  orderNo: string;
  /** 승인 때 저장한 거래 번호(코밴은 'kovan:' 접두사 포함) */
  transactionId: string;
  /** 같은 취소 통보가 다시 와도 한 번만 반영하는 식별값 */
  eventKey: string;
  amount: number;
  cancelledOn: string;
};

// 결과: 'ignored'(주문·거래 불일치), 'duplicate'(이미 반영), 'partial'(부분 취소), 'full'(전액 취소)
export async function reflectLandingCancellation(env: Env, cancel: LandingCancellation) {
  const row = await first<CancelRow>(
    env,
    `SELECT order_no,amount,transaction_id,shoot_id,cancelled_at FROM landing_orders
     WHERE order_no=? AND provider=?`,
    cancel.orderNo,
    cancel.provider,
  );
  if (!row || (row.transaction_id && row.transaction_id !== cancel.transactionId))
    return 'ignored' as const;
  if (
    await first(env, 'SELECT 1 FROM landing_order_cancellations WHERE event_key=?', cancel.eventKey)
  )
    return 'duplicate' as const;

  const now = new Date().toISOString();
  const total = `MIN(?,(SELECT COALESCE(SUM(amount),0) FROM landing_order_cancellations WHERE order_no=?))`;
  await batch(env, [
    statement(
      env,
      `INSERT INTO landing_order_cancellations(event_key,order_no,amount,cancelled_on) VALUES(?,?,?,?)`,
      cancel.eventKey,
      row.order_no,
      Math.min(cancel.amount, row.amount),
      cancel.cancelledOn,
    ),
    // 승인 통보보다 취소 통보가 먼저 오면 거래 번호를 먼저 묶어 이후 승인으로 예약이 생기지 않게 합니다.
    statement(
      env,
      `UPDATE landing_orders SET transaction_id=COALESCE(transaction_id,?),cancelled_amount=${total},
        cancelled_at=CASE WHEN ${total}>=amount THEN COALESCE(cancelled_at,?) ELSE cancelled_at END
       WHERE order_no=?`,
      cancel.transactionId,
      row.amount,
      row.order_no,
      row.amount,
      row.order_no,
      now,
      row.order_no,
    ),
    statement(
      env,
      `UPDATE payments SET cancelled_amount=(SELECT cancelled_amount FROM landing_orders WHERE order_no=?),
        cancelled_at=(SELECT cancelled_at FROM landing_orders WHERE order_no=?)
       WHERE shoot_id=(SELECT shoot_id FROM landing_orders WHERE order_no=?) AND provider=? AND provider_transaction_id=?`,
      row.order_no,
      row.order_no,
      row.order_no,
      cancel.provider,
      cancel.transactionId,
    ),
  ]);
  const after = await first<CancelRow>(
    env,
    'SELECT order_no,amount,transaction_id,shoot_id,cancelled_at FROM landing_orders WHERE order_no=?',
    row.order_no,
  );
  if (!after?.cancelled_at) {
    if (after?.shoot_id) await recordPartial(env, after.shoot_id, cancel.amount);
    return 'partial' as const;
  }
  if (after.shoot_id) await cancelShoot(env, after.shoot_id, now);
  return 'full' as const;
}

// 부분 취소는 예약을 유지하고 담당자가 볼 수 있게 이력만 남깁니다.
async function recordPartial(env: Env, shootId: string, amount: number) {
  await statement(
    env,
    `INSERT INTO timeline(id,shoot_id,from_status,to_status,actor_id,actor_name,reason)
     SELECT ?,id,status,status,'system','시스템',? FROM shoots WHERE id=?`,
    id(),
    `${PG_CANCEL_REASON} · 부분 취소 ${amount.toLocaleString('ko-KR')}원 · 예약 유지, 확인 필요`,
    shootId,
  ).run();
}

// 직원의 예약 취소와 같은 정리(일정 칸 해제, 대기 알림 취소, 담당 디렉터 해제)를 한 번만 실행합니다.
async function cancelShoot(env: Env, shootId: string, now: string) {
  const shoot = await first<{ status: string; version: number }>(
    env,
    'SELECT status,version FROM shoots WHERE id=?',
    shootId,
  );
  if (!shoot || shoot.status === 'cancelled') return;
  const guard = id();
  await batch(env, [
    statement(
      env,
      `INSERT INTO mutation_guards(id,ok) SELECT ?,CASE WHEN EXISTS(
        SELECT 1 FROM shoots WHERE id=? AND status=? AND version=?) THEN 1 ELSE 0 END`,
      guard,
      shootId,
      shoot.status,
      shoot.version,
    ),
    statement(env, 'DELETE FROM slots WHERE shoot_id=?', shootId),
    statement(
      env,
      "UPDATE notifications SET state='cancelled' WHERE shoot_id=? AND state='local_pending'",
      shootId,
    ),
    statement(
      env,
      `UPDATE shoots SET status='cancelled',cancelled_at=?,cancelled_reason=?,director_id=NULL,version=version+1
       WHERE id=?`,
      now,
      PG_CANCEL_REASON,
      shootId,
    ),
    statement(
      env,
      "INSERT INTO timeline(id,shoot_id,from_status,to_status,actor_id,actor_name,reason) VALUES(?,?,?,'cancelled','system','시스템',?)",
      id(),
      shootId,
      shoot.status,
      `취소: ${PG_CANCEL_REASON} · 전액 취소`,
    ),
    statement(env, 'DELETE FROM mutation_guards WHERE id=?', guard),
  ]);
}
