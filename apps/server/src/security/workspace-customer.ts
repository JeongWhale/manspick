// 직원 체험에서 발급한 고객 링크와 쿠키를 소유 촬영의 체험 저장소에 연결합니다.
import { DomainError } from '@manspick/domain';
import { staffDemoReady } from '../database/staff-demo-storage.ts';
import { success } from '../http/responses.ts';
import { appOrigin, type Env } from '../runtime/env.ts';
import { workspaceLinkPrefix } from './customer-token.ts';
import {
  cookieValue,
  customerWorkspaceTokenPrefix,
  logout,
  requireActor,
  sessionCookie,
} from './sessions.ts';
import { staffDemoEnvironment } from './staff-fixtures.ts';

function onCustomerApp(request: Request, env: Env) {
  const origin = appOrigin(env.CUSTOMER_APP_ORIGIN);
  const provided = request.headers.get('Origin');
  return (
    env.STAFF_FIXTURE_LOGIN === 'true' &&
    origin !== null &&
    new URL(request.url).origin === origin &&
    (provided === origin || (provided === null && request.method === 'GET')) &&
    request.headers.get('X-Manspick-Surface') === 'user'
  );
}

function invalid() {
  return new DomainError('UNAUTHENTICATED', '체험 고객 링크에서 다시 로그인해주세요.', 401);
}

export async function customerLinkEnvironment(request: Request, env: Env, token: string) {
  if (!token.startsWith(workspaceLinkPrefix)) return env;
  const url = new URL(request.url);
  if (
    !/^ws-[a-zA-Z0-9]{10}$/.test(token) ||
    !onCustomerApp(request, env) ||
    request.method !== 'POST' ||
    url.pathname !== '/api/auth/customer' ||
    url.search ||
    !(await staffDemoReady(env))
  )
    throw invalid();
  return staffDemoEnvironment(env);
}

export async function workspaceCustomerRoute(request: Request, env: Env) {
  const token = cookieValue(request, 'manspick_customer');
  if (!token.startsWith(customerWorkspaceTokenPrefix)) return;
  const url = new URL(request.url);
  const route = request.method + ' ' + url.pathname;
  // 고객이 새 개인 링크를 열었으면 입력한 링크와 전화번호로 저장소와 본인을 다시 확인합니다.
  if (route === 'POST /api/auth/customer' && !url.search) return;
  const ready = onCustomerApp(request, env) && (await staffDemoReady(env));
  if (route === 'POST /api/auth/logout') {
    if (ready) await logout(request, staffDemoEnvironment(env));
    return success({ ok: true }, 200, [sessionCookie(request, 'customer', '', true)]);
  }
  if (!ready || !/^ws-customer\.[a-f0-9]{64}$/.test(token)) throw invalid();
  const scope = staffDemoEnvironment(env);
  const actor = await requireActor(request, scope);
  if (actor.kind !== 'customer') throw invalid();
  if (
    /^\/api\/(?:auth|demo)(?:\/|$)/i.test(url.pathname) &&
    route !== 'POST /api/auth/customer/resume' &&
    route !== 'GET /api/auth/customer/social'
  )
    throw new DomainError(
      'FORBIDDEN',
      '이 체험 고객 링크에서 사용할 수 없는 인증 경로입니다.',
      403,
    );
  return { env: scope, actor };
}
