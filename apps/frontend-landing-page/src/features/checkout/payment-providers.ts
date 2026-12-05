// 결제 버튼과 준비 안내 화면에서 같은 결제사 이름을 사용합니다.
import type { LandingPaymentProvider } from '@manspick/contracts';

export const providerNames = {
  lucy: '루시페이먼츠',
  kovan: '코밴(KOVAN)',
} satisfies Record<LandingPaymentProvider, string>;

export function otherProvider(provider: LandingPaymentProvider) {
  return provider === 'kovan' ? 'lucy' : 'kovan';
}

export function preparingNote(provider: LandingPaymentProvider) {
  return `${providerNames[provider]} 결제는 준비 중입니다. ${providerNames[otherProvider(provider)]} 결제 버튼을 이용해 주세요.`;
}
