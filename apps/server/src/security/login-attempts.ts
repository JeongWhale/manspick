// 고객 링크와 직원 비밀번호 로그인 시도를 한 문장으로 기록·판정하고, 만료된 기록을 정리합니다.
import { DomainError } from '@manspick/domain';
import { staffDemoReady } from '../database/staff-demo-storage.ts';
import { batch, first, statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { hash, id, randomToken } from './crypto.ts';
import { staffDemoEnvironment } from './staff-fixtures.ts';

// 고객 링크: 5회 실패마다 10분 잠그고, 누적 20회 실패하면 링크를 무효화합니다.
export const CUSTOMER_LOCK_AFTER = 5;
export const CUSTOMER_LOCK_MS = 10 * 60_000;
export const CUSTOMER_REVOKE_AFTER = 20;
// 직원 아이디: 5회 실패마다 잠그고 잠금 시간은 15분부터 두 배씩 늘려 최대 4시간입니다.
export const STAFF_LOCK_AFTER = 5;
const STAFF_LOCK_BASE_MINUTES = 15;
const STAFF_LOCK_MAX_STEPS = 16;
// 쓰지 않는 링크와 잠금이 끝난 직원 기록은 30일 뒤 정리합니다.
const RETENTION_MS = 30 * 86_400_000;

export function linkRevoked() {
  return new DomainError(
    'LINK_REVOKED',
    '확인 시도가 너무 많아 이 링크를 더 사용할 수 없습니다. 맨즈픽에 새 링크를 요청해주세요.',
    410,
  );
}

/**
 * 판정 전에 시도를 먼저 기록하고 기록된 값으로 허용 여부를 정합니다.
 * 잠금 중인 시도는 누적 횟수에 더하지 않고, 잠금이 끝나면 구간 횟수만 다시 셉니다.
 */
export async function chargeCustomerLinkAttempt(env: Env, tokenHash: string, now: Date) {
  const row = await first<{ failures: number; total_failures: number }>(
    env,
    `INSERT INTO access_attempts(token_hash,failures,total_failures,locked_until,updated_at) VALUES(?,1,1,NULL,?)
     ON CONFLICT(token_hash) DO UPDATE SET
       failures=CASE WHEN locked_until<=excluded.updated_at THEN 1 ELSE failures+1 END,
       total_failures=CASE WHEN locked_until>excluded.updated_at THEN total_failures ELSE total_failures+1 END,
       locked_until=CASE WHEN locked_until>excluded.updated_at THEN locked_until
         WHEN locked_until IS NULL AND failures+1>=? THEN ? ELSE NULL END,
       updated_at=excluded.updated_at
     RETURNING failures,total_failures`,
    tokenHash,
    now.toISOString(),
    CUSTOMER_LOCK_AFTER,
    new Date(now.getTime() + CUSTOMER_LOCK_MS).toISOString(),
  );
  if (!row) throw new Error('access attempt was not recorded');
  if (row.total_failures > CUSTOMER_REVOKE_AFTER) throw linkRevoked();
  if (row.failures > CUSTOMER_LOCK_AFTER)
    throw new DomainError('LOCKED', '확인 시도가 많아 10분 동안 잠겼습니다.', 429);
  return { revokeOnFailure: row.total_failures >= CUSTOMER_REVOKE_AFTER };
}

// 누적 상한에 닿은 링크는 아무도 모르는 값으로 바꿔 이전 링크로 다시 들어올 수 없게 합니다.
export async function revokeCustomerLink(env: Env, tokenHash: string) {
  await statement(
    env,
    'UPDATE shoots SET access_token_hash=? WHERE access_token_hash=?',
    await hash('revoked:' + randomToken()),
    tokenHash,
  ).run();
}

export async function revokedCustomerLink(env: Env, tokenHash: string) {
  return Boolean(
    await first(
      env,
      'SELECT 1 FROM access_attempts WHERE token_hash=? AND total_failures>=?',
      tokenHash,
      CUSTOMER_REVOKE_AFTER,
    ),
  );
}

export function staffLoginIdentity(username: string) {
  return hash('staff-login:' + username.trim().toLowerCase());
}

/**
 * 아이디별 시도를 먼저 기록합니다. 계정이 없어도 같은 규칙으로 세어 응답으로 존재 여부가 드러나지 않습니다.
 * 잠금 중인 요청은 attempt_id를 바꾸지 못하므로 자기 값이 돌아온 요청만 비밀번호를 확인합니다.
 */
export async function chargeStaffLoginAttempt(env: Env, identityHash: string, now: Date) {
  const attempt = id();
  const row = await first<{ attempt_id: string }>(
    env,
    `INSERT INTO staff_login_locks(identity_hash,failures,locked_until,attempt_id,updated_at) VALUES(?,1,NULL,?,?)
     ON CONFLICT(identity_hash) DO UPDATE SET
       failures=CASE WHEN locked_until>excluded.updated_at THEN failures ELSE failures+1 END,
       locked_until=CASE WHEN locked_until>excluded.updated_at THEN locked_until
         WHEN (failures+1)%?=0 THEN strftime('%Y-%m-%dT%H:%M:%fZ',excluded.updated_at,
           '+'||(?*min(1<<((failures+1)/?-1),?))||' minutes')
         ELSE locked_until END,
       attempt_id=CASE WHEN locked_until>excluded.updated_at THEN attempt_id ELSE excluded.attempt_id END,
       updated_at=excluded.updated_at
     RETURNING attempt_id`,
    identityHash,
    attempt,
    now.toISOString(),
    STAFF_LOCK_AFTER,
    STAFF_LOCK_BASE_MINUTES,
    STAFF_LOCK_AFTER,
    STAFF_LOCK_MAX_STEPS,
  );
  if (row?.attempt_id !== attempt)
    throw new DomainError(
      'ACCOUNT_LOCKED',
      '로그인 실패가 많아 잠시 잠겼습니다. 잠시 후 다시 시도하거나 대표에게 잠금 해제를 요청해주세요.',
      429,
    );
}

export async function clearStaffLoginAttempts(env: Env, identityHash: string) {
  await statement(env, 'DELETE FROM staff_login_locks WHERE identity_hash=?', identityHash).run();
}

function cleanupStatements(env: Env, now: Date) {
  const current = now.toISOString();
  const stale = new Date(now.getTime() - RETENTION_MS).toISOString();
  return [
    statement(env, 'DELETE FROM rate_limits WHERE resets_at<=?', current),
    // 사용 중인 링크의 누적 횟수는 남겨 두고, 바뀌었거나 무효화된 링크의 기록만 지웁니다.
    statement(
      env,
      `DELETE FROM access_attempts WHERE updated_at<=?
       AND NOT EXISTS(SELECT 1 FROM shoots s WHERE s.access_token_hash=token_hash)`,
      stale,
    ),
    statement(
      env,
      'DELETE FROM staff_login_locks WHERE updated_at<=? AND (locked_until IS NULL OR locked_until<=?)',
      stale,
      current,
    ),
  ];
}

export async function cleanupLoginAttempts(env: Env, now = new Date()) {
  await batch(env, cleanupStatements(env, now));
  if (await staffDemoReady(env)) {
    const demo = staffDemoEnvironment(env);
    await batch(demo, cleanupStatements(demo, now));
  }
}
