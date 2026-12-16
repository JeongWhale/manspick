// 공개 랜딩에서 선택할 수 있는 결제사와 각 결제창의 전달 방식을 정의합니다.
import type { LandingSelection } from '@manspick/domain';

export type LandingPaymentProvider = 'lucy' | 'kovan';

export type LandingPaymentProvidersDTO = {
  buttons: LandingPaymentProvider[];
  ready: LandingPaymentProvider[];
};

export type LandingCheckoutRequestDTO = LandingSelection & {
  name: string;
  tel: string;
  mobile: boolean;
  /** 이용약관·취소환불 규정과 개인정보 수집·이용 필수 동의 */
  termsConsent: true;
  privacyConsent: true;
  provider?: LandingPaymentProvider;
  sessionId?: string;
  device?: 'mobile' | 'desktop';
};

export type LandingCheckoutResultDTO = { orderNo: string; amount: number } & (
  | { provider: 'lucy'; paymentUrl: string }
  | { provider: 'kovan'; form: { action: string; method: 'POST'; fields: Record<string, string> } }
);
