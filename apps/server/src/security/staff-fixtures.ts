// 공개 체험 계정은 운영 직원 테이블과 독립된 자격 정보로 로그인합니다.
import { DomainError } from '@manspick/domain';
import type { Actor, SessionDTO, StaffAccountDTO } from '@manspick/contracts';
import { batch, first, rows, statement } from '../database/statements.ts';
import { staffDemoReady, staffDemoStorage } from '../database/staff-demo-storage.ts';
import { appOrigin, type Env } from '../runtime/env.ts';
import { hash, randomToken, verifyStaffPassword } from './crypto.ts';
import { cookieValue, createSession, sessionCookie } from './sessions.ts';

type Account = Pick<StaffAccountDTO, 'name' | 'role'> & { username: string };
const prefix = 'fixture.';
const publicActorIds = new Set(['demo-admin', 'demo-staff', 'demo-director']);
const publicUsernames = new Set(['ceo', 'staff', 'director']);
export const staffFixtureActor = Symbol('staffFixtureActor');

function isFixtureCredential(username: string, password: string) {
  return publicUsernames.has(username) && password === username;
}

export function isPublicStaffCredential(username: string, password: string) {
  // 이전에 공개했던 오타로도 운영 직원 세션을 발급하지 않습니다.
  return (
    isFixtureCredential(username, password) || (username === 'director' && password === 'dircetor')
  );
}

export function fixtureAdminSurface(request: Request, env: Env) {
  const origin = appOrigin(env.STAFF_APP_ORIGIN);
  const provided = request.headers.get('Origin');
  return (
    env.STAFF_FIXTURE_LOGIN === 'true' &&
    origin !== null &&
    origin === new URL(request.url).origin &&
    (provided === origin || (provided === null && request.method === 'GET')) &&
    request.headers.get('X-Manspick-Surface') === 'admin'
  );
}

export function staffFixtureToken(request: Request) {
  const value = cookieValue(request, 'manspick_staff');
  return value.startsWith(prefix) ? value : null;
}

export function fixedDemoLogin(env: Env, id: string) {
  return env.STAFF_WORKSPACE === 'demo' && publicActorIds.has(id);
}

export function staffDemoEnvironment(env: Env): Env {
  return {
    ...staffDemoStorage(env),
    CUSTOMER_APP_ORIGIN: env.CUSTOMER_APP_ORIGIN,
    STAFF_WORKSPACE: 'demo',
  };
}

export async function openStaffWorkspace(request: Request, env: Env, role: Account['role']) {
  const scope = staffDemoEnvironment(env);
  const ceo = role === 'admin';
  const id = 'demo-' + role;
  const staff = await first<{ name: string; version: number }>(
    scope,
    'SELECT name,auth_version AS version FROM staff WHERE id=? AND role=? AND is_ceo=? AND active=1',
    id,
    role,
    Number(ceo),
  );
  const result =
    staff &&
    (await createSession(
      request,
      scope,
      {
        kind: 'staff',
        id,
        name: staff.name,
        role,
        ...(ceo && { isCeo: true }),
      },
      staff.version,
    ));
  if (!result) throw new DomainError('DEMO_UNAVAILABLE', '체험 직원을 확인할 수 없습니다.', 503);
  return result;
}

async function fixtureSchemaReady(request: Request, env: Env) {
  if (!fixtureAdminSurface(request, env)) return false;
  return !!(await first(
    env,
    `SELECT COUNT(*) FROM sqlite_master WHERE
    (type='table' AND name IN ('staff_fixture_sessions','staff_fixture_accounts','staff_fixture_assignments'))
    OR (type='view' AND name IN ('staff_fixture_shoots','staff_fixture_board')) HAVING COUNT(*)=5`,
  ));
}

export async function staffFixturesReady(request: Request, env: Env) {
  if (!(await fixtureSchemaReady(request, env))) return false;
  return !!(await first(
    env,
    'SELECT COUNT(*) AS accounts FROM staff_fixture_accounts HAVING COUNT(*)=3',
  ));
}

function fixtureSession(account: Account): SessionDTO {
  const actor = {
    kind: 'staff' as const,
    id: 'fixture-' + account.username,
    name: account.name,
    role: account.role,
    isCeo: account.username === 'ceo',
    [staffFixtureActor]: true,
  };
  return { fixture: true, actor };
}

export async function loginStaffFixture(
  request: Request,
  env: Env,
  username: string,
  password: string,
) {
  if (!isFixtureCredential(username, password) || !(await staffFixturesReady(request, env)))
    return null;
  const account = await first<Account & { password_hash: string }>(
    env,
    'SELECT username,name,role,password_hash FROM staff_fixture_accounts WHERE username=?',
    username,
  );
  if (!account || !(await verifyStaffPassword(password, account.password_hash))) return null;
  if (await staffDemoReady(env)) return openStaffWorkspace(request, env, account.role);
  const token = prefix + randomToken();
  const now = new Date();
  const expires = new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString();
  const previous = staffFixtureToken(request);
  await batch(env, [
    statement(
      env,
      'DELETE FROM staff_fixture_sessions WHERE expires_at<=? OR token_hash=?',
      now.toISOString(),
      previous ? await hash(previous) : null,
    ),
    statement(
      env,
      'INSERT INTO staff_fixture_sessions(token_hash,username,expires_at) VALUES(?,?,?)',
      await hash(token),
      username,
      expires,
    ),
  ]);
  return { data: fixtureSession(account), cookie: sessionCookie(request, 'staff', token) };
}

export async function currentStaffFixture(request: Request, env: Env, token: string) {
  const account =
    /^fixture\.[a-f0-9]{64}$/.test(token) &&
    (await staffFixturesReady(request, env)) &&
    (await first<Account>(
      env,
      `SELECT a.username,a.name,a.role FROM staff_fixture_sessions s
      JOIN staff_fixture_accounts a ON a.username=s.username WHERE s.token_hash=? AND s.expires_at>?`,
      await hash(token),
      new Date().toISOString(),
    ));
  if (!account) throw new DomainError('UNAUTHENTICATED', '체험 계정으로 다시 로그인해주세요.', 401);
  return fixtureSession(account);
}

export async function revokeStaffFixture(request: Request, env: Env, token: string) {
  if (!(await fixtureSchemaReady(request, env))) return;
  await statement(
    env,
    'DELETE FROM staff_fixture_sessions WHERE token_hash=?',
    await hash(token),
  ).run();
}

export async function listFixtureAccounts(env: Env, actor: Actor): Promise<StaffAccountDTO[]> {
  if (!(staffFixtureActor in actor))
    throw new DomainError('FORBIDDEN', '체험 직원 계정이 필요합니다.', 403);
  const accounts = await rows<Account>(
    env,
    'SELECT username,name,role FROM staff_fixture_accounts ORDER BY username',
  );
  return accounts.map((account) => ({
    ...account,
    id: 'fixture-' + account.username,
    email: account.username + '@example.invalid',
    isCeo: account.username === 'ceo',
    active: true,
    version: 1,
    phoneMasked: null,
  }));
}
