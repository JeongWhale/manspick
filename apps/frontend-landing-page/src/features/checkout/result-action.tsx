// 팝업은 닫기, 직접 방문은 홈 이동을 제공하고 결제 결과가 있으면 주문 화면에 전달합니다.
'use client';

import Link from 'next/link';
import { useEffect, useSyncExternalStore } from 'react';
import { Button } from '@manspick/design-system/components/button';
import styles from './checkout.module.css';

const subscribe = () => () => {};
const hasOpener = () => Boolean(window.opener && !window.opener.closed);
const serverSnapshot = () => false;

export type PaymentResult = 'success' | 'fail' | 'pending';

export function ResultAction({ result, orderNo }: { result?: PaymentResult; orderNo?: string }) {
  const popup = useSyncExternalStore(subscribe, hasOpener, serverSnapshot);
  useEffect(() => {
    if (popup && orderNo && result)
      window.opener.postMessage({ type: 'mp-pay-result', result, orderNo }, window.location.origin);
  }, [popup, orderNo, result]);
  return popup ? (
    <Button onClick={() => window.close()}>창 닫기</Button>
  ) : (
    <Link className={styles.primaryLink} href="/">
      메인으로
    </Link>
  );
}
