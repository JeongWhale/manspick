// 연결 준비 중인 결제사와 현재 이용할 수 있는 다른 결제 수단을 안내합니다.
import { ButtonLink } from '@manspick/design-system/components/button';
import { Icon } from '@manspick/design-system/icons';
import { otherProvider, providerNames } from '../../features/checkout/payment-providers';
import { ResultAction } from '../../features/checkout/result-action';
import styles from '../../features/checkout/checkout.module.css';
import { pageMetadata } from '../../features/seo';
import { kakaoUrl } from '../../features/site';

export const dynamic = 'force-dynamic';
export const metadata = {
  ...pageMetadata({
    title: '결제 준비 중',
    description: '연결을 준비하고 있는 결제사를 안내합니다.',
    path: '/pay-preparing',
    index: false,
  }),
  robots: { index: false, follow: false },
};

export default async function PayPreparingPage({
  searchParams,
}: {
  searchParams: Promise<{ provider?: string | string[] }>;
}) {
  const { provider } = await searchParams;
  const selected = provider === 'lucy' || provider === 'kovan' ? provider : undefined;
  return (
    <main className={styles.result} id="main-content">
      <section className={styles.resultCard}>
        <Icon name="clock" size={60} className={styles.preparingIcon} />
        <h1>{selected ? providerNames[selected] : '이 결제 수단'} 결제 준비 중</h1>
        <p>
          결제사 연결을 준비하고 있습니다. 결제는 진행되지 않았으며, 입력하신 정보도 전송되지
          않았습니다.
        </p>
        {selected && (
          <p>
            지금은 <strong>{providerNames[otherProvider(selected)]}</strong> 결제 버튼을 이용해
            주세요.
          </p>
        )}
        <ResultAction member={false} />
        <ButtonLink href={kakaoUrl} target="_blank" rel="noopener noreferrer">
          카카오톡 문의
        </ButtonLink>
      </section>
    </main>
  );
}
