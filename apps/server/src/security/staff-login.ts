// 사전에 등록된 활성 직원에게 이메일 로그인 링크를 보내고 한 번만 사용하게 합니다.
import { DomainError, isStaffRole } from '@manspick/domain';
import type { StaffRole } from '@manspick/domain';
import type { Actor, StaffLoginOptionsDTO } from '@manspick/contracts';
import { batch, first, rows, statement } from '../database/statements.ts';
import { staffDemoReady } from '../database/staff-demo-storage.ts';
import { appOrigin, isAdminTestRequest, localDemo } from '../runtime/env.ts';
import type { Env } from '../runtime/env.ts';
import { logError } from '../runtime/log.ts';
import { hash, hashStaffPassword, id, randomToken, verifyStaffPassword } from './crypto.ts';
import {
  chargeStaffLoginAttempt,
  clearStaffLoginAttempts,
  staffLoginIdentity,
} from './login-attempts.ts';
import { createSession, staffSessionGuard } from './sessions.ts';
import {
  isPublicStaffCredential,
  fixedDemoLogin,
  loginStaffFixture,
  staffFixturesReady,
} from './staff-fixtures.ts';

const TTL = 15 * 60_000;
type Staff = { id: string; name: string; role: StaffRole; version: number; is_ceo: number };
const staffColumns = 'id,name,role,auth_version AS version,is_ceo';
const demoAccount = 'active=1 AND is_ceo=0 AND username IS NULL AND password_hash IS NULL';

export function staffEmailDomain(env: Env) {
  return env.STAFF_EMAIL_DOMAIN?.trim().toLowerCase() || undefined;
}

export function staffEmail(address: string, domain?: string) {
  const email = address.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+$/.test(email) || (domain && email.split('@')[1] !== domain)) return null;
  return email;
}

function emailConfig(env: Env) {
  const origin = appOrigin(env.STAFF_APP_ORIGIN);
  const from = env.STAFF_EMAIL_FROM?.trim();
  const domain = staffEmailDomain(env);
  if (!origin || !env.EMAIL || !from || !domain) return null;
  return { origin, email: env.EMAIL, from, domain };
}

export async function staffLoginOptions(request: Request, env: Env): Promise<StaffLoginOptionsDTO> {
  const config = emailConfig(env);
  const fixtures = await staffFixturesReady(request, env);
  const local = localDemo(request, env);
  return {
    ...(local &&
      request.headers.get('X-Manspick-Surface') === 'admin' && {
        localTestAccounts: await rows<{ name: string; username: string }>(
          env,
          `SELECT name,username FROM staff WHERE active=1 AND password_hash IS NOT NULL
           AND (id,username) IN (('demo-admin','ceo'),('demo-staff','staff'),
             ('demo-director','director1'),('demo-board-director-2','director2'))
           ORDER BY CASE role WHEN 'admin' THEN 1 WHEN 'staff' THEN 2 ELSE 3 END, username`,
        ),
      }),
    ...(fixtures && { fixtureAccounts: true }),
    ...(fixtures && (await staffDemoReady(env)) && { staffWorkspace: 'demo' as const }),
    demo: Boolean(
      (local || isAdminTestRequest(request, env)) &&
      (await first(env, `SELECT 1 FROM staff WHERE id='demo-'||role AND ${demoAccount} LIMIT 1`)),
    ),
    email: Boolean(config && config.origin === new URL(request.url).origin),
  };
}

async function attempt(env: Env, key: string, limit: number, now: Date) {
  const result = await first<{ count: number }>(
    env,
    `INSERT INTO rate_limits(key,count,resets_at) VALUES(?,1,?)
     ON CONFLICT(key) DO UPDATE SET
       count=CASE WHEN resets_at<=? THEN 1 ELSE count+1 END,
       resets_at=CASE WHEN resets_at<=? THEN excluded.resets_at ELSE resets_at END
     RETURNING count`,
    `staff:${key}`,
    new Date(now.getTime() + TTL).toISOString(),
    now.toISOString(),
    now.toISOString(),
  );
  return Boolean(result && result.count <= limit);
}

export function staffUsername(value: unknown) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._-]{2,39}$/i.test(value.trim()))
    throw new DomainError(
      'INVALID_INPUT',
      '아이디를 영문, 숫자, 점, 밑줄, 하이픈 3~40자로 입력해주세요.',
    );
  return value.trim().toLowerCase();
}

export function newStaffPassword(value: unknown) {
  if (typeof value !== 'string' || value.length < 8 || value.length > 128)
    throw new DomainError('INVALID_INPUT', '새 비밀번호는 8~128자로 입력해주세요.');
  return value;
}

async function limitPasswordAttempts(request: Request, env: Env, identity: string) {
  const now = new Date();
  const ip = await hash(request.headers.get('CF-Connecting-IP') ?? 'unknown');
  if (
    !(await attempt(env, `password-ip:${ip}`, 100, now)) ||
    !(await attempt(env, `password-user:${await hash(identity)}`, 15, now))
  )
    throw new DomainError('RATE_LIMITED', '잠시 후 다시 시도해주세요.', 429);
}

function invalidCredentials() {
  return new DomainError('INVALID_CREDENTIALS', '아이디 또는 비밀번호를 확인해주세요.', 401);
}

export async function passwordLogin(
  request: Request,
  env: Env,
  username: unknown,
  password: unknown,
) {
  const surface = request.headers.get('X-Manspick-Surface');
  if (surface !== null && surface !== 'admin')
    throw new DomainError('FORBIDDEN', '어드민 페이지에서 로그인해주세요.', 403);
  if (
    typeof username !== 'string' ||
    username.length > 40 ||
    typeof password !== 'string' ||
    !password ||
    password.length > 128
  )
    throw invalidCredentials();
  const login = username.trim().toLowerCase();
  await limitPasswordAttempts(request, env, login);
  if (!localDemo(request, env) && isPublicStaffCredential(login, password)) {
    const fixture = await loginStaffFixture(request, env, login, password);
    if (!fixture) throw invalidCredentials();
    return fixture;
  }
  // 계정 존재와 관계없이 아이디별로 먼저 기록해 잠금 판정과 실패 기록이 병렬 요청에서도 함께 지켜집니다.
  const identity = await staffLoginIdentity(login);
  await chargeStaffLoginAttempt(env, identity, new Date());
  const staff = await first<Staff & { password_hash: string | null }>(
    env,
    `SELECT ${staffColumns},password_hash FROM staff WHERE active=1 AND username=?`,
    login,
  );
  const matches = await verifyStaffPassword(password, staff?.password_hash ?? null);
  if (!staff || !matches) throw invalidCredentials();
  const session = await staffSession(request, env, staff);
  if (!session) throw invalidCredentials();
  await clearStaffLoginAttempts(env, identity);
  return session;
}

export async function changeOwnPassword(
  request: Request,
  env: Env,
  actor: Actor,
  current: unknown,
  next: unknown,
) {
  if (actor.kind !== 'staff') throw new DomainError('FORBIDDEN', '직원 로그인이 필요합니다.', 403);
  if (fixedDemoLogin(env, actor.id))
    throw new DomainError(
      'FIXED_DEMO_LOGIN',
      '공개 체험 계정의 비밀번호는 고정되어 있습니다.',
      403,
    );
  const password = newStaffPassword(next);
  if (typeof current !== 'string' || !current || current.length > 128)
    throw new DomainError('INVALID_INPUT', '현재 비밀번호를 입력해주세요.');
  if (current === password)
    throw new DomainError('INVALID_INPUT', '현재 비밀번호와 다른 비밀번호를 입력해주세요.');
  await limitPasswordAttempts(request, env, `change:${actor.id}`);
  const staff = await first<{ password_hash: string | null; auth_version: number }>(
    env,
    'SELECT password_hash,auth_version FROM staff WHERE id=? AND active=1',
    actor.id,
  );
  if (!(await verifyStaffPassword(current, staff?.password_hash ?? null)) || !staff)
    throw new DomainError('CURRENT_PASSWORD_INCORRECT', '현재 비밀번호를 확인해주세요.', 400);
  const encoded = await hashStaffPassword(password);
  const guard = id();
  const session = await staffSessionGuard(request, actor.id);
  await batch(env, [
    statement(
      env,
      `INSERT INTO mutation_guards(id,ok) SELECT ?,CASE WHEN ${session.condition} AND
      EXISTS(SELECT 1 FROM staff WHERE id=? AND auth_version=? AND password_hash=?) THEN 1 ELSE 0 END`,
      guard,
      ...session.values,
      actor.id,
      staff.auth_version,
      staff.password_hash,
    ),
    statement(
      env,
      'UPDATE staff SET password_hash=?,auth_version=auth_version+1 WHERE id=?',
      encoded,
      actor.id,
    ),
    statement(env, "DELETE FROM sessions WHERE kind='staff' AND staff_id=?", actor.id),
    statement(env, 'DELETE FROM staff_login_tokens WHERE staff_id=?', actor.id),
    statement(env, 'DELETE FROM mutation_guards WHERE id=?', guard),
  ]);
}

export async function requestStaffLogin(request: Request, env: Env, address: string) {
  const config = emailConfig(env);
  if (!config || config.origin !== new URL(request.url).origin)
    throw new DomainError(
      'STAFF_LOGIN_UNAVAILABLE',
      '이 주소에서 직원 이메일 로그인을 사용할 수 없습니다.',
      503,
    );
  const now = new Date();
  const email = staffEmail(address, config.domain);
  const ipKey = await hash(request.headers.get('CF-Connecting-IP') ?? 'unknown');
  if (!(await attempt(env, `ip:${ipKey}`, 20, now)))
    throw new DomainError('RATE_LIMITED', '잠시 후 다시 시도해주세요.', 429);
  const accepted = { accepted: true };
  if (!email) return accepted;
  if (!(await attempt(env, `email:${await hash(email)}`, 3, now))) return accepted;
  // Fetch two to fail closed if old data has two differently cased copies of the address.
  const matches = await statement(
    env,
    'SELECT id,auth_version AS version FROM staff WHERE email=? COLLATE NOCASE AND active=1 LIMIT 2',
    email,
  ).all<Pick<Staff, 'id' | 'version'>>();
  const staff = matches.results.length === 1 ? matches.results[0] : undefined;
  if (!staff) return accepted;
  const token = randomToken();
  const tokenHash = await hash(token);
  const [, issued] = await env.DB.batch([
    statement(env, 'DELETE FROM staff_login_tokens WHERE expires_at<=?', now.toISOString()),
    statement(
      env,
      `INSERT INTO staff_login_tokens(token_hash,staff_id,expires_at,auth_version)
        SELECT ?,id,?,auth_version FROM staff WHERE id=? AND active=1 AND auth_version=?`,
      tokenHash,
      new Date(now.getTime() + TTL).toISOString(),
      staff.id,
      staff.version,
    ),
  ]);
  if (!issued?.meta.changes) return accepted;
  const link = new URL('/', config.origin);
  link.hash = `staffToken=${token}`;
  try {
    await config.email.send({
      to: email,
      from: config.from,
      subject: '직원 로그인 링크',
      text: `아래 링크를 열고 로그인을 계속하세요. 15분 동안 한 번 사용할 수 있습니다.\n\n${link.href}\n\n요청하지 않았다면 이 메일을 무시해주세요.`,
    });
  } catch {
    logError(request, 'staff_login_email_send_failed');
    await statement(env, 'DELETE FROM staff_login_tokens WHERE token_hash=?', tokenHash).run();
  }
  return accepted;
}

function invalid() {
  return new DomainError(
    'STAFF_LINK_INVALID',
    '사용할 수 없는 링크입니다. 새 링크를 요청해주세요.',
    401,
  );
}

export async function confirmStaffLogin(request: Request, env: Env, token: string) {
  if (
    appOrigin(env.STAFF_APP_ORIGIN) !== new URL(request.url).origin ||
    !/^[a-f0-9]{64}$/.test(token)
  )
    throw invalid();
  const record = await first<{ staff_id: string; auth_version: number }>(
    env,
    'DELETE FROM staff_login_tokens WHERE token_hash=? AND expires_at>? RETURNING staff_id,auth_version',
    await hash(token),
    new Date().toISOString(),
  );
  if (!record) throw invalid();
  const staff = await first<Staff>(
    env,
    `SELECT ${staffColumns} FROM staff WHERE id=? AND active=1 AND auth_version=?`,
    record.staff_id,
    record.auth_version,
  );
  if (!staff) throw invalid();
  const session = await staffSession(request, env, staff);
  if (!session) throw invalid();
  return session;
}

function staffSession(request: Request, env: Env, { id, name, role, version, is_ceo }: Staff) {
  return createSession(
    request,
    env,
    { kind: 'staff', id, name, role, ...(is_ceo && { isCeo: true }) },
    version,
  );
}

export async function demoLogin(request: Request, env: Env, role: string, directorId?: string) {
  const adminTest = isAdminTestRequest(request, env);
  if (!adminTest && !localDemo(request, env))
    throw new DomainError('NOT_FOUND', '찾을 수 없습니다.', 404);
  if (!isStaffRole(role)) throw new DomainError('INVALID_ROLE', '허용되지 않은 역할입니다.');
  if (directorId !== undefined)
    throw new DomainError('FORBIDDEN', '이 환경에서 선택할 수 없는 시연 계정입니다.', 403);
  const requestedId = `demo-${role}`;
  const staff = await first<Staff>(
    env,
    `SELECT ${staffColumns} FROM staff WHERE ${demoAccount} AND role=? AND id=?`,
    role,
    requestedId,
  );
  const session = staff && (await staffSession(request, env, staff));
  if (!session) throw new DomainError('FORBIDDEN', '등록된 활성 직원이 없습니다.', 403);
  return session;
}
