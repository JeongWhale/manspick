// 발급된 결제창과 일치하는 최초 승인만 익명 세션 성과에 반영합니다.
import type { LandingOrder } from '@manspick/domain';
import { validVisit } from '../analytics/analytics.ts';
import { statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';

export async function attributeLandingCheckout(
  env: Env,
  orderNo: string,
  order: LandingOrder,
  visit: unknown,
) {
  const sessionId = validVisit(visit);
  if (sessionId) {
    // 분석 기록 실패가 발급된 결제창을 고객에게 전달하는 것을 막지 않습니다.
    try {
      await statement(
        env,
        'INSERT INTO landing_checkout_attributions(order_no,session_id,order_code,amount) VALUES(?,?,?,?)',
        orderNo,
        sessionId,
        order.code,
        order.amount,
      ).run();
    } catch {
      console.warn('landing_checkout_attribution_unavailable');
    }
  }
}

export async function approveLandingCheckout(
  env: Env,
  orderNo: string,
  tid: string,
  order: LandingOrder,
) {
  await statement(
    env,
    `UPDATE OR IGNORE landing_checkout_attributions SET transaction_id=?, approved_at=CURRENT_TIMESTAMP
       WHERE order_no=? AND order_code=? AND amount=? AND approved_at IS NULL`,
    tid,
    orderNo,
    order.code,
    order.amount,
  ).run();
}
