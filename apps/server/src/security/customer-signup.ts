// 공통 로그인 화면의 카카오·네이버·구글·이메일 회원 가입과 로그인, 처음 가입한 계정의 휴대전화 확인을 처리합니다.
// 한 고객(휴대전화)은 소셜 계정 하나 또는 이메일 계정 하나로만 가입합니다.
// 예약이 없어도 회원 계정으로 로그인하고, 예약이 있으면 가장 최근 예약 세션으로 로그인합니다.
import { DomainError } from '@manspick/domain';
import type {
  Actor,
  CustomerAccountBookingDTO,
  CustomerSigninOptionsDTO,
  CustomerSigninResultDTO,
  CustomerSignupCodeDTO,
  CustomerSocialProvider,
} from '@manspick/contracts';
import { batch, first, statement } from '../database/statements.ts';
import { sendAlimtalk } from '../notifications/send-alimtalk.ts';
import { localDemo } from '../runtime/env.ts';
import type { Env } from '../runtime/env.ts';
import { bookingCustomerName } from '../shoots/access.ts';
import { hash, hashStaffPassword, id, randomToken, verifyStaffPassword } from './crypto.ts';
import {
  authorizeUrl,
  configuration,
  enabledProviders,
  providerNames,
  providerSubject,
} from './customer-social.ts';
import { customerAccount } from './permissions.ts';
import { normalizePhone } from './phone.ts';
import { cookieValue, createSession, customerTokenHash } from './sessions.ts';

const STATE_COOKIE = 'manspick_oauth';
const SIGNUP_COOKIE = 'manspick_signup';
const STATE_MS = 10 * 60 * 1000;
const SIGNUP_MS = 30 * 60 * 1000;
const CODE_MS = 5 * 60 * 1000;
const MAX_CODE_SENDS = 5;
const MAX_CODE_FAILURES = 5;
const PHONE_SENDS_PER_HOUR = 5;
const NAME_MAX = 40;
const EMAIL_MAX = 254;
const PASSWORD_MAX = 128;
const LOGINS_PER_EMAIL = 10;

type Provider = CustomerSocialProvider;
type SignupMethod = Provider | 'email';

export interface SignupAgreement {
  code: string;
  name: string;
  termsConsent: boolean;
  privacyConsent: boolean;
  marketingConsent: boolean;
  /** 이메일 가입에서만 받습니다. */
  email?: string;
  password?: string;
}

interface Signup {
  token_hash: string;
  provider: SignupMethod;
  provider_subject: string | null;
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
    '가입 확인 시간이 지났습니다. 처음부터 다시 시작해주세요.',
    401,
  );
}

// 이미 가입한 번호로 다른 방법의 가입을 막을 때 어느 방법으로 로그인하면 되는지 알려줍니다.
function alreadyRegistered(method: SignupMethod) {
  const name = method === 'email' ? '이메일' : providerNames[method];
  return new DomainError(
    'ALREADY_REGISTERED',
    method === 'email'
      ? '이 번호는 이미 이메일로 가입되어 있습니다. 이메일 로그인을 이용해주세요.'
      : `이 번호는 이미 ${name} 계정으로 가입되어 있습니다. ${name} 로그인을 이용해주세요.`,
    409,
  );
}

function invalidLogin() {
  return new DomainError('INVALID_LOGIN', '이메일 또는 비밀번호를 확인해주세요.', 401);
}

// 이메일은 앞뒤 공백을 지우고 소문자로 맞춰 저장·비교합니다.
function normalizeEmail(value: unknown) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new DomainError('INVALID_EMAIL', '이메일 주소를 확인해주세요.', 400);
  return email;
}

function checkPassword(value: unknown) {
  const password = typeof value === 'string' ? value : '';
  if (
    password.length < 8 ||
    password.length > PASSWORD_MAX ||
    !/[A-Za-z]/.test(password) ||
    !/\d/.test(password)
  )
    throw new DomainError('WEAK_PASSWORD', '비밀번호는 8자 이상, 영문·숫자를 섞어 주세요.', 400);
  return password;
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

// 예약이 있으면 가장 최근 예약에, 없으면 회원 계정에만 묶인 세션을 엽니다.
async function openSession(request: Request, env: Env, customerId: string) {
  const shoot = await latestShoot(env, customerId);
  const account = shoot
    ? null
    : await first<{ name: string }>(env, 'SELECT name FROM customers WHERE id=?', customerId);
  const actor: Actor = shoot
    ? {
        kind: 'customer',
        id: shoot.id,
        shootId: shoot.id,
        customerId,
        role: 'customer',
        name: shoot.name,
      }
    : { kind: 'customer', id: customerId, customerId, role: 'customer', name: account?.name ?? '' };
  const session = await createSession(request, env, actor, shoot?.token_version ?? 0, {
    socialVerified: true,
  });
  if (!session)
    throw new DomainError(
      'SESSION_FAILED',
      '로그인을 완료하지 못했습니다. 다시 시도해주세요.',
      409,
    );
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
  return { providers: enabledProviders(env) };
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
  return {
    data: { url: authorizeUrl(config, provider, state) },
    cookies: [cookie(request, STATE_COOKIE, browser, STATE_MS)],
  };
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
  const subject = await providerSubject(config, provider, code, state);
  const account = await first<{ customer_id: string }>(
    env,
    'SELECT customer_id FROM customer_social_accounts WHERE provider=? AND provider_subject=?',
    provider,
    subject,
  );
  if (account) {
    const shoot = await latestShoot(env, account.customer_id);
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
        shoot?.id ?? null,
      ),
    ]);
    const session = await openSession(request, env, account.customer_id);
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

// 이메일 회원가입을 시작합니다. 소셜 가입과 같은 가입 대기와 휴대전화 확인을 씁니다.
export async function beginEmailSignup(request: Request, env: Env) {
  unavailable(env);
  await limitAddress(request, env);
  const token = randomToken();
  const now = new Date();
  await batch(env, [
    statement(env, 'DELETE FROM customer_signups WHERE expires_at<=?', now.toISOString()),
    statement(
      env,
      "INSERT INTO customer_signups(token_hash,provider,provider_subject,expires_at) VALUES(?,'email',NULL,?)",
      await hash(token),
      new Date(now.getTime() + SIGNUP_MS).toISOString(),
    ),
  ]);
  return { data: { started: true }, cookies: [cookie(request, SIGNUP_COOKIE, token, SIGNUP_MS)] };
}

// 회원 가입할 휴대전화로 인증번호를 보냅니다. 예약 여부와 관계없이 같은 방식으로 보냅니다.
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
      '인증번호 요청이 많습니다. 처음부터 다시 시작해주세요.',
      429,
    );
  if ((await countRequest(env, `signup-code:${await hash(phone)}`, 3600000)) > PHONE_SENDS_PER_HOUR)
    throw new DomainError(
      'RATE_LIMITED',
      '이 번호의 인증 요청이 많습니다. 1시간 뒤 다시 시도해주세요.',
      429,
    );

  const code = verificationCode();
  const expiresAt = new Date(Date.now() + CODE_MS).toISOString();
  await statement(
    env,
    'UPDATE customer_signups SET phone=?,code_hash=?,code_expires_at=?,code_sends=code_sends+1,failures=0 WHERE token_hash=?',
    phone,
    await codeHash(signup, phone, code),
    expiresAt,
    signup.token_hash,
  ).run();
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

// 가입 동의와 이름을 확인합니다. 인증번호 시도 횟수에 넣지 않도록 번호 확인보다 먼저 검사합니다.
function agreement(input: SignupAgreement) {
  if (input.termsConsent !== true || input.privacyConsent !== true)
    throw new DomainError(
      'CONSENT_REQUIRED',
      '서비스 이용약관과 개인정보 수집·이용에 동의해주세요.',
      400,
    );
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > NAME_MAX)
    throw new DomainError('INVALID_NAME', `이름을 ${NAME_MAX}자 이내로 입력해주세요.`, 400);
  return { name, marketing: input.marketingConsent === true };
}

export async function verifySignupCode(request: Request, env: Env, input: SignupAgreement) {
  unavailable(env);
  const { name, marketing } = agreement(input);
  const { code } = input;
  const signup = await currentSignup(request, env);
  // 이메일 가입은 입력 형식을 인증번호 시도보다 먼저 확인합니다.
  const credentials =
    signup.provider === 'email'
      ? { email: normalizeEmail(input.email), password: checkPassword(input.password) }
      : null;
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
        '인증번호를 여러 번 틀렸습니다. 처음부터 다시 시작해주세요.',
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
      '인증번호가 맞지 않거나 만료되었습니다. 휴대전화 번호를 확인해주세요.',
      401,
    );
  }

  const phone = signup.phone!;
  const existing = await first<{ id: string }>(
    env,
    'SELECT id FROM customers WHERE phone=?',
    phone,
  );
  const linked =
    existing &&
    (await first<{ provider: Provider; provider_subject: string }>(
      env,
      'SELECT provider,provider_subject FROM customer_social_accounts WHERE customer_id=?',
      existing.id,
    ));
  if (
    linked &&
    (linked.provider !== signup.provider || linked.provider_subject !== signup.provider_subject)
  )
    throw alreadyRegistered(linked.provider);
  if (
    existing &&
    (await first(
      env,
      'SELECT 1 AS found FROM customer_credentials WHERE customer_id=?',
      existing.id,
    ))
  )
    throw alreadyRegistered('email');
  if (
    credentials &&
    (await first(
      env,
      'SELECT 1 AS found FROM customer_credentials WHERE email=?',
      credentials.email,
    ))
  )
    throw new DomainError(
      'EMAIL_TAKEN',
      '이미 가입된 이메일입니다. 로그인하거나 다른 이메일을 입력해주세요.',
      409,
    );

  // 처음 보는 번호는 회원 고객을 만들고, 주문으로 이미 있던 고객은 이름을 그대로 두고 계정만 연결합니다.
  const customer = '(SELECT id FROM customers WHERE phone=?)';
  const shoot = existing && (await latestShoot(env, existing.id));
  const guard = id();
  // 동시에 들어온 가입이 규칙을 어기면 묶음 전체가 취소되도록 마지막 확인을 같은 묶음에 넣습니다.
  const account = credentials
    ? [
        statement(
          env,
          `INSERT INTO mutation_guards(id,ok) SELECT ?,NOT EXISTS(SELECT 1 FROM customer_social_accounts WHERE customer_id=${customer}) AND NOT EXISTS(SELECT 1 FROM customer_credentials WHERE customer_id=${customer} OR email=?)`,
          guard,
          phone,
          phone,
          credentials.email,
        ),
        statement(
          env,
          'INSERT INTO customer_credentials(customer_id,email,password_hash) SELECT id,?,? FROM customers WHERE phone=?',
          credentials.email,
          await hashStaffPassword(credentials.password),
          phone,
        ),
      ]
    : [
        statement(
          env,
          `INSERT INTO mutation_guards(id,ok) SELECT ?,NOT EXISTS(SELECT 1 FROM customer_social_accounts WHERE customer_id=${customer} AND (provider!=? OR provider_subject!=?)) AND NOT EXISTS(SELECT 1 FROM customer_social_accounts WHERE provider=? AND provider_subject=? AND customer_id!=${customer}) AND NOT EXISTS(SELECT 1 FROM customer_credentials WHERE customer_id=${customer})`,
          guard,
          phone,
          signup.provider,
          signup.provider_subject,
          signup.provider,
          signup.provider_subject,
          phone,
          phone,
        ),
        statement(
          env,
          `INSERT INTO customer_social_accounts(id,customer_id,provider,provider_subject) SELECT ?,id,?,? FROM customers WHERE phone=? ON CONFLICT(provider,provider_subject) DO UPDATE SET last_login_at=CURRENT_TIMESTAMP`,
          id(),
          signup.provider,
          signup.provider_subject,
          phone,
        ),
      ];
  await batch(env, [
    statement(
      env,
      'INSERT INTO customers(id,name,phone) VALUES(?,?,?) ON CONFLICT(phone) DO NOTHING',
      id(),
      name,
      phone,
    ),
    ...account,
    statement(
      env,
      'UPDATE customers SET member_terms_agreed_at=COALESCE(member_terms_agreed_at,?),marketing_consent=?,marketing_consent_at=? WHERE phone=?',
      now,
      marketing ? 1 : 0,
      marketing ? now : null,
      phone,
    ),
    statement(
      env,
      "INSERT INTO analytics_events(id,event_name,booking_id) VALUES(?,'signup',?)",
      id(),
      shoot ? shoot.id : null,
    ),
    // 같은 번호로 받은 기존 주문을 모두 회원 주문으로 연결합니다.
    statement(
      env,
      `UPDATE orders SET customer_id=${customer},updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE customer_id IS NULL AND id IN (SELECT b.order_id FROM bookings b JOIN shoots s ON s.id=b.id WHERE s.customer_id=${customer})`,
      phone,
      phone,
    ),
    statement(env, 'DELETE FROM customer_signups WHERE token_hash=?', signup.token_hash),
    statement(env, 'DELETE FROM mutation_guards WHERE id=?', guard),
  ]);
  const member = await first<{ id: string }>(env, 'SELECT id FROM customers WHERE phone=?', phone);
  const session = await openSession(request, env, member!.id);
  return {
    data: session.data,
    cookies: [session.cookie, cookie(request, SIGNUP_COOKIE, '', 0)],
  };
}

// 이메일·비밀번호로 로그인합니다. 없는 계정도 같은 계산을 거쳐 응답 시간으로 가입 여부를 알 수 없게 합니다.
export async function emailLogin(
  request: Request,
  env: Env,
  emailInput: unknown,
  passwordInput: unknown,
): Promise<{ data: CustomerSigninResultDTO; cookies: string[] }> {
  unavailable(env);
  const email = typeof emailInput === 'string' ? emailInput.trim().toLowerCase() : '';
  const password = typeof passwordInput === 'string' ? passwordInput : '';
  if (!email || email.length > EMAIL_MAX || !password || password.length > PASSWORD_MAX)
    throw invalidLogin();
  await limitAddress(request, env);
  if ((await countRequest(env, `customer-login:${await hash(email)}`, 900000)) > LOGINS_PER_EMAIL)
    throw new DomainError(
      'RATE_LIMITED',
      '로그인 시도가 많습니다. 15분 뒤 다시 시도해주세요.',
      429,
    );
  const account = await first<{ customer_id: string; password_hash: string }>(
    env,
    'SELECT customer_id,password_hash FROM customer_credentials WHERE email=?',
    email,
  );
  const matches = await verifyStaffPassword(password, account?.password_hash ?? null);
  if (!account || !matches) throw invalidLogin();
  const shoot = await latestShoot(env, account.customer_id);
  await batch(env, [
    statement(
      env,
      'UPDATE customer_credentials SET last_login_at=CURRENT_TIMESTAMP WHERE customer_id=?',
      account.customer_id,
    ),
    statement(
      env,
      "INSERT INTO analytics_events(id,event_name,booking_id) VALUES(?,'login',?)",
      id(),
      shoot?.id ?? null,
    ),
  ]);
  const session = await openSession(request, env, account.customer_id);
  return {
    data: { status: 'signed-in', session: session.data },
    cookies: [session.cookie, cookie(request, SIGNUP_COOKIE, '', 0)],
  };
}

// 예약 없이 로그인한 회원이 그 뒤에 결제했다면, 계정 세션을 가장 최근 예약 세션으로 바꿉니다.
export async function accountBooking(
  request: Request,
  env: Env,
  actor: Actor,
): Promise<{ data: CustomerAccountBookingDTO; cookies: string[] }> {
  customerAccount(actor);
  if (actor.shootId) return { data: { shootId: actor.shootId }, cookies: [] };
  const shoot = await latestShoot(env, actor.customerId);
  if (!shoot) return { data: { shootId: null }, cookies: [] };
  const previous = await customerTokenHash(request, env);
  const session = await openSession(request, env, actor.customerId);
  if (previous) await statement(env, 'DELETE FROM sessions WHERE token_hash=?', previous).run();
  return { data: { shootId: session.data.shootId ?? null }, cookies: [session.cookie] };
}
