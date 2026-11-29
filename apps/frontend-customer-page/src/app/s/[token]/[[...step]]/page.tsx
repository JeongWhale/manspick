// 기존 안내 링크로 들어온 고객을 동일 예약의 새 주소로 연결합니다.
import { notFound, redirect } from 'next/navigation';
import { customerPath, customerRoute } from '../../../../features/customer/routes';

export default async function Page({
  params,
}: {
  params: Promise<{ token: string; step?: string[] }>;
}) {
  const { token, step = [] } = await params;
  if (!customerRoute(step)) notFound();
  redirect([customerPath(token, 'home'), ...step].join('/'));
}
