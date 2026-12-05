// 이전 결제 준비 안내 주소가 가리키는 결제사를 새 화면으로 전달합니다.
import { legacyRedirect } from '../../features/seo';

export function GET(request: Request) {
  return legacyRedirect(request, '/pay-preparing');
}
