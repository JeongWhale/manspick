// 운영 고객은 주문으로 보내고 로컬에서는 개발용 바로가기를 표시합니다.
import { redirect } from 'next/navigation';
import { DemoHome } from '../features/customer';

export default function Page() {
  if (process.env.NODE_ENV === 'production') redirect('/order');
  return <DemoHome />;
}
