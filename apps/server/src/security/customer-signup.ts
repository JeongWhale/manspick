// 공통 로그인 화면의 카카오·구글 가입과 로그인, 처음 가입한 계정의 휴대전화 확인을 처리합니다.
import { DomainError } from '@manspick/domain';
import type {
  CustomerSigninOptionsDTO,
  CustomerSigninResultDTO,
  CustomerSignupCodeDTO,
} from '@manspick/contracts';
import { batch, first, statement } from '../database/statements.ts';
import { sendAlimtalk } from '../notifications/send-alimtalk.ts';
import { localDemo } from '../runtime/env.ts';
import type { Env } from '../runtime/env.ts';
import { bookingCustomerName } from '../shoots/access.ts';
import { hash, id, randomToken } from './crypto.ts';
import { configuration, enabledProviders, providerSubject } from './customer-social.ts';
import { normalizePhone } from './phone.ts';
import { cookieValue, createSession } from './sessions.ts';

const STATE_COOKIE = 'manspick_oauth';
const SIGNUP_COOKIE = 'manspick_signup';
const STATE_MS = 10 * 60 * 1000;
const SIGNUP_MS = 30 * 60 * 1000;
const CODE_MS = 5 * 60 * 1000;
const MAX_CODE_SENDS = 5;
const MAX_CODE_FAILURES = 5;
const PHONE_SENDS_PER_HOUR = 5;
const providerNames = { kakao: '카카오', google: '구글' } as const;

type Provider = keyof typeof providerNames;

interface Signup {
  token_hash: string;
  provider: Provider;
  provider_subject: string;
  phone: string | null;
  code_hash: string | null;
  code_expires_at: string | null;
  code_sends: number;
  failures: number;
}

function cookie(request: Request, name: string, value: string, maxAgeMs: number) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=${Math.floor(maxAgeMs / 1000)}`;
}

function unavailable(env: Env) {
  if (env.STAFF_WORKSPACE === 'demo')
    throw new DomainError(
      'SOCIAL_UNAVAILABLE',
      '체험 공간에서는 소셜 가입을 사용할 수 없습니다.',
      404,
    );
}

function expiredSignup() {
  return new DomainError(
    'SIGNUP_EXPIRED',
    '가입 확인 시간이 지났습니다. 카카오 또는 구글 로그인부터 다시 시작해주세요.',
    401,
  );
}

// 같은 키의 요청을 정해진 시간 동안 세고 현재까지의 횟수를 돌려줍니다.
async function countRequest(env: Env, key: string, windowMs: number) {
  const now = new Date();
  await statement(
    env,
    'INSERT INTO rate_limits(key,count,resets_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN resets_at<? THEN 1 ELSE count+1 END,resets_at=CASE WHEN resets_at<? THEN excluded.resets_at ELSE resets_at END',
    key,
    new Date(now.getTime() + windowMs).toISOString(),
    now.toISOString(),
    now.toISOString(),
  ).run();
  const rate = await first<{ count: number }>(
    env,
    'SELECT count FROM rate_limits WHERE key=?',
    key,
  );
  return rate?.count ?? 0;
}

async function limitAddress(request: Request, env: Env) {
  const ipHash = await hash(request.headers.get('CF-Connecting-IP') ?? 'local');
  if ((await countRequest(env, `auth:${ipHash}`, 600000)) > 30)
    throw new DomainError('RATE_LIMITED', '잠시 후 다시 시도해주세요.', 429);
}

// 고객의 예약 중 취소되지 않은 가장 최근 촬영으로 로그인합니다.
async function latestShoot(env: Env, customerId: string) {
  return first<{ id: string; name: string; token_version: number }>(
    env,
    `SELECT s.id,${bookingCustomerName} AS name,s.token_version FROM shoots s
      JOIN customers c ON c.id=s.customer_id
      WHERE s.customer_id=? AND s.status!='cancelled'
      ORDER BY s.created_at DESC,s.id DESC LIMIT 1`,
    customerId,
  );
}

function noBooking() {
  return new DomainError(
    'NO_BOOKING',
    '연결할 촬영 예약을 찾지 못했습니다. 주문 후 다시 로그인하거나 상담 채널로 문의해주세요.',
    404,
  );
}

async function openSession(
  request: Request,
  env: Env,
  shoot: { id: string; name: string; token_version: number },
) {
  const session = await createSession(
    request,
    env,
    { kind: 'customer', id: shoot.id, shootId: shoot.id, role: 'customer', name: shoot.name },
    shoot.token_version,
    { socialVerified: true },
  );
  if (!session) throw noBooking();
  return session;
}

async function currentSignup(request: Request, env: Env) {
  const token = cookieValue(request, SIGNUP_COOKIE);
  if (!/^[a-f0-9]{64}$/.test(token)) throw expiredSignup();
  const signup = await first<Signup>(
    env,
    'SELECT token_hash,provider,provider_subject,phone,code_hash,code_expires_at,code_sends,failures FROM customer_signups WHERE token_hash=? AND expires_at>?',
    await hash(token),
    new Date().toISOString(),
  );
  if (!signup) throw expiredSignup();
  return signup;
}

function verificationCode() {
  const values = new Uint32Array(1);
  // 균등한 여섯 자리 숫자를 만들기 위해 나머지가 치우치는 값은 버립니다.
  const limit = Math.floor(0x100000000 / 1000000) * 1000000;
  do crypto.getRandomValues(values);
  while (values[0]! >= limit);
  return String(values[0]! % 1000000).padStart(6, '0');
}

async function codeHash(signup: Pick<Signup, 'token_hash'>, phone: string, code: string) {
  return hash(`${signup.token_hash}:${phone}:${code}`);
}

export function signinOptions(env: Env): CustomerSigninOptionsDTO {
  if (env.STAFF_WORKSPACE === 'demo') return { providers: [] };
  return { providers: enabledProviders(env) as Provider[] };
}

export async function beginSignin(request: Request, env: Env, provider: string) {
  unavailable(env);
  const config = configuration(env, request, provider);
  await limitAddress(request, env);
  const state = randomToken();
  const browser = randomToken();
  const now = new Date();
  await batch(env, [
    statement(env, 'DELETE FROM customer_signin_states WHERE expires_at<=?', now.toISOString()),
    statement(env, 'DELETE FROM customer_signups WHERE expires_at<=?', now.toISOString()),
    statement(
      env,
      'INSERT INTO customer_signin_states(state_hash,browser_hash,provider,expires_at) VALUES(?,?,?,?)',
      await hash(state),
      await hash(browser),
      provider,
      new Date(now.getTime() + STATE_MS).toISOString(),
    ),
  ]);
  const url = new URL(config.authorize);
  url.search = new URLSearchParams({
    client_id: config.client,
    redirect_uri: config.redirect,
    response_type: 'code',
    state,
    ...(provider === 'google' ? { scope: 'openid' } : {}),
  }).toString();
  return { data: { url: url.href }, cookies: [cookie(request, STATE_COOKIE, browser, STATE_MS)] };
}

export async function finishSignin(
  request: Request,
  env: Env,
  provider: string,
  state: string,
  code: string,
): Promise<{ data: CustomerSigninResultDTO; cookies: string[] }> {
  unavailable(env);
  const config = configuration(env, request, provider);
  const browser = cookieValue(request, STATE_COOKIE);
  const consumed = await statement(
    env,
    'DELETE FROM customer_signin_states WHERE state_hash=? AND browser_hash=? AND provider=? AND expires_at>?',
    await hash(state),
    await hash(browser),
    provider,
    new Date().toISOString(),
  ).run();
  const clearState = cookie(request, STATE_COOKIE, '', 0);
  if (!browser || !consumed.meta.changes)
    throw new DomainError(
      'INVALID_SOCIAL_STATE',
      '로그인 요청이 만료되었습니다. 다시 시도해주세요.',
      403,
    );
  const subject = await providerSubject(config, provider, code);
  const account = await first<{ customer_id: string }>(
    env,
    'SELECT customer_id FROM customer_social_accounts WHERE provider=? AND provider_subject=?',
    provider,
    subject,
  );
  if (account) {
    const shoot = await latestShoot(env, account.customer_id);
    if (!shoot) throw noBooking();
    await batch(env, [
      statement(
        env,
        'UPDATE customer_social_accounts SET last_login_at=CURRENT_TIMESTAMP WHERE provider=? AND provider_subject=?',
        provider,
        subject,
      ),
      statement(
        env,
        "INSERT INTO analytics_events(id,event_name,booking_id) VALUES(?,'login',?)",
        id(),
        shoot.id,
      ),
    ]);
    const session = await openSession(request, env, shoot);
    return {
      data: { status: 'signed-in', session: session.data },
      cookies: [session.cookie, clearState, cookie(request, SIGNUP_COOKIE, '', 0)],
    };
  }
  const token = randomToken();
  await statement(
    env,
    'INSERT INTO customer_signups(token_hash,provider,provider_subject,expires_at) VALUES(?,?,?,?)',
    await hash(token),
    provider,
    subject,
    new Date(Date.now() + SIGNUP_MS).toISOString(),
  ).run();
  return {
    data: { status: 'verify-phone' },
    cookies: [clearState, cookie(request, SIGNUP_COOKIE, token, SIGNUP_MS)],
  };
}

// 주문한 번호일 때만 인증번호를 보내고, 번호가 없을 때도 같은 응답을 돌려 주문 여부를 드러내지 않습니다.
export async function sendSignupCode(
  request: Request,
  env: Env,
  phoneInput: string,
): Promise<CustomerSignupCodeDTO> {
  unavailable(env);
  const local = localDemo(request, env);
  const template = env.SOLAPI_TEMPLATE_SIGNUP_CODE?.trim();
  if (!local && !template)
    throw new DomainError(
      'VERIFICATION_UNAVAILABLE',
      '지금은 휴대전화 인증을 할 수 없습니다. 상담 채널로 문의해주세요.',
      503,
    );
  const signup = await currentSignup(request, env);
  const phone = normalizePhone(phoneInput);
  await limitAddress(request, env);
  if (signup.code_sends >= MAX_CODE_SENDS)
    throw new DomainError(
      'TOO_MANY_CODES',
      '인증번호 요청이 많습니다. 카카오 또는 구글 로그인부터 다시 시작해주세요.',
      429,
    );
  if ((await countRequest(env, `signup-code:${await hash(phone)}`, 3600000)) > PHONE_SENDS_PER_HOUR)
    throw new DomainError(
      'RATE_LIMITED',
      '이 번호의 인증 요청이 많습니다. 1시간 뒤 다시 시도해주세요.',
      429,
    );

  const ordered = await first<{ id: string }>(
    env,
    "SELECT c.id FROM customers c WHERE c.phone=? AND EXISTS(SELECT 1 FROM shoots s WHERE s.customer_id=c.id AND s.status!='cancelled')",
    phone,
  );
  const code = verificationCode();
  const expiresAt = new Date(Date.now() + CODE_MS).toISOString();
  await statement(
    env,
    'UPDATE customer_signups SET phone=?,code_hash=?,code_expires_at=?,code_sends=code_sends+1,failures=0 WHERE token_hash=?',
    phone,
    ordered ? await codeHash(signup, phone, code) : null,
    expiresAt,
    signup.token_hash,
  ).run();
  if (!ordered) return { sent: true, expiresAt };
  if (local) return { sent: true, expiresAt, developmentCode: code };
  const result = await sendAlimtalk(env, {
    deliveryKey: `signup-code:${id()}`,
    to: phone,
    templateId: template!,
    variables: { '#{인증번호}': code },
  });
  if (result.status !== 'accepted' && result.status !== 'unknown')
    throw new DomainError(
      'VERIFICATION_UNAVAILABLE',
      '인증번호를 보내지 못했습니다. 잠시 후 다시 시도하거나 상담 채널로 문의해주세요.',
      502,
    );
  return { sent: true, expiresAt };
}

export async function verifySignupCode(request: Request, env: Env, code: string) {
  unavailable(env);
  const signup = await currentSignup(request, env);
  const now = new Date().toISOString();
  const matches =
    /^\d{6}$/.test(code) &&
    signup.phone !== null &&
    signup.code_hash !== null &&
    signup.code_expires_at !== null &&
    signup.code_expires_at > now &&
    signup.code_hash === (await codeHash(signup, signup.phone, code));
  if (!matches) {
    if (signup.failures + 1 >= MAX_CODE_FAILURES) {
      await statement(
        env,
        'DELETE FROM customer_signups WHERE token_hash=?',
        signup.token_hash,
      ).run();
      throw new DomainError(
        'SIGNUP_LOCKED',
        '인증번호를 여러 번 틀렸습니다. 카카오 또는 구글 로그인부터 다시 시작해주세요.',
        429,
      );
    }
    await statement(
      env,
      'UPDATE customer_signups SET failures=failures+1 WHERE token_hash=?',
      signup.token_hash,
    ).run();
    throw new DomainError(
      'INVALID_CODE',
      '인증번호가 맞지 않거나 만료되었습니다. 주문할 때 입력한 번호인지 확인해주세요.',
      401,
    );
  }

  const customer = await first<{ id: string }>(
    env,
    'SELECT id FROM customers WHERE phone=?',
    signup.phone!,
  );
  const shoot = customer && (await latestShoot(env, customer.id));
  if (!customer || !shoot) throw noBooking();
  const linked = await first<{ provider: Provider; provider_subject: string }>(
    env,
    'SELECT provider,provider_subject FROM customer_social_accounts WHERE customer_id=?',
    customer.id,
  );
  if (
    linked &&
    (linked.provider !== signup.provider || linked.provider_subject !== signup.provider_subject)
  )
    throw new DomainError(
      'ALREADY_REGISTERED',
      `이 번호는 이미 ${providerNames[linked.provider]} 계정으로 가입되어 있습니다. ${providerNames[linked.provider]} 로그인을 이용해주세요.`,
      409,
    );

  const guard = id();
  await batch(env, [
    statement(
      env,
      `INSERT INTO mutation_guards(id,ok) SELECT ?,NOT EXISTS(SELECT 1 FROM customer_social_accounts WHERE customer_id=? AND (provider!=? OR provider_subject!=?)) AND NOT EXISTS(SELECT 1 FROM customer_social_accounts WHERE provider=? AND provider_subject=? AND customer_id!=?)`,
      guard,
      customer.id,
      signup.provider,
      signup.provider_subject,
      signup.provider,
      signup.provider_subject,
      customer.id,
    ),
    statement(
      env,
      `INSERT INTO customer_social_accounts(id,customer_id,provider,provider_subject) VALUES(?,?,?,?) ON CONFLICT(provider,provider_subject) DO UPDATE SET last_login_at=CURRENT_TIMESTAMP`,
      id(),
      customer.id,
      signup.provider,
      signup.provider_subject,
    ),
    statement(
      env,
      "INSERT INTO analytics_events(id,event_name,booking_id) VALUES(?,'signup',?)",
      id(),
      shoot.id,
    ),
    statement(
      env,
      "UPDATE orders SET customer_id=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=(SELECT order_id FROM bookings WHERE id=?) AND customer_id IS NULL",
      customer.id,
      shoot.id,
    ),
    statement(env, 'DELETE FROM customer_signups WHERE token_hash=?', signup.token_hash),
    statement(env, 'DELETE FROM mutation_guards WHERE id=?', guard),
  ]);
  const session = await openSession(request, env, shoot);
  return {
    data: session.data,
    cookies: [session.cookie, cookie(request, SIGNUP_COOKIE, '', 0)],
  };
}
