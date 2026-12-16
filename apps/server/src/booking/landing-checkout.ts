// 원본 결제사 노출 설정에 따라 결제창을 발급하고 구매자와 검증된 견적을 승인·방문 통계에 연결합니다.
import type {
  LandingCheckoutResultDTO,
  LandingPaymentProvider,
  LandingPaymentProvidersDTO,
  LandingViewerDTO,
} from '@manspick/contracts';
import { buildLandingOrder, DomainError, type LandingOrder } from '@manspick/domain';
import { attributeLandingCheckout } from './landing-attribution.ts';
import { recordLandingOrder } from './landing-booking.ts';
import { allocateLandingOrderNo } from './landing-order-number.ts';
import { first } from '../database/statements.ts';
import { jsonBody } from '../http/input.ts';
import { currentActor } from '../security/sessions.ts';
import { localDemo, type Env } from '../runtime/env.ts';
import { issueKovan, kovanConfig } from './landing-kovan.ts';
import { issueLucy, lucyConfig, lucyProduction } from './landing-lucy.ts';

const landingOrigins = [
  'https://www.manspick.co.kr',
  'https://manspick-landing.manspick.workers.dev',
];
const providerNames: LandingPaymentProvider[] = ['lucy', 'kovan'];

export type CheckoutContext = {
  order: LandingOrder;
  orderNo: string;
  name: string;
  phone: string;
  mobile: boolean;
  origin: string;
};

function providerMode(env: Env) {
  const mode = env.PAY_PROVIDER?.trim().toLowerCase();
  return mode === 'lucy' || mode === 'kovan' ? mode : 'both';
}

function providers(env: Env) {
  const lucy = lucyConfig(env);
  const kovan = kovanConfig(env);
  return {
    lucy: lucy && ((context: CheckoutContext) => issueLucy(lucy, context)),
    kovan: kovan && ((context: CheckoutContext) => issueKovan(kovan, context)),
  };
}

export function landingPaymentProviders(env: Env): LandingPaymentProvidersDTO {
  const available = providers(env);
  return {
    buttons: providerMode(env) === 'both' ? providerNames : [],
    ready: providerNames.filter((name) => available[name]),
  };
}

async function issuePayment(env: Env, context: CheckoutContext, requested: unknown) {
  const available = providers(env);
  const mode = providerMode(env);
  const name = typeof requested === 'string' ? requested.trim().toLowerCase() : '';
  if (mode === 'both' && (name === 'lucy' || name === 'kovan')) {
    const issue = available[name];
    if (issue) return issue(context);
    if (available.lucy || available.kovan)
      throw new DomainError('PROVIDER_NOT_READY', '다른 결제사를 선택해주세요.', 503);
  } else {
    const order = mode === 'kovan' ? (['kovan', 'lucy'] as const) : providerNames;
    let error: unknown;
    for (const provider of order) {
      const issue = available[provider];
      if (!issue) continue;
      try {
        return await issue(context);
      } catch (cause) {
        error = cause;
      }
    }
    if (error) throw error;
  }
  throw new DomainError('NOT_CONFIGURED', '카카오톡으로 예약을 문의해주세요.', 503);
}

// 랜딩의 고객 로그인 상태입니다. 휴대전화 확인을 마친 회원 계정이면 이름·연락처를 함께 돌려줍니다.
async function landingMember(request: Request, env: Env) {
  const actor = await currentActor(request, env);
  if (actor?.kind !== 'customer') return { signedIn: false, member: null };
  const member = actor.customerId
    ? await first<{ id: string; name: string; phone: string }>(
        env,
        `SELECT c.id,c.name,c.phone FROM customers c WHERE c.id=? AND c.phone IS NOT NULL
          AND (EXISTS(SELECT 1 FROM customer_social_accounts WHERE customer_id=c.id)
            OR EXISTS(SELECT 1 FROM customer_credentials WHERE customer_id=c.id))`,
        actor.customerId,
      )
    : null;
  return { signedIn: true, member };
}

export async function landingViewer(request: Request, env: Env): Promise<LandingViewerDTO> {
  const { signedIn, member } = await landingMember(request, env);
  return { signedIn, member: member && { name: member.name, phone: member.phone } };
}

export async function issueLandingCheckout(
  request: Request,
  env: Env,
): Promise<LandingCheckoutResultDTO> {
  const origin = request.headers.get('Origin') ?? new URL(request.url).origin;
  if (!landingOrigins.includes(origin) && !localDemo(request, env))
    throw new DomainError('ORIGIN_DENIED', '결제할 사이트 주소를 확인해주세요.', 403);
  const input = await jsonBody(request);
  const order = buildLandingOrder(input);
  if (!order) throw new DomainError('INVALID_ORDER', '주문 구성을 확인할 수 없습니다.');
  // 회원으로 로그인했으면 화면 값 대신 본인 확인된 계정의 이름·연락처로 주문하고 계정에 연결합니다.
  const { member } = await landingMember(request, env);
  const name = member?.name.trim() || (typeof input.name === 'string' ? input.name.trim() : '');
  const phone =
    member?.phone ?? (typeof input.tel === 'string' ? input.tel.replace(/[ -]/g, '') : '');
  if (!name || name.length > 30 || !/^01\d{8,9}$/.test(phone))
    throw new DomainError('INVALID_BUYER', '이름과 휴대전화 번호를 확인해주세요.');
  if (input.termsConsent !== true || input.privacyConsent !== true)
    throw new DomainError('CONSENT_REQUIRED', '이용약관과 개인정보 수집·이용에 동의해주세요.');

  const orderNo = await allocateLandingOrderNo(env);
  const result = await issuePayment(
    env,
    { order, orderNo, origin, name, phone, mobile: input.mobile === true },
    input.provider,
  );
  await recordLandingOrder(env, result.provider, result.orderNo, order, {
    name,
    phone,
    customerId: member?.id ?? null,
    serviceNotificationConsent: input.serviceNotificationConsent === true,
  });
  if (result.provider === 'kovan' || lucyConfig(env)?.base === lucyProduction)
    await attributeLandingCheckout(env, result.orderNo, order, input.sessionId);
  console.info(
    JSON.stringify({
      event: 'landing_checkout_issued',
      provider: result.provider,
      orderNo: result.orderNo,
      amount: order.amount,
      orderCode: order.code,
    }),
  );
  return result;
}
