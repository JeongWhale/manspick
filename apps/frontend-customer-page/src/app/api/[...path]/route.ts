// 고객 앱의 API 요청을 운영 서비스 또는 격리된 테스트 세션으로 연결합니다.
import { customerApiRequest } from '../../../server/customer-demo-proxy';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const handler = (request: Request) =>
  customerApiRequest(request, process.env.MANSPICK_PRODUCTION_DEMO_LOGIN === 'true');
export { handler as GET, handler as POST, handler as PUT, handler as DELETE };
