// 운영 앱의 화면을 불러오는 동안 공통 로딩 표시를 보여줍니다.
import { Loading } from '@manspick/design-system/components';

export default function RouteLoading() {
  return (
    <main id="main">
      <Loading />
    </main>
  );
}
