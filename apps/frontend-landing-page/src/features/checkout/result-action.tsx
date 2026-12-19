// 결제창 팝업이면 결과를 주문 화면에 전달하고 닫기를, 직접 방문이면 다음 할 일 버튼을 보여줍니다.
// 회원은 [촬영 준비 시작하기](내 촬영 → 사전 설문)와 보조 [메인으로], 비회원은 알림톡 링크로 이어 가므로 [메인으로]만 둡니다.
'use client';

import Link from 'next/link';
import { useEffect, useSyncExternalStore } from 'react';
import { Button } from '@manspick/design-system/components/button';
import { customerAppUrl } from '../site/customer-app';
import styles from './checkout.module.css';

const subscribe = () => () => {};
const hasOpener = () => Boolean(window.opener && !window.opener.closed);
const serverSnapshot = () => false;

export type PaymentResult = 'success' | 'fail' | 'pending';

export function ResultAction({
  result,
  orderNo,
  member,
}: {
  result?: PaymentResult;
  orderNo?: string;
  member: boolean;
}) {
  const popup = useSyncExternalStore(subscribe, hasOpener, serverSnapshot);
  useEffect(() => {
    if (popup && orderNo && result)
      window.opener.postMessage({ type: 'mp-pay-result', result, orderNo }, window.location.origin);
  }, [popup, orderNo, result]);
  if (popup) return <Button onClick={() => window.close()}>창 닫기</Button>;
  return (
    <div className={styles.resultActions}>
      {result === 'success' && member && (
        <a className={styles.primaryLink} href={customerAppUrl('/user/home')}>
          촬영 준비 시작하기
        </a>
      )}
      <Link
        className={result === 'success' && member ? styles.secondaryLink : styles.primaryLink}
        href="/"
      >
        메인으로
      </Link>
    </div>
  );
}
