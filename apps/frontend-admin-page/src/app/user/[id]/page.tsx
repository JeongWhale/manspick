// 주소에 지정한 고객의 상세 화면을 엽니다.
import { AdminApp } from '../../../features/workspace';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AdminApp customerId={id} />;
}
