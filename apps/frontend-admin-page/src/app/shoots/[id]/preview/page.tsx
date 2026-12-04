// 운영 앱의 직원 세션으로 선택한 예약의 고객 화면을 엽니다.
import { CustomerPreview } from '../../../../features/customer-preview/customer-preview';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CustomerPreview key={id} shootId={id} />;
}
