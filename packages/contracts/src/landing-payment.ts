// 공개 랜딩의 결제창 발급 요청과 성공 응답입니다.
import type { LandingSelection } from '@manspick/domain';

export type LandingCheckoutRequestDTO = LandingSelection & {
  name: string;
  tel: string;
  mobile: boolean;
  sessionId?: string;
  device?: 'mobile' | 'desktop';
};
export type LandingCheckoutResultDTO = { orderNo: string; amount: number; paymentUrl: string };
