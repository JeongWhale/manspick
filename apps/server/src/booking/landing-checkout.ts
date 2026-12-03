// 랜딩 가격표로 주문을 계산하고 결제사 토큰과 통합결제창 주소를 서버에서 발급합니다.
import type { LandingCheckoutResultDTO } from '@manspick/contracts';
import { buildLandingOrder, DomainError, koreaDate } from '@manspick/domain';
import { jsonBody } from '../http/input.ts';
import { localDemo, type Env } from '../runtime/env.ts';
import { validVisit } from '../analytics/analytics.ts';
import { statement } from '../database/statements.ts';

const sandbox = 'https://dev.lucypayments.com';
const production = 'https://pay.lucypayments.com';
const landingOrigins = [
  'https://www.manspick.co.kr',
  'https://manspick-landing.manspick.workers.dev',
];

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

export async function issueLandingCheckout(
  request: Request,
  env: Env,
): Promise<LandingCheckoutResultDTO> {
  const mid = env.LUCY_MID?.trim();
  const key = env.LUCY_API_KEY?.trim();
  const base = (env.LUCY_API_BASE?.trim() || sandbox).replace(/\/+$/, '');
  if (!mid || !key || !env.LUCY_NOTI_SECRET?.trim() || ![sandbox, production].includes(base))
    throw new DomainError('NOT_CONFIGURED', '카카오톡으로 예약을 문의해주세요.', 503);

  const origin = request.headers.get('Origin') ?? new URL(request.url).origin;
  if (!landingOrigins.includes(origin) && !localDemo(request, env))
    throw new DomainError('ORIGIN_DENIED', '결제할 사이트 주소를 확인해주세요.', 403);
  const input = await jsonBody(request);
  const order = buildLandingOrder(input);
  if (!order) throw new DomainError('INVALID_ORDER', '주문 구성을 확인할 수 없습니다.');
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const phone = typeof input.tel === 'string' ? input.tel.replace(/[ -]/g, '') : '';
  if (!name || name.length > 30 || !/^\d{10,11}$/.test(phone))
    throw new DomainError('INVALID_BUYER', '이름과 연락처를 확인해주세요.');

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
      type: input.mobile === true ? 'M' : 'P',
      successUrl: `${resultUrl}?result=success&orderNo=${orderNo}`,
      failUrl: `${resultUrl}?result=fail&orderNo=${orderNo}`,
      reservedIndex: order.code,
    },
    ready.token,
  );
  const url = typeof checkout.paymentUrl === 'string' ? URL.parse(checkout.paymentUrl) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password)
    throw new DomainError('LUCY_CHECKOUT', '결제창 주소를 확인할 수 없습니다.', 502);
  const sessionId = validVisit(input.sessionId);
  if (sessionId && base === production) {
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
  console.info(
    JSON.stringify({
      event: 'landing_checkout_issued',
      orderNo,
      amount: order.amount,
      orderCode: order.code,
    }),
  );
  return { orderNo, amount: order.amount, paymentUrl: url.href };
}
