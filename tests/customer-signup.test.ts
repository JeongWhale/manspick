// 공통 로그인의 카카오·네이버·구글·이메일 회원 가입이 휴대전화 확인 후에만 완료되고, 예약이 있으면 예약에, 없으면 회원 계정에 로그인되는지 확인합니다.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { setup } from './helpers/booking-db.ts';
import {
  accountBooking,
  beginEmailSignup,
  beginSignin,
  emailLogin,
  finishSignin,
  sendSignupCode,
  signinOptions,
  verifySignupCode,
} from '../apps/server/src/security/customer-signup.ts';
import { hash } from '../apps/server/src/security/crypto.ts';
import { requireActor } from '../apps/server/src/security/sessions.ts';
import { scope } from '../apps/server/src/shoots/access.ts';

const origin = 'http://localhost/api';

function cookieJar(cookies: string[], jar = new Map<string, string>()) {
  for (const entry of cookies) {
    const [pair] = entry.split(';', 1);
    const index = pair!.indexOf('=');
    const name = pair!.slice(0, index);
    const value = pair!.slice(index + 1);
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
  return jar;
}

function requestWith(jar: Map<string, string>) {
  return new Request(origin, {
    headers: { Cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') },
  });
}

const agree = { name: '새회원', termsConsent: true, privacyConsent: true, marketingConsent: false };

function signupInput(code: string, extra: Partial<typeof agree> = {}) {
  return { code, ...agree, ...extra };
}

function configured(t: TestContext, subject = 'google-subject-1') {
  const context = setup();
  context.env.GOOGLE_CLIENT_ID = 'test-client';
  context.env.GOOGLE_CLIENT_SECRET = 'test-secret';
  context.env.KAKAO_CLIENT_ID = 'kakao-client';
  context.env.KAKAO_CLIENT_SECRET = 'kakao-secret';
  context.env.NAVER_CLIENT_ID = 'naver-client';
  context.env.NAVER_CLIENT_SECRET = 'naver-secret';
  const profile = { current: subject };
  const tokenBodies: URLSearchParams[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (init?.body instanceof URLSearchParams) tokenBodies.push(init.body);
    return Response.json(
      url.includes('userinfo')
        ? { sub: profile.current }
        : url.includes('kapi.kakao.com')
          ? { id: Number(profile.current) }
          : url.includes('openapi.naver.com')
            ? { resultcode: '00', message: 'success', response: { id: profile.current } }
            : { access_token: 'test-access' },
    );
  });
  return { ...context, profile, tokenBodies };
}

// 쿠키 상자의 고객 세션으로 서버가 보는 현재 사용자를 읽습니다.
function actorOf(env: ReturnType<typeof setup>['env'], jar: Map<string, string>) {
  return requireActor(requestWith(jar), env);
}

// 새 번호로 가입 인증번호를 받아 확인까지 마칩니다.
async function join(
  env: ReturnType<typeof setup>['env'],
  jar: Map<string, string>,
  phone: string,
  extra: Partial<typeof agree> = {},
) {
  const { developmentCode } = await sendSignupCode(requestWith(jar), env, phone);
  const verified = await verifySignupCode(
    requestWith(jar),
    env,
    signupInput(developmentCode!, extra),
  );
  cookieJar(verified.cookies, jar);
  return verified;
}

// 로그인 화면에서 시작해 제공자에서 돌아온 결과와 같은 브라우저의 쿠키를 돌려줍니다.
async function signIn(env: ReturnType<typeof setup>['env'], provider = 'google') {
  const start = await beginSignin(new Request(origin), env, provider);
  const jar = cookieJar(start.cookies);
  const state = new URL(start.data.url).searchParams.get('state')!;
  const result = await finishSignin(requestWith(jar), env, provider, state, 'code');
  cookieJar(result.cookies, jar);
  return { result, jar };
}

test('signin options list only configured providers and hide them in the staff workspace', () => {
  const { env } = setup();
  assert.deepEqual(signinOptions(env), { providers: [] });
  env.KAKAO_CLIENT_ID = 'kakao-client';
  env.KAKAO_CLIENT_SECRET = 'kakao-secret';
  assert.deepEqual(signinOptions(env), { providers: ['kakao'] });
  env.GOOGLE_CLIENT_ID = 'google-client';
  env.GOOGLE_CLIENT_SECRET = 'google-secret';
  env.NAVER_CLIENT_ID = 'naver-client';
  env.NAVER_CLIENT_SECRET = 'naver-secret';
  assert.deepEqual(signinOptions(env), { providers: ['kakao', 'naver', 'google'] });
  env.STAFF_WORKSPACE = 'demo';
  assert.deepEqual(signinOptions(env), { providers: [] });
});

test('a sign-in state is bound to the starting browser and used once', async (t) => {
  const { env } = configured(t);
  const start = await beginSignin(new Request(origin), env, 'google');
  const state = new URL(start.data.url).searchParams.get('state')!;
  assert.match(start.cookies[0]!, /^manspick_oauth=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Lax/);
  const other = requestWith(new Map([['manspick_oauth', 'f'.repeat(64)]]));
  await assert.rejects(finishSignin(other, env, 'google', state, 'code'), {
    code: 'INVALID_SOCIAL_STATE',
  });
  const jar = cookieJar(start.cookies);
  await assert.rejects(finishSignin(requestWith(jar), env, 'kakao', state, 'code'), {
    code: 'INVALID_SOCIAL_STATE',
  });
  const result = await finishSignin(requestWith(jar), env, 'google', state, 'code');
  assert.deepEqual(result.data, { status: 'verify-phone' });
  await assert.rejects(finishSignin(requestWith(jar), env, 'google', state, 'code'), {
    code: 'INVALID_SOCIAL_STATE',
  });
});

test('social accounts with an ordered phone join that booking after the phone confirms a code', async (t) => {
  const { db, env } = configured(t);
  const { result, jar } = await signIn(env);
  assert.deepEqual(result.data, { status: 'verify-phone' });
  assert.ok(jar.get('manspick_signup'));

  await assert.rejects(verifySignupCode(requestWith(jar), env, signupInput('000000')), {
    code: 'INVALID_CODE',
  });

  const sent = await sendSignupCode(requestWith(jar), env, '010-0000-1001');
  assert.match(sent.developmentCode ?? '', /^\d{6}$/);
  const wrong = sent.developmentCode === '123456' ? '654321' : '123456';
  await assert.rejects(verifySignupCode(requestWith(jar), env, signupInput(wrong)), {
    code: 'INVALID_CODE',
  });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM customer_social_accounts').get()?.n, 0);

  const verified = await verifySignupCode(
    requestWith(jar),
    env,
    signupInput(sent.developmentCode!, { name: '다른이름', marketingConsent: true }),
  );
  assert.equal(verified.data.shootId, 'demo-payment');
  assert.equal(verified.data.actor.kind, 'customer');
  assert.equal(verified.data.actor.customerId, 'demo-customer-1');
  // 주문으로 있던 고객의 이름은 바꾸지 않고 동의 기록만 남깁니다.
  const member = db
    .prepare(
      "SELECT name,member_terms_agreed_at,marketing_consent,marketing_consent_at FROM customers WHERE id='demo-customer-1'",
    )
    .get()!;
  assert.notEqual(member.name, '다른이름');
  assert.ok(member.member_terms_agreed_at);
  assert.equal(member.marketing_consent, 1);
  assert.ok(member.marketing_consent_at);
  cookieJar(verified.cookies, jar);
  assert.equal(jar.get('manspick_signup'), undefined);
  const token = jar.get('manspick_customer')!;
  assert.equal(
    db.prepare('SELECT social_verified FROM sessions WHERE token_hash=?').get(await hash(token))
      ?.social_verified,
    1,
  );
  assert.deepEqual(
    {
      ...db
        .prepare('SELECT customer_id,provider,provider_subject FROM customer_social_accounts')
        .get(),
    },
    { customer_id: 'demo-customer-1', provider: 'google', provider_subject: 'google-subject-1' },
  );
  assert.equal(
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM analytics_events WHERE event_name='signup' AND booking_id=?",
      )
      .get('demo-payment')?.n,
    1,
  );
  // 가입 대기는 한 번만 사용할 수 있습니다.
  await assert.rejects(
    verifySignupCode(requestWith(jar), env, signupInput(sent.developmentCode!)),
    {
      code: 'SIGNUP_EXPIRED',
    },
  );

  const again = await signIn(env);
  assert.equal(again.result.data.status, 'signed-in');
  assert.ok(again.jar.get('manspick_customer'));
  assert.equal(
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM analytics_events WHERE event_name='login' AND booking_id=?",
      )
      .get('demo-payment')?.n,
    1,
  );
});

test('a phone already joined with another social account cannot be taken over', async (t) => {
  const { env, profile } = configured(t);
  const first = await signIn(env);
  await join(env, first.jar, '01000001001');

  profile.current = '424242';
  const second = await signIn(env, 'kakao');
  assert.deepEqual(second.result.data, { status: 'verify-phone' });
  const next = (await sendSignupCode(requestWith(second.jar), env, '01000001001')).developmentCode!;
  await assert.rejects(verifySignupCode(requestWith(second.jar), env, signupInput(next)), {
    code: 'ALREADY_REGISTERED',
    message: /구글 계정으로 가입/,
  });
});

test('repeated wrong codes end the signup and sends are capped', async (t) => {
  const { env } = configured(t);
  const { jar } = await signIn(env);
  const { developmentCode } = await sendSignupCode(requestWith(jar), env, '01000001001');
  const wrong = developmentCode === '111111' ? '222222' : '111111';
  for (let attempt = 1; attempt < 5; attempt += 1)
    await assert.rejects(verifySignupCode(requestWith(jar), env, signupInput(wrong)), {
      code: 'INVALID_CODE',
    });
  await assert.rejects(verifySignupCode(requestWith(jar), env, signupInput(wrong)), {
    code: 'SIGNUP_LOCKED',
  });
  await assert.rejects(verifySignupCode(requestWith(jar), env, signupInput(developmentCode!)), {
    code: 'SIGNUP_EXPIRED',
  });

  const fresh = await signIn(env);
  for (let send = 0; send < 5; send += 1)
    await sendSignupCode(requestWith(fresh.jar), env, '01000001002');
  await assert.rejects(sendSignupCode(requestWith(fresh.jar), env, '01000001002'), {
    code: 'TOO_MANY_CODES',
  });
});

test('outside local demos a code is sent only when the signup template is configured', async (t) => {
  const { env } = configured(t);
  const { jar } = await signIn(env);
  env.LOCAL_DEMO = 'false';
  await assert.rejects(sendSignupCode(requestWith(jar), env, '01000001001'), {
    code: 'VERIFICATION_UNAVAILABLE',
  });
});

test('a phone without any order becomes a member account that sees no booking', async (t) => {
  const { db, env } = configured(t);
  const { jar } = await signIn(env);
  const verified = await join(env, jar, '010-5555-0101', { name: ' 김회원 ' });
  assert.equal(verified.data.shootId, undefined);
  const customerId = verified.data.actor.customerId!;
  assert.ok(customerId);
  assert.deepEqual(
    {
      ...db
        .prepare('SELECT name,phone,marketing_consent FROM customers WHERE id=?')
        .get(customerId),
    },
    { name: '김회원', phone: '01055550101', marketing_consent: 0 },
  );
  assert.equal(
    db
      .prepare('SELECT shoot_id,customer_id FROM sessions WHERE token_hash=?')
      .get(await hash(jar.get('manspick_customer')!))?.customer_id,
    customerId,
  );

  // 계정 세션은 고객으로 인식되지만 어떤 촬영 예약도 볼 수 없습니다.
  const actor = await actorOf(env, jar);
  assert.deepEqual(
    { ...actor },
    { kind: 'customer', id: customerId, customerId, name: '김회원', role: 'customer' },
  );
  assert.deepEqual(scope(actor), { sql: '0=1', values: [] });
  assert.deepEqual((await accountBooking(requestWith(jar), env, actor)).data, { shootId: null });

  // 다음 로그인도 예약 없이 같은 회원 계정으로 열립니다.
  const again = await signIn(env);
  assert.equal(again.result.data.status, 'signed-in');
  assert.equal((await actorOf(env, again.jar)).customerId, customerId);

  // 결제로 예약이 생기면 계정 세션을 예약 세션으로 바꿉니다.
  db.prepare("UPDATE shoots SET customer_id=? WHERE id='demo-payment'").run(customerId);
  const upgraded = await accountBooking(requestWith(again.jar), env, await actorOf(env, again.jar));
  assert.deepEqual(upgraded.data, { shootId: 'demo-payment' });
  const previous = await hash(again.jar.get('manspick_customer')!);
  cookieJar(upgraded.cookies, again.jar);
  assert.equal(db.prepare('SELECT 1 FROM sessions WHERE token_hash=?').get(previous), undefined);
  const booked = await actorOf(env, again.jar);
  assert.equal(booked.shootId, 'demo-payment');
  assert.equal(booked.customerId, customerId);
});

test('signup requires both agreements and a name before checking the code', async (t) => {
  const { env } = configured(t);
  const { jar } = await signIn(env);
  const { developmentCode } = await sendSignupCode(requestWith(jar), env, '01055550102');
  await assert.rejects(
    verifySignupCode(
      requestWith(jar),
      env,
      signupInput(developmentCode!, { termsConsent: false as true }),
    ),
    { code: 'CONSENT_REQUIRED' },
  );
  await assert.rejects(
    verifySignupCode(requestWith(jar), env, signupInput(developmentCode!, { name: '   ' })),
    { code: 'INVALID_NAME' },
  );
  // 동의 누락은 인증번호 실패로 세지 않아 같은 번호로 바로 가입할 수 있습니다.
  const verified = await verifySignupCode(requestWith(jar), env, signupInput(developmentCode!));
  assert.ok(verified.data.actor.customerId);
});

test('naver sign-in sends its state to the token request and reads the nested profile id', async (t) => {
  const { db, env, tokenBodies } = configured(t, 'naver-subject-1');
  const start = await beginSignin(new Request(origin), env, 'naver');
  const url = new URL(start.data.url);
  assert.equal(url.origin + url.pathname, 'https://nid.naver.com/oauth2.0/authorize');
  assert.equal(url.searchParams.get('scope'), null);
  const state = url.searchParams.get('state')!;
  const jar = cookieJar(start.cookies);
  const result = await finishSignin(requestWith(jar), env, 'naver', state, 'code');
  assert.deepEqual(result.data, { status: 'verify-phone' });
  assert.equal(tokenBodies.at(-1)?.get('state'), state);
  cookieJar(result.cookies, jar);
  await join(env, jar, '01055550103');
  assert.deepEqual(
    {
      ...db
        .prepare(
          "SELECT provider,provider_subject FROM customer_social_accounts WHERE provider='naver'",
        )
        .get(),
    },
    { provider: 'naver', provider_subject: 'naver-subject-1' },
  );
});

// 이메일 회원가입을 시작해 같은 브라우저의 쿠키로 휴대전화 확인까지 마칩니다.
async function joinByEmail(
  env: ReturnType<typeof setup>['env'],
  phone: string,
  email = 'Member@Example.com',
  password = 'secret123',
) {
  const start = await beginEmailSignup(new Request(origin), env);
  const jar = cookieJar(start.cookies);
  const { developmentCode } = await sendSignupCode(requestWith(jar), env, phone);
  const verified = await verifySignupCode(requestWith(jar), env, {
    ...signupInput(developmentCode!),
    email,
    password,
  });
  cookieJar(verified.cookies, jar);
  return { verified, jar };
}

test('email members join with a confirmed phone and sign in with their password', async (t) => {
  const { db, env } = configured(t);
  const { verified } = await joinByEmail(env, '010-5555-0202');
  const customerId = verified.data.actor.customerId!;
  const stored = db
    .prepare('SELECT email,password_hash FROM customer_credentials WHERE customer_id=?')
    .get(customerId) as { email: string; password_hash: string };
  assert.equal(stored.email, 'member@example.com');
  assert.match(stored.password_hash, /^pbkdf2-sha512\$100000\$/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM customer_signups').get()?.n, 0);

  const login = await emailLogin(new Request(origin), env, ' MEMBER@example.com ', 'secret123');
  assert.equal(login.data.status, 'signed-in');
  const jar = cookieJar(login.cookies);
  const actor = await actorOf(env, jar);
  assert.equal(actor.customerId, customerId);
  assert.equal(actor.shootId, undefined);

  // 틀린 비밀번호와 없는 이메일은 같은 오류로 답합니다.
  for (const [email, password] of [
    ['member@example.com', 'wrong1234'],
    ['nobody@example.com', 'secret123'],
  ])
    await assert.rejects(emailLogin(new Request(origin), env, email, password), {
      code: 'INVALID_LOGIN',
    });
});

test('email signup checks the address and password before counting a code attempt', async (t) => {
  const { db, env } = configured(t);
  const start = await beginEmailSignup(new Request(origin), env);
  const jar = cookieJar(start.cookies);
  const code = (await sendSignupCode(requestWith(jar), env, '01055550303')).developmentCode!;
  await assert.rejects(
    verifySignupCode(requestWith(jar), env, {
      ...signupInput(code),
      email: 'not-an-email',
      password: 'secret123',
    }),
    { code: 'INVALID_EMAIL' },
  );
  for (const password of ['short1', 'lettersonly', '12345678'])
    await assert.rejects(
      verifySignupCode(requestWith(jar), env, {
        ...signupInput(code),
        email: 'ok@example.com',
        password,
      }),
      { code: 'WEAK_PASSWORD' },
    );
  assert.equal(db.prepare('SELECT failures FROM customer_signups').get()?.failures, 0);
});

test('one phone joins with only one method and an email is used once', async (t) => {
  const { env } = configured(t);
  await joinByEmail(env, '01055550404', 'first@example.com');

  // 이메일로 가입한 번호는 소셜 가입으로 다시 가입할 수 없습니다.
  const social = await signIn(env);
  const code = (await sendSignupCode(requestWith(social.jar), env, '01055550404')).developmentCode!;
  await assert.rejects(verifySignupCode(requestWith(social.jar), env, signupInput(code)), {
    code: 'ALREADY_REGISTERED',
    message: /이메일로 가입/,
  });

  // 소셜로 가입한 번호는 이메일로 다시 가입할 수 없습니다.
  const google = await signIn(env);
  await join(env, google.jar, '01055550505');
  await assert.rejects(joinByEmail(env, '01055550505', 'second@example.com'), {
    code: 'ALREADY_REGISTERED',
    message: /구글 계정으로 가입/,
  });

  // 같은 이메일은 다른 번호로도 다시 쓸 수 없습니다.
  await assert.rejects(joinByEmail(env, '01055550606', 'FIRST@example.com'), {
    code: 'EMAIL_TAKEN',
  });
});

test('email login attempts are limited per address', async (t) => {
  const { env } = configured(t);
  await joinByEmail(env, '01055550707', 'limit@example.com');
  for (let attempt = 0; attempt < 10; attempt += 1)
    await assert.rejects(
      emailLogin(
        new Request(origin, { headers: { 'CF-Connecting-IP': `10.0.0.${attempt}` } }),
        env,
        'limit@example.com',
        'wrong1234',
      ),
      { code: 'INVALID_LOGIN' },
    );
  await assert.rejects(
    emailLogin(
      new Request(origin, { headers: { 'CF-Connecting-IP': '10.0.1.1' } }),
      env,
      'limit@example.com',
      'secret123',
    ),
    { code: 'RATE_LIMITED' },
  );
});
