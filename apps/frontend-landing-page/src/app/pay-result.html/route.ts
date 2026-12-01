// 이전 결제창의 반환 주소와 주문번호를 새 결과 화면에 연결합니다.
import { legacyRedirect } from '../../features/seo';

export function GET(request: Request) {
  return legacyRedirect(request, '/pay-result');
}
