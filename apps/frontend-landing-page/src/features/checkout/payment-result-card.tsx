// 결제 결과와 주문번호를 표시하고 승인 확인이 필요한 경우 추가 결제를 막고 문의로 연결합니다.
import Link from 'next/link';
import { kakaoUrl } from '../site';
import { ResultAction, type PaymentResult } from './result-action';
import styles from './checkout.module.css';

const resultCopy = {
  success: ['결제가 접수되었습니다', '결제 확인 후 입력하신 연락처로 촬영 일정을 안내해 드립니다.'],
  fail: [
    '결제가 완료되지 않았습니다',
    '결제가 취소되었거나 실패했습니다. 다시 시도하거나 카카오톡으로 문의해 주세요.',
  ],
  pending: [
    '결제 확인 중입니다',
    '승인 결과를 확인하고 있습니다. 다시 결제하지 마시고, 확인이 필요하면 주문번호와 함께 카카오톡으로 문의해 주세요.',
  ],
};

export function PaymentResultCard({
  result,
  orderNo,
  embedded = false,
}: {
  result: PaymentResult;
  orderNo: string;
  embedded?: boolean;
}) {
  const [title, note] = resultCopy[result];
  const Heading = embedded ? 'h2' : 'h1';
  return (
    <section className={styles.card} role={embedded ? 'status' : undefined}>
      <Heading>{title}</Heading>
      <p>{note}</p>
      {orderNo && <p>주문번호 {orderNo}</p>}
      {!embedded && <ResultAction result={result} orderNo={orderNo} />}
      <Link className={styles.contact} href={kakaoUrl} target="_blank" rel="noopener noreferrer">
        카카오톡 문의
      </Link>
    </section>
  );
}
