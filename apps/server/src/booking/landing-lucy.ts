// 루시페이먼츠의 가맹점 설정을 검사하고 토큰으로 결제창을 발급합니다.
import { DomainError, koreaDate } from '@manspick/domain';
import type { Env } from '../runtime/env.ts';
import type { CheckoutContext } from './landing-checkout.ts';

const sandbox = 'https://dev.lucypayments.com';
export const lucyProduction = 'https://pay.lucypayments.com';

export function lucyConfig(env: Env) {
  const mid = env.LUCY_MID?.trim();
  const key = env.LUCY_API_KEY?.trim();
  const base = (env.LUCY_API_BASE?.trim() || sandbox).replace(/\/+$/, '');
  if (!mid || !key || !env.LUCY_NOTI_SECRET?.trim() || ![sandbox, lucyProduction].includes(base))
    return null;
  return { mid, key, base };
}

async function lucyPost(
  endpoint: string,
  apiKey: string,
  payload: Record<string, string>,
  token?: string,
): Promise<Record<string, unknown>> {
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...(token ? { TOKEN: token } : {}),
      },
      body: JSON.stringify(payload),
    });
    const result: unknown = await response.json();
    if (result && typeof result === 'object' && 'resultCode' in result) {
      if (response.ok && result.resultCode === '0000') return result;
      if (result.resultCode === '9991')
        throw new DomainError(
          'LUCY_AUTH',
          '결제사 인증에 실패했습니다. 상담으로 문의해주세요.',
          502,
        );
    }
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError('LUCY_UNREACHABLE', '결제사에 연결할 수 없습니다.', 502);
  }
  throw new DomainError('LUCY_UNAVAILABLE', '결제사가 요청을 처리하지 못했습니다.', 502);
}

export async function issueLucy(
  { mid, key, base }: NonNullable<ReturnType<typeof lucyConfig>>,
  { order, origin, name, phone, mobile }: CheckoutContext,
) {
  const ready = await lucyPost(base + '/api/pay/ready', key, { mid });
  if (typeof ready.token !== 'string' || !ready.token)
    throw new DomainError('LUCY_READY', '결제사 인증 토큰을 발급받지 못했습니다.', 502);
  const orderNo = `MP${koreaDate().replaceAll('-', '')}-${crypto.randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`;
  const resultUrl = origin + '/pay-result';
  const checkout = await lucyPost(
    base + '/api/pay/checkout',
    key,
    {
      mid,
      orderNo,
      amount: String(order.amount),
      productName: order.productName,
      customerName: name,
      customerPhone: phone,
      type: mobile ? 'M' : 'P',
      successUrl: `${resultUrl}?result=success&orderNo=${orderNo}`,
      failUrl: `${resultUrl}?result=fail&orderNo=${orderNo}`,
      reservedIndex: order.code,
    },
    ready.token,
  );
  const url = typeof checkout.paymentUrl === 'string' ? URL.parse(checkout.paymentUrl) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password)
    throw new DomainError('LUCY_CHECKOUT', '결제창 주소를 확인할 수 없습니다.', 502);
  return { provider: 'lucy' as const, orderNo, amount: order.amount, paymentUrl: url.href };
}
