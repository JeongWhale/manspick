// 회원가입 화면입니다. 소셜 인증 뒤에는 휴대전화 확인(⑥)을, method=email이면 이메일 회원가입(⑥-b)을 보여줍니다.
import { CustomerSignup } from '../../../features/customer/customer-signup';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { method } = await searchParams;
  return <CustomerSignup method={method === 'email' ? 'email' : 'social'} />;
}
