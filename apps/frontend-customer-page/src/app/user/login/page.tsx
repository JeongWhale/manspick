// 모든 고객에게 같은 로그인 화면을 제공하고 테스트 환경에서 계정 선택을 허용합니다.
import { CustomerLogin } from '../../../features/customer/customer-login';

export default function Page() {
  const demoEnabled =
    process.env.NODE_ENV === 'development' || process.env.MANSPICK_PUBLIC_TEST === 'true';
  return <CustomerLogin demoEnabled={demoEnabled} />;
}
