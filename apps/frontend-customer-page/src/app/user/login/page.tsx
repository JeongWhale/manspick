// 고객 로그인 화면입니다. 결제 흐름에서 온 경우 next(돌아갈 경로)를 검사해 넘기고, 데모가 켜진 환경에서는 테스트 계정을 고를 수 있게 합니다.
import { CustomerLogin } from '../../../features/customer/customer-login';
import { safeNext } from '../../../features/customer/login-next';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { next } = await searchParams;
  const demoEnabled =
    process.env.NODE_ENV === 'development' || process.env.MANSPICK_PRODUCTION_DEMO_LOGIN === 'true';
  return (
    <CustomerLogin
      demoEnabled={demoEnabled}
      next={safeNext(typeof next === 'string' ? next : null)}
    />
  );
}
