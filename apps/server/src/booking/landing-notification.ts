// 루시페이먼츠 승인·취소 통보의 가맹점, 서명, 주문 금액을 확인하고 최초 승인은 예약으로, 취소는 주문·결제·예약 상태로 반영합니다.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError, parseLandingOrderCode } from '@manspick/domain';
import { jsonBody } from '../http/input.ts';
import type { Env } from '../runtime/env.ts';
import { approveLandingOrder } from './landing-booking.ts';
import { reflectLandingCancellation } from './landing-cancellation.ts';
import { isLandingOrderNo } from './landing-order-number.ts';

function field(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function won(value: unknown) {
  const text = field(value);
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.0+)?$/.test(text)) return '';
  return text.replaceAll(',', '').replace(/\.0+$/, '');
}

export async function acceptLandingNotification(request: Request, env: Env) {
  const mid = env.LUCY_MID?.trim();
  const secret = env.LUCY_NOTI_SECRET?.trim();
  if (!mid || !secret)
    throw new DomainError('NOT_CONFIGURED', '결제 통보를 받을 수 없습니다.', 503);
  const body = await jsonBody(request, { allowUrlEncoded: true });
  if (field(body.mid) !== mid) throw new DomainError('INVALID_MID', '가맹점 정보가 다릅니다.', 403);

  const canceled = /CANCEL|PARTIAL/i.test(field(body.status));
  const approved = won(body.approve_amount);
  const signedAmount = canceled ? won(body.cancel_amount) : approved;
  const date = (
    canceled ? field(body.cancel_date) || field(body.approve_date) : field(body.approve_date)
  )
    .replace(/\D/g, '')
    .slice(0, 8);
  const tid = field(body.tid);
  const authNo = field(body.auth_no);
  if (
    !Number.isSafeInteger(Number(signedAmount)) ||
    Number(signedAmount) <= 0 ||
    !/^\d{8}$/.test(date) ||
    !tid ||
    !authNo ||
    tid.includes('|') ||
    authNo.includes('|')
  )
    throw new DomainError('INVALID_NOTIFICATION', '결제 통보 항목을 확인해주세요.');

  const signed = [mid, tid, authNo, signedAmount, date].join('|');
  const digest = createHmac('sha256', secret).update(signed, 'utf8').digest();
  const signature = field(body.signature);
  if (!/^[a-f\d]{64}$/i.test(signature) || !timingSafeEqual(Buffer.from(signature, 'hex'), digest))
    throw new DomainError('INVALID_SIGNATURE', '결제 통보 서명이 유효하지 않습니다.', 401);

  const order = parseLandingOrderCode(body.reserved_index_1);
  const orderNo = field(body.order_no);
  if (!order || order.code !== body.reserved_index_1 || !isLandingOrderNo(orderNo, 'lucy'))
    throw new DomainError('INVALID_ORDER', '통보된 주문 구성을 확인할 수 없습니다.');
  if (Number(approved) !== order.amount || Number(signedAmount) > order.amount)
    throw new DomainError('AMOUNT_MISMATCH', '통보 금액이 주문 구성과 다릅니다.', 409);
  // 결제창을 발급한 주문과 일치하는 최초 승인을 기록하고 예약을 만듭니다. 이후 취소 시에도 최초 승인 시점은 유지합니다.
  const status = field(body.status).toUpperCase();
  if (status === 'APPROVE') {
    await approveLandingOrder(env, 'lucy', orderNo, tid, order);
  }
  // 같은 취소 통보의 서명은 같으므로 재전송은 한 번만 반영됩니다.
  const cancellation = canceled
    ? await reflectLandingCancellation(env, {
        provider: 'lucy',
        orderNo,
        transactionId: tid,
        eventKey: `lucy:${tid}:${signature.toLowerCase()}`,
        amount: Number(signedAmount),
        cancelledOn: date,
      })
    : undefined;
  console.info(
    JSON.stringify({
      event: 'landing_payment_notification',
      orderNo,
      amount: Number(signedAmount),
      canceled,
      ...(cancellation && { cancellation }),
    }),
  );
}
