// 첫 화면의 주문 링크에서 예약 절차를 시작하거나 해당 단계로 돌아옵니다.
import { notFound } from 'next/navigation';
import { Booking } from '../../../features/booking';
import { bookingStep } from '../../../features/booking/routes';

export default async function Page({ params }: { params: Promise<{ step?: string[] }> }) {
  const { step = [] } = await params;
  if (!bookingStep(['/order', ...step].join('/'))) notFound();
  return <Booking root="/order" />;
}
