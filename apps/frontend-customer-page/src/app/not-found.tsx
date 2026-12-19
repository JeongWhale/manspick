// 고객 앱에서 없는 주소나 찾을 수 없는 촬영에 접근했을 때 안내와 홈 이동을 보여줍니다.
import { ButtonLink, EmptyState } from '@manspick/design-system/components';
import { CustomerShell } from '../features/shell';

export default function NotFound() {
  return (
    <CustomerShell>
      <EmptyState
        title="페이지를 찾을 수 없어요"
        description="주소가 바뀌었거나 더 이상 볼 수 없는 화면이에요. 처음 화면에서 다시 확인해주세요."
        action={
          <ButtonLink href="/" variant="primary">
            처음 화면으로
          </ButtonLink>
        }
      />
    </CustomerShell>
  );
}
