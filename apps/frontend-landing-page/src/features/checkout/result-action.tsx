// 팝업의 결제 결과를 같은 출처의 주문 화면에 전달합니다.
'use client';

import Link from 'next/link';
import { useEffect, useSyncExternalStore } from 'react';
import { Button } from '@manspick/design-system/components/button';
import styles from './checkout.module.css';

const subscribe = () => () => {};
const hasOpener = () => Boolean(window.opener && !window.opener.closed);
const serverSnapshot = () => false;

export function ResultAction({ success, orderNo }: { success: boolean; orderNo: string }) {
  const popup = useSyncExternalStore(subscribe, hasOpener, serverSnapshot);
  useEffect(() => {
    if (popup && orderNo)
      window.opener.postMessage(
        { type: 'mp-pay-result', result: success ? 'success' : 'fail', orderNo },
        window.location.origin,
      );
  }, [popup, orderNo, success]);
  return popup ? (
    <Button onClick={() => window.close()}>창 닫기</Button>
  ) : (
    <Link className={styles.primaryLink} href="/">
      메인으로
    </Link>
  );
}
