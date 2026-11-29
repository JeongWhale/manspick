// 운영 고객은 주문으로 보내고 테스트 환경에는 주문과 로그인 바로가기를 표시합니다.
import { redirect } from 'next/navigation';
import { DemoHome } from '../features/customer';

export default function Page() {
  if (process.env.NODE_ENV === 'production' && process.env.MANSPICK_PUBLIC_TEST !== 'true')
    redirect('/order');
  return <DemoHome />;
}
