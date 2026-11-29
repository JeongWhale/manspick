// 개인 예약 주소를 휴대전화 인증과 촬영 진행 화면에 연결합니다.
import { notFound } from 'next/navigation';
import { CustomerApp } from '../../../../features/customer';
import { customerRoute } from '../../../../features/customer/routes';

export default async function Page({
  params,
}: {
  params: Promise<{ token: string; step?: string[] }>;
}) {
  const { token, step = [] } = await params;
  if (!customerRoute(step)) notFound();
  return <CustomerApp key={token} token={token} />;
}
