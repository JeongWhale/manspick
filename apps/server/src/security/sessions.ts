// 직원·예약·회원 계정 세션 쿠키를 발급하고 현재 로그인과 폐기를 서버에서 확인합니다.
import { DomainError } from '@manspick/domain';
import type { StaffRole } from '@manspick/domain';
import type { Actor, SessionDTO } from '@manspick/contracts';
import { first, statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { isProductionCustomerFixtureRequest } from '../runtime/env.ts';
import { bookingCustomerName } from '../shoots/access.ts';
import { hash, randomToken } from './crypto.ts';
import {
  customerFixtureSession,
  customerFixtureShootId,
  customerFixtureSnapshot,
} from './customer-fixture.ts';

const COOKIE = { staff: 'manspick_staff', customer: 'manspick_customer' } as const;
export const staffWorkspaceTokenPrefix = 'workspace.';
export const customerWorkspaceTokenPrefix = 'ws-customer.';
const SESSION_HOURS = { staff: 8, customer: 12 } as const;
const activeStaffSession = `FROM sessions a JOIN staff s ON s.id=a.staff_id
  WHERE a.token_hash=? AND a.kind='staff' AND a.expires_at>? AND s.active=1
  AND s.auth_version=COALESCE(a.token_version,0)`;
type SessionKind = Actor['kind'];

export function cookieValue(request: Request, name: string) {
  const entry = (request.headers.get('Cookie') ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return entry?.slice(name.length + 1) ?? '';
}

export function sessionCookie(request: Request, kind: SessionKind, value: string, clear = false) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE[kind]}=${value}; Path=/; HttpOnly; SameSite=Lax${secure}${clear ? '; Max-Age=0' : ''}`;
}

// 고객 화면(고객 앱·랜딩)에서는 같은 브라우저의 직원 로그인을 고객으로 보지 않습니다.
function staffSessionHash(request: Request) {
  const surface = request.headers.get('X-Manspick-Surface');
  const token =
    surface === 'user' || surface === 'landing' ? '' : cookieValue(request, COOKIE.staff);
  return token ? hash(token) : null;
}

// 체험 쿠키를 일반 고객 쿠키로 바꿔 보내도 실제 고객 세션으로 사용할 수 없게 합니다.
async function customerSessionHash(request: Request, env: Env, token: string) {
  const digest = await hash(token);
  return isProductionCustomerFixtureRequest(request, env) ? 'fixture:' + digest : digest;
}

// 현재 요청의 고객 세션 쿠키를 저장된 형태로 바꿉니다. 쿠키가 없으면 null입니다.
export async function customerTokenHash(request: Request, env: Env) {
  const token = cookieValue(request, COOKIE.customer);
  return token ? customerSessionHash(request, env, token) : null;
}

// 업로드 빈도처럼 로그인 세션마다 세는 제한의 키입니다. 쿠키가 없으면 사용자 ID로 셉니다.
export async function sessionRateKey(request: Request, actor: Actor) {
  const token = cookieValue(request, COOKIE[actor.kind]);
  return hash(token ? `session:${token}` : `actor:${actor.kind}:${actor.id}`);
}

export async function staffSessionGuard(request: Request, staffId: string) {
  return {
    condition: `EXISTS(SELECT 1 ${activeStaffSession} AND s.id=?)`,
    values: [await staffSessionHash(request), new Date().toISOString(), staffId],
  };
}

export async function currentActor(request: Request, env: Env): Promise<Actor | null> {
  const surface = request.headers.get('X-Manspick-Surface');
  const now = new Date().toISOString();
  const staffToken = await staffSessionHash(request);
  if (staffToken) {
    const staff = await first<{ id: string; name: string; role: StaffRole; is_ceo: number }>(
      env,
      `SELECT s.id,s.name,s.role,s.is_ceo ${activeStaffSession}`,
      staffToken,
      now,
    );
    if (staff) {
      const { id, name, role, is_ceo } = staff;
      return { kind: 'staff', id, name, role, ...(is_ceo && { isCeo: true }) };
    }
  }
  const customerToken = surface === 'admin' ? '' : cookieValue(request, COOKIE.customer);
  if (!customerToken) return null;
  const fixture = isProductionCustomerFixtureRequest(request, env);
  const tokenHash = await customerSessionHash(request, env, customerToken);
  // 회원 계정에 묶인 예약 세션은 그 계정의 예약일 때만 유효합니다.
  const shoot = await first<{
    id: string;
    name: string;
    customer_id: string;
    phone: string;
    account_id: string | null;
  }>(
    env,
    `SELECT s.id,${bookingCustomerName} AS name,s.customer_id,c.phone,a.customer_id AS account_id FROM sessions a JOIN shoots s ON s.id=a.shoot_id
      JOIN customers c ON c.id=s.customer_id
      WHERE a.token_hash=? AND a.kind='customer' AND a.expires_at>? AND a.token_version=s.token_version
      AND (a.customer_id IS NULL OR a.customer_id=s.customer_id)${fixture ? ' AND ' + customerFixtureSnapshot : ''}`,
    tokenHash,
    now,
  );
  if (!shoot) return fixture ? null : accountActor(env, tokenHash, now);
  if (fixture) {
    const last4 = shoot.phone.slice(-4);
    if (
      customerFixtureShootId(last4) !== shoot.id ||
      shoot.customer_id !== shoot.id + '-customer' ||
      shoot.phone !== '0100001' + last4
    )
      return null;
  }
  return {
    kind: 'customer',
    id: shoot.id,
    shootId: shoot.id,
    name: shoot.name,
    role: 'customer',
    ...(shoot.account_id && { customerId: shoot.account_id }),
    ...(fixture && { [customerFixtureSession]: true }),
  };
}

// 예약 없이 소셜·이메일로 가입한 회원은 계정에만 묶인 세션으로 로그인합니다.
async function accountActor(env: Env, tokenHash: string, now: string): Promise<Actor | null> {
  const account = await first<{ id: string; name: string }>(
    env,
    `SELECT c.id,c.name FROM sessions a JOIN customers c ON c.id=a.customer_id
      WHERE a.token_hash=? AND a.kind='customer' AND a.shoot_id IS NULL AND a.expires_at>?
      AND (EXISTS(SELECT 1 FROM customer_social_accounts WHERE customer_id=c.id)
        OR EXISTS(SELECT 1 FROM customer_credentials WHERE customer_id=c.id))`,
    tokenHash,
    now,
  );
  if (!account) return null;
  return {
    kind: 'customer',
    id: account.id,
    customerId: account.id,
    name: account.name,
    role: 'customer',
  };
}

export async function requireActor(request: Request, env: Env) {
  const actor = await currentActor(request, env);
  if (!actor) throw new DomainError('UNAUTHENTICATED', '로그인이 필요합니다.', 401);
  return actor;
}

export async function createSession(
  request: Request,
  env: Env,
  actor: Actor,
  version: number,
  { socialVerified = false }: { socialVerified?: boolean } = {},
): Promise<{ data: SessionDTO; cookie: string } | null> {
  const { kind } = actor;
  const staff = kind === 'staff';
  const account = staff ? null : (actor.customerId ?? null);
  // 계정 없이 만든 고객 세션은 예전처럼 id를 촬영 번호로 봅니다.
  const shootId = staff ? null : (actor.shootId ?? (account ? null : actor.id));
  // 회원 계정 세션은 그 계정의 예약에만 묶고, 예약이 없으면 계정만 확인합니다.
  const subject = staff
    ? {
        sql: 'SELECT 1 FROM staff WHERE id=? AND auth_version=? AND active=1',
        values: [actor.id, version],
      }
    : shootId
      ? {
          sql: `SELECT 1 FROM shoots WHERE id=? AND token_version=?${account ? ' AND customer_id=?' : ''}`,
          values: [shootId, version, ...(account ? [account] : [])],
        }
      : { sql: 'SELECT 1 FROM customers WHERE id=?', values: [account] };
  if (!staff && !shootId && !account) return null;
  const prefix = staff ? staffWorkspaceTokenPrefix : customerWorkspaceTokenPrefix;
  const token = (env.STAFF_WORKSPACE === 'demo' ? prefix : '') + randomToken();
  const now = new Date();
  const result = await statement(
    env,
    `INSERT INTO sessions(token_hash,kind,staff_id,shoot_id,customer_id,token_version,created_at,expires_at,social_verified)
      SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(${subject.sql})`,
    staff ? await hash(token) : await customerSessionHash(request, env, token),
    kind,
    staff ? actor.id : null,
    shootId,
    account,
    version,
    now.toISOString(),
    new Date(now.getTime() + SESSION_HOURS[kind] * 60 * 60 * 1000).toISOString(),
    !staff && socialVerified ? 1 : 0,
    ...subject.values,
  ).run();
  if (!result.meta.changes) return null;
  return {
    data: {
      actor,
      ...(staff && env.STAFF_WORKSPACE && { staffWorkspace: env.STAFF_WORKSPACE }),
      ...(actor.shootId ? { shootId: actor.shootId } : {}),
    },
    cookie: sessionCookie(request, kind, token),
  };
}

// 랜딩의 로그아웃은 고객 로그인만 끝내고 같은 브라우저의 직원 로그인은 건드리지 않습니다.
export async function logout(request: Request, env: Env) {
  const landing = request.headers.get('X-Manspick-Surface') === 'landing';
  for (const name of landing ? [COOKIE.customer] : Object.values(COOKIE)) {
    const token = cookieValue(request, name);
    if (token)
      await statement(
        env,
        'DELETE FROM sessions WHERE token_hash=?',
        name === COOKIE.customer
          ? await customerSessionHash(request, env, token)
          : await hash(token),
      ).run();
  }
  if (landing) return [sessionCookie(request, 'customer', '', true)];
  return [sessionCookie(request, 'staff', '', true), sessionCookie(request, 'customer', '', true)];
}

export function clearStaffCookie(request: Request) {
  return sessionCookie(request, 'staff', '', true);
}
