// 결제사의 반환 정보를 안내하며 실제 승인 여부는 서버 통보에서 확인합니다.
import Link from 'next/link';
import { ResultAction } from '../../features/checkout/result-action';
import styles from '../../features/checkout/checkout.module.css';
import { pageMetadata } from '../../features/seo';
import { kakaoUrl } from '../../features/site';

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
  const success = result === 'success';
  const number = typeof orderNo === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(orderNo) ? orderNo : '';
  return (
    <main className={styles.result} id="main-content">
      <section className={styles.card}>
        <h1>{success ? '결제가 접수되었습니다' : '결제가 완료되지 않았습니다'}</h1>
        <p>
          {success
            ? '결제 확인 후 입력하신 연락처로 촬영 일정을 안내해 드립니다.'
            : '결제가 취소되었거나 실패했습니다. 다시 시도하거나 카카오톡으로 문의해 주세요.'}
        </p>
        {number && <p>주문번호 {number}</p>}
        <ResultAction success={success} orderNo={number} />
        <Link className={styles.contact} href={kakaoUrl} target="_blank" rel="noopener noreferrer">
          카카오톡 문의
        </Link>
      </section>
    </main>
  );
}
