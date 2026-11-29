// 로그인 세션에 연결된 고객의 홈·설문·촬영 준비 화면을 엽니다.
import { notFound } from 'next/navigation';
import { CustomerApp } from '../../../../features/customer';
import { customerRoute } from '../../../../features/customer/routes';

export default async function Page({ params }: { params: Promise<{ step?: string[] }> }) {
  const { step = [] } = await params;
  if (!customerRoute(step)) notFound();
  return <CustomerApp />;
}
