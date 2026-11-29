// 모든 고객에게 같은 로그인 화면을 제공하고 데모가 켜진 환경에서 테스트 계정을 선택할 수 있게 합니다.
import { CustomerLogin } from '../../../features/customer/customer-login';

export default function Page() {
  const demoEnabled =
    process.env.NODE_ENV === 'development' ||
    process.env.MANSPICK_PUBLIC_TEST === 'true' ||
    process.env.MANSPICK_PRODUCTION_DEMO_LOGIN === 'true';
  return <CustomerLogin demoEnabled={demoEnabled} />;
}
