// 상태를 바꾸는 요청이 허용된 웹 주소에서 왔는지 확인합니다.
import { DomainError } from '@manspick/domain';
import { localDemo } from '../runtime/env.ts';
import type { Env } from '../runtime/env.ts';

export function enforceOrigin(request: Request, env: Env) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
  const origin = request.headers.get('Origin');
  // 결제사의 통보와 결제창 복귀만 허용하고 전용 컨트롤러에서 HMAC을 검증합니다.
  if (request.method === 'POST' && request.headers.get('X-Manspick-Surface') === 'landing') {
    const path = new URL(request.url).pathname;
    if (
      !origin &&
      ['/api/pay/notify', '/api/pay/kovan-notify', '/api/pay/kovan-return'].includes(path)
    )
      return;
    if (
      path === '/api/pay/kovan-return' &&
      origin &&
      origin === URL.parse(env.KOVAN_PAY_URL ?? '')?.origin
    )
      return;
  }
  if (!origin && localDemo(request, env)) return;
  const own = new URL(request.url).origin;
  if (origin === own) return;
  if (
    localDemo(request, env) &&
    origin &&
    /^http:\/\/(localhost|127\.0\.0\.1):(3000|3001|3002)$/.test(origin)
  )
    return;
  throw new DomainError('ORIGIN_DENIED', '허용되지 않은 요청 출처입니다.', 403);
}
