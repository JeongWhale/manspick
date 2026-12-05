// 코밴 결제창에 전송할 서명된 필드와 결제 결과 검증에 필요한 가맹점 설정입니다.
import { createHmac, randomBytes } from 'node:crypto';
import { koreaDate } from '@manspick/domain';
import type { Env } from '../runtime/env.ts';
import type { CheckoutContext } from './landing-checkout.ts';

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Seoul',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function kovanConfig(env: Env) {
  const key = env.KOVAN_API_KEY?.trim();
  const mid = env.KOVAN_MID?.trim();
  const base = URL.parse(env.KOVAN_PAY_URL?.trim() ?? '');
  if (
    !key ||
    !mid ||
    base?.protocol !== 'https:' ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  )
    return null;
  return {
    key,
    mid,
    base: base.href.replace(/\/+$/, ''),
    group: env.KOVAN_PAY_GROUP?.trim() || 'TOT',
    type: env.KOVAN_PAY_TYPE?.trim() || 'CC',
  };
}

export function issueKovan(
  config: NonNullable<ReturnType<typeof kovanConfig>>,
  { order, name, origin, mobile }: CheckoutContext,
) {
  const now = new Date();
  const date = koreaDate(now).replaceAll('-', '');
  const time = clock.format(now).replaceAll(':', '');
  const orderNo = `MP${date}${randomBytes(5).toString('hex').toUpperCase()}`;
  const amount = String(order.amount);
  return {
    provider: 'kovan' as const,
    orderNo,
    amount: order.amount,
    form: {
      action:
        config.base +
        (mobile ? '/mobilepage/common/mainFrame.pay' : '/paypage/common/mainFrame.pay'),
      method: 'POST' as const,
      fields: {
        mid: config.mid,
        rUrl: origin + '/api/pay/kovan-return',
        rMethod: 'POST',
        payGroup: config.group,
        payType: config.type,
        buyItemnm: order.productName,
        buyReqamt: amount,
        buyItemcd: order.pkg,
        buyerid: orderNo,
        buyernm: name,
        orderno: orderNo,
        orderdt: date,
        ordertm: time,
        checkHash: createHmac('sha256', config.key)
          .update(orderNo + date + time + amount)
          .digest('base64'),
        reserved01: Buffer.from(order.code, 'utf8').toString('hex'),
        notiUseYn: 'Y',
      },
    },
  };
}
