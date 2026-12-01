// 기존 결제 링크에 포함된 상품 구성을 새 경로로 전달합니다.
import { legacyRedirect } from '../../features/seo';

export function GET(request: Request) {
  return legacyRedirect(request, '/checkout');
}
