// Figma ⑨·⑨-g 결제 결과: 제목·인사, 회원은 [촬영 준비 시작하기], 공통 [메인으로], 주문번호와 복사를 보여줍니다.
// 실제 승인과 예약 접수는 결제사 서버 통보에서 확인하며, 실패·확인 중이면 추가 결제를 막고 문의로 연결합니다.
'use client';

import { useState } from 'react';
import { kakaoUrl } from '../site';
import { useLandingViewer } from '../site/use-landing-viewer';
import { ResultAction, type PaymentResult } from './result-action';
import styles from './checkout.module.css';

const resultCopy = {
  fail: [
    '결제가 완료되지 않았습니다',
    '결제가 취소되었거나 실패했습니다. 다시 시도하거나 카카오톡으로 문의해 주세요.',
  ],
  pending: [
    '결제 확인 중입니다',
    '승인 결과를 확인하고 있습니다. 다시 결제하지 마시고, 확인이 필요하면 주문번호와 함께 카카오톡으로 문의해 주세요.',
  ],
};

function OrderNumber({ orderNo, guest }: { orderNo: string; guest: boolean }) {
  const [copied, setCopied] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(orderNo);
      setCopied('주문번호를 복사했어요');
    } catch {
      setCopied('직접 선택해 복사해 주세요');
    }
  }

  return (
    <div className={styles.orderNo}>
      <p>
        주문번호 {orderNo}
        <button type="button" onClick={() => void copy()}>
          복사
        </button>
      </p>
      {guest && (
        <p>
          주문번호와 연락처로 언제든 확인할 수 있어요
          {/* 비회원 예약 조회 화면(2차)이 생기기 전까지는 카카오톡 문의로 안내합니다. */}
          <a href={kakaoUrl} target="_blank" rel="noopener noreferrer">
            예약 조회
          </a>
        </p>
      )}
      <p role="status" aria-live="polite">
        {copied}
      </p>
    </div>
  );
}

export function PaymentResultCard({
  result,
  orderNo,
  embedded = false,
}: {
  result: PaymentResult;
  orderNo: string;
  embedded?: boolean;
}) {
  const { viewer, ready } = useLandingViewer();
  const member = Boolean(viewer.member);
  const Heading = embedded ? 'h2' : 'h1';
  if (result !== 'success') {
    const [title, note] = resultCopy[result];
    return (
      <section className={styles.resultCard} role={embedded ? 'status' : undefined}>
        <Heading>{title}</Heading>
        <p>{note}</p>
        {orderNo && <OrderNumber orderNo={orderNo} guest={false} />}
        {!embedded && <ResultAction result={result} orderNo={orderNo} member={false} />}
        <a className={styles.contact} href={kakaoUrl} target="_blank" rel="noopener noreferrer">
          카카오톡 문의
        </a>
      </section>
    );
  }
  return (
    <section className={styles.resultCard} role={embedded ? 'status' : undefined}>
      <Heading>결제가 완료되었습니다</Heading>
      <p>
        {'맨즈픽을 선택해 주셔서 감사합니다.\n'}
        {member || !ready
          ? '이제 평생 간직할 새 모습을 담으러 가볼까요?'
          : '입력하신 번호로 알림톡 링크를 보내 드려요.'}
      </p>
      <ResultAction result={result} orderNo={orderNo} member={member} />
      {orderNo && <OrderNumber orderNo={orderNo} guest={ready && !member} />}
    </section>
  );
}
