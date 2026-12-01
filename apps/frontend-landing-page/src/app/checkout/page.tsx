// 링크에서 선택한 상품과 옵션을 읽어 서버에서 주문 요약을 만듭니다.
import Link from 'next/link';
import { AppBar, AppBarBrand } from '@manspick/design-system/components/app-bar';
import { InfoRow } from '@manspick/design-system/patterns/info-row';
import { buildLandingOrder } from '@manspick/domain';
import { money } from '@manspick/web/format';
import { CheckoutForm } from '../../features/checkout/checkout-form';
import styles from '../../features/checkout/checkout.module.css';
import { marketingIncludes } from '../../features/package-quiz/marketing-offers';
import { pageMetadata } from '../../features/seo';
import { kakaoUrl } from '../../features/site';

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
          <Link href="/" aria-label="맨즈픽 홈">
            <AppBarBrand />
          </Link>
        }
        actions={
          <Link href={order ? `/recommend?pkg=${order.pkg}` : '/recommend'}>
            ← 구성 다시 고르기
          </Link>
        }
      />
      <main className={styles.main} id="main-content">
        <h1>결제하기</h1>
        <noscript>
          <a href={kakaoUrl} className={styles.kakao}>
            카카오톡으로 예약하기
          </a>
        </noscript>
        {order ? (
          <div className={styles.grid}>
            <aside className={styles.card} aria-label="주문 내용">
              <h2>주문 내용</h2>
              <InfoRow label={`${order.pack.name} 패키지`} value={money(order.pack.price)} />
              <ul className={styles.includes}>
                {marketingIncludes[order.pkg].map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              {order.lines.length > 0 && <h3>추가 옵션</h3>}
              {order.lines.map((line) => (
                <InfoRow key={line.id} label={line.label} value={`+${money(line.price)}`} />
              ))}
              <InfoRow label="총 결제 금액" value={<strong>{money(order.amount)}</strong>} />
            </aside>
            <CheckoutForm key={order.code} order={order} />
          </div>
        ) : (
          <div className={styles.card}>
            <p>선택된 구성이 없습니다. 먼저 나에게 맞는 패키지를 골라 주세요.</p>
            <Link className={styles.primaryLink} href="/recommend">
              맞춤 패키지 찾기
            </Link>
          </div>
        )}
      </main>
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
