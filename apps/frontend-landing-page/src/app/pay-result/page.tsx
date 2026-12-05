// 결제사의 반환 정보를 안내하며 실제 승인 여부는 서버 통보에서 확인합니다.
import { PaymentResultCard } from '../../features/checkout/payment-result-card';
import styles from '../../features/checkout/checkout.module.css';
import { pageMetadata } from '../../features/seo';

export const dynamic = 'force-dynamic';
export const metadata = {
  ...pageMetadata({
    title: '결제 결과',
    description: '맨즈픽 결제창의 처리 결과를 안내합니다.',
    path: '/pay-result',
    index: false,
  }),
  robots: { index: false, follow: false },
};

export default async function PayResultPage({
  searchParams,
}: {
  searchParams: Promise<{ result?: string; orderNo?: string }>;
}) {
  const { result, orderNo } = await searchParams;
  const outcome = result === 'success' || result === 'pending' ? result : 'fail';
  const number = typeof orderNo === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(orderNo) ? orderNo : '';
  return (
    <main className={styles.result} id="main-content">
      <PaymentResultCard result={outcome} orderNo={number} />
    </main>
  );
}
