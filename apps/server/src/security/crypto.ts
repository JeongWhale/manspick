// 식별자·토큰을 생성하고, 비밀번호는 개별 salt와 PBKDF2로 검증합니다.
import { timingSafeEqual } from 'node:crypto';

export function id() {
  return crypto.randomUUID();
}

export async function hash(value: string | ArrayBuffer) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map((part) => part.toString(16).padStart(2, '0'))
    .join('');
}

export function randomToken() {
  return [...crypto.getRandomValues(new Uint8Array(32))]
    .map((part) => part.toString(16).padStart(2, '0'))
    .join('');
}

// Workers Web Crypto supports up to 100,000 PBKDF2 iterations per call.
const passwordIterations = 100_000;

async function derivePassword(password: string, salt: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  return Buffer.from(
    await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        hash: 'SHA-512',
        iterations: passwordIterations,
        salt: Buffer.from(salt, 'hex'),
      },
      key,
      256,
    ),
  );
}

export async function hashStaffPassword(password: string) {
  const salt = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('hex');
  const digest = await derivePassword(password, salt);
  return `pbkdf2-sha512$${passwordIterations}$${salt}$${digest.toString('hex')}`;
}

export async function verifyStaffPassword(password: string, encoded: string | null) {
  const match = /^pbkdf2-sha512\$100000\$([0-9a-f]{32})\$([0-9a-f]{64})$/.exec(encoded ?? '');
  // Missing or disabled users take the same derivation path as a wrong password.
  const candidate = await derivePassword(password, match?.[1] ?? '0'.repeat(32));
  return timingSafeEqual(candidate, Buffer.from(match?.[2] ?? '0'.repeat(64), 'hex')) && !!match;
}
