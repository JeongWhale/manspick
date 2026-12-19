// 코밴의 승인·취소 통보와 브라우저 복귀를 검증하고 서명된 승인은 예약과 방문 성과에, 서명된 취소는 주문·결제·예약 상태에 반영합니다.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError, parseLandingOrderCode } from '@manspick/domain';
import { approveLandingOrder } from './landing-booking.ts';
import { reflectLandingCancellation } from './landing-cancellation.ts';
import { isLandingOrderNo } from './landing-order-number.ts';
import { jsonBody } from '../http/input.ts';
import type { Env } from '../runtime/env.ts';

async function kovanResult(request: Request, env: Env) {
  const key = env.KOVAN_API_KEY?.trim();
  const mid = env.KOVAN_MID?.trim();
  if (!key || !mid) throw new DomainError('NOT_CONFIGURED', '결제 통보를 받을 수 없습니다.', 503);
  const body = await jsonBody(request, { allowUrlEncoded: true });
  const fields: Record<string, string> = {};
  for (const [name, value] of Object.entries(body)) {
    if (typeof value === 'string' || typeof value === 'number')
      fields[name.toUpperCase()] = String(value).trim();
  }
  if (fields.MID && fields.MID !== mid)
    throw new DomainError('INVALID_MID', '가맹점 정보가 다릅니다.', 403);
  const { RESULT_CODE: resultCode, TID: tid, CHECK_HASH: signature } = fields;
  const orderNo = fields.ORDERNO || fields.ORDER_NO;
  if (!resultCode || !tid || !orderNo || !isLandingOrderNo(orderNo, 'kovan'))
    throw new DomainError('INVALID_NOTIFICATION', '결제 통보 항목을 확인해주세요.');
  const expected = createHmac('sha256', key)
    .update(resultCode + tid + orderNo)
    .digest('base64');
  const verified = Boolean(signature && signature !== 'null');
  const provided = Buffer.from(signature ?? '');
  if (
    verified &&
    (provided.length !== expected.length || !timingSafeEqual(provided, Buffer.from(expected)))
  )
    throw new DomainError('INVALID_SIGNATURE', '결제 통보 서명이 유효하지 않습니다.', 401);
  const canceled = Boolean(fields.ORG_TID) || Number(fields.CANCEL_AMT) > 0;
  if (resultCode !== 'EC0000' || canceled)
    return { orderNo, tid, verified, canceled, approval: null, fields };

  const code = fields.RESERVED01;
  const approval =
    code && /^(?:[0-9a-f]{2})+$/i.test(code)
      ? parseLandingOrderCode(Buffer.from(code, 'hex').toString('utf8'))
      : null;
  if (!approval) throw new DomainError('INVALID_ORDER', '통보된 주문 구성을 확인할 수 없습니다.');
  const amount = fields.APPROAMT || fields.APPROVAMT || '';
  if (!/^\d+$/.test(amount) || Number(amount) !== approval.amount)
    throw new DomainError('AMOUNT_MISMATCH', '통보 금액이 주문 구성과 다릅니다.', 409);
  return { orderNo, tid, verified, canceled, approval, fields };
}

export async function acceptKovanNotification(request: Request, env: Env) {
  const { orderNo, tid, verified, canceled, approval, fields } = await kovanResult(request, env);
  if (verified && approval) {
    await approveLandingOrder(env, 'kovan', orderNo, 'kovan:' + tid, approval);
  }
  // 서명된 성공 취소만 반영합니다. 원거래 번호(ORG_TID)가 승인 때 저장한 거래와 같아야 합니다.
  const cancelAmount = fields.CANCEL_AMT ?? '';
  const cancellation =
    verified &&
    canceled &&
    fields.RESULT_CODE === 'EC0000' &&
    fields.ORG_TID &&
    /^\d+$/.test(cancelAmount) &&
    Number(cancelAmount) > 0
      ? await reflectLandingCancellation(env, {
          provider: 'kovan',
          orderNo,
          transactionId: 'kovan:' + fields.ORG_TID,
          eventKey: 'kovan:' + tid,
          amount: Number(cancelAmount),
          cancelledOn: (fields.CANCEL_DATE || fields.TRANDT || '').replace(/\D/g, '').slice(0, 8),
        })
      : undefined;
  console.info(
    JSON.stringify({
      event: 'kovan_payment_notification',
      orderNo,
      verified,
      canceled,
      amount: approval?.amount,
      ...(cancellation && { cancellation }),
    }),
  );
}

export async function kovanReturn(request: Request, env: Env) {
  const query = new URLSearchParams({ result: 'fail' });
  try {
    const { orderNo, approval, verified } = await kovanResult(request, env);
    query.set('orderNo', orderNo);
    if (approval) query.set('result', verified ? 'success' : 'pending');
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
  }
  return new Response(null, {
    status: 303,
    headers: { Location: '/pay-result?' + query, 'Cache-Control': 'no-store' },
  });
}
