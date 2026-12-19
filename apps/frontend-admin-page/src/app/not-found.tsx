// 운영 앱에서 없는 주소나 찾을 수 없는 항목에 접근했을 때 안내와 홈 이동을 보여줍니다.
import { ButtonLink, EmptyState } from '@manspick/design-system/components';

export default function NotFound() {
  return (
    <main id="main">
      <EmptyState
        title="페이지를 찾을 수 없습니다"
        description="주소가 바뀌었거나 삭제된 화면입니다. 운영 홈에서 다시 찾아주세요."
        action={
          <ButtonLink href="/" variant="primary">
            운영 홈으로
          </ButtonLink>
        }
      />
    </main>
  );
}
