// 공통 로그인의 소셜 가입이 휴대전화 확인 후에만 예약에 연결되고, 다음부터 같은 계정으로 로그인되는지 확인합니다.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { setup } from './helpers/booking-db.ts';
import {
  beginSignin,
  finishSignin,
  sendSignupCode,
  signinOptions,
  verifySignupCode,
} from '../apps/server/src/security/customer-signup.ts';
import { hash } from '../apps/server/src/security/crypto.ts';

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

function configured(t: TestContext, subject = 'google-subject-1') {
  const context = setup();
  context.env.GOOGLE_CLIENT_ID = 'test-client';
  context.env.GOOGLE_CLIENT_SECRET = 'test-secret';
  context.env.KAKAO_CLIENT_ID = 'kakao-client';
  context.env.KAKAO_CLIENT_SECRET = 'kakao-secret';
  const profile = { current: subject };
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    Response.json(
      url.includes('userinfo')
        ? { sub: profile.current }
        : url.includes('kapi.kakao.com')
          ? { id: Number(profile.current) }
          : { access_token: 'test-access' },
    ),
  );
  return { ...context, profile };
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

test('new social accounts join a booking only after the ordered phone confirms a code', async (t) => {
  const { db, env } = configured(t);
  const { result, jar } = await signIn(env);
  assert.deepEqual(result.data, { status: 'verify-phone' });
  assert.ok(jar.get('manspick_signup'));

  await assert.rejects(verifySignupCode(requestWith(jar), env, '000000'), { code: 'INVALID_CODE' });

  // 주문하지 않은 번호도 같은 응답을 받지만 맞출 수 있는 인증번호가 만들어지지 않습니다.
  const unknown = await sendSignupCode(requestWith(jar), env, '010-9999-0000');
  assert.equal(unknown.sent, true);
  assert.equal(unknown.developmentCode, undefined);

  const sent = await sendSignupCode(requestWith(jar), env, '010-0000-1001');
  assert.match(sent.developmentCode ?? '', /^\d{6}$/);
  const wrong = sent.developmentCode === '123456' ? '654321' : '123456';
  await assert.rejects(verifySignupCode(requestWith(jar), env, wrong), { code: 'INVALID_CODE' });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM customer_social_accounts').get()?.n, 0);

  const verified = await verifySignupCode(requestWith(jar), env, sent.developmentCode!);
  assert.equal(verified.data.shootId, 'demo-payment');
  assert.equal(verified.data.actor.kind, 'customer');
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
  await assert.rejects(verifySignupCode(requestWith(jar), env, sent.developmentCode!), {
    code: 'SIGNUP_EXPIRED',
  });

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
  const code = (await sendSignupCode(requestWith(first.jar), env, '01000001001')).developmentCode!;
  await verifySignupCode(requestWith(first.jar), env, code);

  profile.current = '424242';
  const second = await signIn(env, 'kakao');
  assert.deepEqual(second.result.data, { status: 'verify-phone' });
  const next = (await sendSignupCode(requestWith(second.jar), env, '01000001001')).developmentCode!;
  await assert.rejects(verifySignupCode(requestWith(second.jar), env, next), {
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
    await assert.rejects(verifySignupCode(requestWith(jar), env, wrong), { code: 'INVALID_CODE' });
  await assert.rejects(verifySignupCode(requestWith(jar), env, wrong), { code: 'SIGNUP_LOCKED' });
  await assert.rejects(verifySignupCode(requestWith(jar), env, developmentCode!), {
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
