// 공개 직원 세션의 업무 요청은 체험 데이터에 연결하고 이전 배정 전용 세션을 전환합니다.
import { DomainError } from '@manspick/domain';
import { staffDemoReady } from '../database/staff-demo-storage.ts';
import {
  clearStaffCookie,
  cookieValue,
  logout,
  requireActor,
  staffWorkspaceTokenPrefix,
} from '../security/sessions.ts';
import { changeFixtureAssignment } from '../security/staff-fixture-assignments.ts';
import {
  currentStaffFixture,
  fixtureAdminSurface,
  listFixtureAccounts,
  openStaffWorkspace,
  revokeStaffFixture,
  staffDemoEnvironment,
  staffFixtureToken,
} from '../security/staff-fixtures.ts';
import { listBoardShoots, listShoots } from '../shoots/queries.ts';
import { listCustomers } from '../shoots/customers.ts';
import type { Env } from '../runtime/env.ts';
import { success } from './responses.ts';
import { jsonBody } from './input.ts';

export async function staffFixtureRoute(request: Request, env: Env) {
  const cookie = cookieValue(request, 'manspick_staff');
  const workspace = cookie.startsWith(staffWorkspaceTokenPrefix);
  const token = staffFixtureToken(request);
  if (!token && !workspace) return;
  const url = new URL(request.url);
  const route = request.method + ' ' + url.pathname;
  // 다른 계정의 비밀번호·메일 링크는 일반 로그인 경로에서 본인 인증을 다시 거칩니다.
  if (
    route === 'POST /api/auth/staff/login' ||
    route === 'POST /api/auth/staff/confirm' ||
    route === 'GET /api/auth/staff/options'
  )
    return;
  if (workspace) {
    const ready = fixtureAdminSurface(request, env) && (await staffDemoReady(env));
    if (route === 'POST /api/auth/logout') {
      if (ready) await logout(request, staffDemoEnvironment(env));
      return success({ ok: true }, 200, [clearStaffCookie(request)]);
    }
    if (!ready || !/^workspace\.[a-f0-9]{64}$/.test(cookie))
      throw new DomainError('UNAUTHENTICATED', '체험 계정으로 다시 로그인해주세요.', 401);
    const scope = staffDemoEnvironment(env);
    // 공개 API도 만료·회수된 쿠키로 호출할 수 없도록 라우팅 시점에 세션을 검증합니다.
    const actor = await requireActor(request, scope);
    if (actor.kind !== 'staff')
      throw new DomainError('UNAUTHENTICATED', '직원 로그인이 필요합니다.', 401);
    if (
      /^\/api\/(?:auth|demo)(?:\/|$)/i.test(url.pathname) &&
      route !== 'POST /api/auth/staff/password' &&
      !/^POST \/api\/auth\/customer-link\/[^/]+$/.test(route)
    )
      throw new DomainError(
        'FORBIDDEN',
        '체험 업무 화면에서 사용할 수 없는 로그인 경로입니다.',
        403,
      );
    return { env: scope, actor };
  }
  if (!token) return;
  if (route === 'POST /api/auth/logout') {
    await revokeStaffFixture(request, env, token);
    return success({ ok: true }, 200, [clearStaffCookie(request)]);
  }
  const session = await currentStaffFixture(request, env, token);
  const query = url.searchParams;
  const assignment = /^\/api\/fixture\/assignments\/([^/]+)(\/confirm)?$/.exec(url.pathname);
  if (assignment && !url.search && request.method === (assignment[2] ? 'POST' : 'PUT')) {
    return success(
      await changeFixtureAssignment(
        env,
        session.actor,
        token,
        assignment[1]!,
        !!assignment[2],
        await jsonBody(request),
      ),
    );
  }
  switch (route) {
    case 'GET /api/session':
      if (!url.search && session.actor.role !== 'customer' && (await staffDemoReady(env))) {
        const result = await openStaffWorkspace(request, env, session.actor.role);
        await revokeStaffFixture(request, env, token);
        return success(result.data, 200, [result.cookie]);
      }
      return success(session);
    case 'GET /api/customers':
      return success(await listCustomers(env, session.actor, query));
    case 'GET /api/shoots/board':
      return success(await listBoardShoots(env, session.actor, query));
    case 'GET /api/shoots':
      return success(
        await listShoots(env, session.actor, query.get('includeCancelled') === 'true', {
          cursor: query.get('cursor') ?? undefined,
          search: query.get('q') ?? '',
          packageId: query.get('packageId') ?? undefined,
          shootDate: query.get('shootDate') ?? undefined,
          includePackages: query.get('includePackages') === 'true',
          distinctCustomers: query.get('distinctCustomers') === 'true',
          pageSize: query.has('limit') ? Number(query.get('limit')) : undefined,
          group: query.get('group') ?? undefined,
          mine: query.get('mine') === 'true',
        }),
      );
    case 'GET /api/staff':
      return success(await listFixtureAccounts(env, session.actor));
    default:
      throw new DomainError('FORBIDDEN', '체험 계정에서 사용할 수 없는 기능입니다.', 403);
  }
}
