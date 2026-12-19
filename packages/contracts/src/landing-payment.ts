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
  /** 비회원이 예약 접수 알림톡과 촬영 준비 링크를 받는 데 동의했는지 */
  serviceNotificationConsent?: boolean;
  provider?: LandingPaymentProvider;
  sessionId?: string;
  device?: 'mobile' | 'desktop';
};

export type LandingCheckoutResultDTO = { orderNo: string; amount: number } & (
  | { provider: 'lucy'; paymentUrl: string }
  | { provider: 'kovan'; form: { action: string; method: 'POST'; fields: Record<string, string> } }
);

/** 랜딩 상단바와 결제 화면이 쓰는 현재 고객 로그인 상태입니다. 회원이면 본인 확인된 이름·연락처를 함께 줍니다. */
export type LandingViewerDTO = {
  signedIn: boolean;
  member: { name: string; phone: string } | null;
};
