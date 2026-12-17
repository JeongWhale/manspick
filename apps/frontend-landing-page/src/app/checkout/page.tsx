// 링크에서 선택한 상품과 옵션을 읽어 서버에서 주문을 만들고 Figma ⑦(회원)·⑦-g(비회원, guest=1) 결제 화면을 보여줍니다.
import Link from 'next/link';
import { AppBar } from '@manspick/design-system/components/app-bar';
import { manspickWordmark } from '@manspick/design-system/assets';
import { buildLandingOrder } from '@manspick/domain';
import { CheckoutForm } from '../../features/checkout/checkout-form';
import styles from '../../features/checkout/checkout.module.css';
import { pageMetadata } from '../../features/seo';

export const dynamic = 'force-dynamic';
export const metadata = {
  ...pageMetadata({
    title: '결제하기',
    description: '선택한 촬영 패키지와 추가 옵션을 확인하고 결제를 진행하세요.',
    path: '/checkout',
    index: false,
  }),
  robots: { index: false, follow: false },
};

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const order = buildLandingOrder({
    ...query,
    addons: typeof query.addons === 'string' ? query.addons.split(',') : [],
  });
  return (
    <>
      <AppBar
        className={styles.bar}
        brand={
          <Link href="/" aria-label="맨즈픽 홈" className={styles.brand}>
            {/* eslint-disable-next-line @next/next/no-img-element -- 디자인 시스템의 SVG 워드마크라 이미지 최적화가 필요 없습니다. */}
            <img src={manspickWordmark} alt="MANSPICK" width={118} height={15} />
          </Link>
        }
        actions={
          <Link className={styles.back} href={order ? `/recommend?pkg=${order.pkg}` : '/recommend'}>
            ← 구성 다시 고르기
          </Link>
        }
      />
      {order ? (
        <CheckoutForm key={order.code} order={order} guest={query.guest === '1'} />
      ) : (
        <main className={styles.main} id="main-content">
          <div className={styles.head}>
            <h1>결제하기</h1>
          </div>
          <div className={styles.card}>
            <p className={styles.body}>
              선택된 구성이 없습니다. 먼저 나에게 맞는 패키지를 골라 주세요.
            </p>
            <Link className={styles.primaryLink} href="/recommend">
              맞춤 패키지 찾기
            </Link>
          </div>
        </main>
      )}
      <footer className={styles.footer}>
        <p>맨즈픽(MANSPICK) · 대표 정현욱 · 사업자등록번호 804-18-02180</p>
        <p>
          서울특별시 강서구 양천로 94, G85호(염창동) · <a href="tel:010-4934-0093">010-4934-0093</a>{' '}
          · <a href="mailto:wook971215@gmail.com">wook971215@gmail.com</a>
        </p>
        <Link href="/terms">이용약관</Link> · <Link href="/privacy">개인정보처리방침</Link>
      </footer>
    </>
  );
}
