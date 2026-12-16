// 카카오·네이버·구글 설정과 계정 확인을 제공하고, 고객이 확인한 예약과 같은 브라우저 세션에서만 소셜 계정을 연결합니다.
import { DomainError } from '@manspick/domain';
import type { Actor, CustomerSocialProvider } from '@manspick/contracts';
import { batch, first, statement } from '../database/statements.ts';
import { appOrigin, localDemo } from '../runtime/env.ts';
import type { Env } from '../runtime/env.ts';
import { hash, id, randomToken } from './crypto.ts';
import { customer } from './permissions.ts';

function providers(env: Env) {
  return {
    google: {
      client: env.GOOGLE_CLIENT_ID,
      secret: env.GOOGLE_CLIENT_SECRET,
      authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
      token: 'https://oauth2.googleapis.com/token',
      profile: 'https://openidconnect.googleapis.com/v1/userinfo',
    },
    kakao: {
      client: env.KAKAO_CLIENT_ID,
      secret: env.KAKAO_CLIENT_SECRET,
      authorize: 'https://kauth.kakao.com/oauth/authorize',
      token: 'https://kauth.kakao.com/oauth/token',
      profile: 'https://kapi.kakao.com/v2/user/me',
    },
    naver: {
      client: env.NAVER_CLIENT_ID,
      secret: env.NAVER_CLIENT_SECRET,
      authorize: 'https://nid.naver.com/oauth2.0/authorize',
      token: 'https://nid.naver.com/oauth2.0/token',
      profile: 'https://openapi.naver.com/v1/nid/me',
    },
  };
}

export const providerNames = { kakao: '카카오', naver: '네이버', google: '구글' } as const;

export function isProvider(provider: string): provider is CustomerSocialProvider {
  return Object.hasOwn(providerNames, provider);
}

export function enabledProviders(env: Env) {
  return (['kakao', 'naver', 'google'] as const).filter((key) => {
    const config = providers(env)[key];
    return config.client && config.secret;
  });
}

export function configuration(env: Env, request: Request, provider: string) {
  if (!isProvider(provider))
    throw new DomainError('UNKNOWN_PROVIDER', '로그인 방식을 확인해주세요.');
  const config = providers(env)[provider];
  const local = localDemo(request, env);
  const origin = appOrigin(
    env.CUSTOMER_APP_ORIGIN ?? (local ? 'http://localhost:3001' : undefined),
    local,
  );
  if (!config.client || !config.secret || !origin)
    throw new DomainError('SOCIAL_UNAVAILABLE', '이 로그인 방식은 아직 연결되지 않았습니다.', 503);
  return {
    ...config,
    client: config.client,
    secret: config.secret,
    redirect: origin + '/social/' + provider,
  };
}

export function socialFailure() {
  return new DomainError('SOCIAL_FAILED', '로그인 제공자에서 계정을 확인하지 못했습니다.', 401);
}

// 제공자 인증 화면 주소를 만듭니다. 구글은 계정 번호만 받는 openid 범위를 요청합니다.
export function authorizeUrl(
  config: ReturnType<typeof configuration>,
  provider: string,
  state: string,
) {
  const url = new URL(config.authorize);
  url.search = new URLSearchParams({
    client_id: config.client,
    redirect_uri: config.redirect,
    response_type: 'code',
    state,
    ...(provider === 'google' ? { scope: 'openid' } : {}),
  }).toString();
  return url.href;
}

type Profile = { sub?: unknown; id?: unknown; resultcode?: unknown; response?: { id?: unknown } };

// 제공자마다 다른 응답에서 변하지 않는 계정 번호를 꺼냅니다.
function subjectOf(provider: string, profile: Profile) {
  if (provider === 'google') return profile.sub;
  if (provider === 'naver') return profile.resultcode === '00' ? profile.response?.id : undefined;
  return Number.isSafeInteger(profile.id) ? String(profile.id) : undefined;
}

// 제공자의 일회용 코드를 토큰으로 바꾸고 제공자 안에서 변하지 않는 계정 번호를 확인합니다.
// 네이버는 토큰 요청에도 인증을 시작할 때 보낸 state를 함께 보내야 합니다.
export async function providerSubject(
  config: ReturnType<typeof configuration>,
  provider: string,
  code: string,
  state: string,
) {
  const token = await fetch(config.token, {
    method: 'POST',
    redirect: 'error',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: config.client,
      client_secret: config.secret,
      redirect_uri: config.redirect,
      code,
      ...(provider === 'naver' ? { state } : {}),
    }),
  });
  if (!token.ok) throw socialFailure();
  const { access_token: access } = await token.json<{ access_token?: string }>();
  if (typeof access !== 'string' || !access) throw socialFailure();
  const response = await fetch(config.profile, {
    headers: { Authorization: 'Bearer ' + access },
    redirect: 'error',
  });
  if (!response.ok) throw socialFailure();
  const subject = subjectOf(provider, await response.json<Profile>());
  if (typeof subject !== 'string' || !subject) throw socialFailure();
  return subject;
}

export async function customerSessionHash(request: Request) {
  const token = /(?:^|;\s*)manspick_customer=([a-f0-9]{64})(?:;|$)/.exec(
    request.headers.get('Cookie') ?? '',
  )?.[1];
  if (!token) throw new DomainError('UNAUTHENTICATED', '예약 링크에서 다시 로그인해주세요.', 401);
  return hash(token);
}

export async function socialOptions(request: Request, env: Env, actor: Actor) {
  customer(actor);
  if (env.STAFF_WORKSPACE === 'demo') return { providers: [], verified: false };
  const current = await first<{ social_verified: number }>(
    env,
    'SELECT social_verified FROM sessions WHERE token_hash=?',
    await customerSessionHash(request),
  );
  return { providers: enabledProviders(env), verified: current?.social_verified === 1 };
}

export async function beginSocial(request: Request, env: Env, actor: Actor, provider: string) {
  customer(actor);
  const config = configuration(env, request, provider);
  const state = randomToken();
  await batch(env, [
    statement(
      env,
      'DELETE FROM customer_auth_states WHERE expires_at<=?',
      new Date().toISOString(),
    ),
    statement(
      env,
      'INSERT INTO customer_auth_states(state_hash,session_hash,booking_id,provider,expires_at) VALUES(?,?,?,?,?)',
      await hash(state),
      await customerSessionHash(request),
      actor.id,
      provider,
      new Date(Date.now() + 600000).toISOString(),
    ),
  ]);
  return { url: authorizeUrl(config, provider, state) };
}

export async function finishSocial(
  request: Request,
  env: Env,
  actor: Actor,
  provider: string,
  state: string,
  code: string,
) {
  customer(actor);
  const config = configuration(env, request, provider);
  const session = await customerSessionHash(request);
  const consumed = await statement(
    env,
    'DELETE FROM customer_auth_states WHERE state_hash=? AND session_hash=? AND provider=? AND booking_id=? AND expires_at>?',
    await hash(state),
    session,
    provider,
    actor.id,
    new Date().toISOString(),
  ).run();
  if (!consumed.meta.changes)
    throw new DomainError(
      'INVALID_SOCIAL_STATE',
      '로그인 요청이 만료되었습니다. 다시 시도해주세요.',
      403,
    );

  const subject = await providerSubject(config, provider, code, state);
  const account = await first<{ customer_id: string }>(
    env,
    'SELECT COALESCE((SELECT customer_id FROM customer_social_accounts WHERE provider=? AND provider_subject=?),s.customer_id) AS customer_id FROM shoots s WHERE s.id=?',
    provider,
    subject,
    actor.id,
  );
  if (!account) throw socialFailure();
  const guard = id();
  await batch(env, [
    statement(
      env,
      'INSERT INTO mutation_guards(id,ok) SELECT ?,EXISTS(SELECT 1 FROM orders o JOIN bookings b ON b.order_id=o.id WHERE b.id=? AND (o.customer_id IS NULL OR o.customer_id=?))',
      guard + '-order',
      actor.id,
      account.customer_id,
    ),
    statement(
      env,
      `INSERT INTO mutation_guards(id,ok) SELECT ?,NOT EXISTS(SELECT 1 FROM customer_social_accounts WHERE customer_id=? AND (provider!=? OR provider_subject!=?)) AND NOT EXISTS(SELECT 1 FROM customer_social_accounts WHERE provider=? AND provider_subject=? AND customer_id!=?)`,
      guard,
      account.customer_id,
      provider,
      subject,
      provider,
      subject,
      account.customer_id,
    ),
    statement(
      env,
      `INSERT INTO analytics_events(id,event_name,booking_id) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM customer_social_accounts WHERE provider=? AND provider_subject=?) THEN 'login' ELSE 'signup' END,?`,
      id(),
      provider,
      subject,
      actor.id,
    ),
    statement(
      env,
      `INSERT INTO customer_social_accounts(id,customer_id,provider,provider_subject) VALUES(?,?,?,?) ON CONFLICT(provider,provider_subject) DO UPDATE SET last_login_at=CURRENT_TIMESTAMP`,
      id(),
      account.customer_id,
      provider,
      subject,
    ),
    statement(
      env,
      'UPDATE sessions SET social_verified=1 WHERE token_hash=? AND shoot_id=?',
      session,
      actor.id,
    ),
    statement(
      env,
      "UPDATE orders SET customer_id=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=(SELECT order_id FROM bookings WHERE id=?)",
      account.customer_id,
      actor.id,
    ),
    statement(env, 'DELETE FROM mutation_guards WHERE id=?', guard + '-order'),
    statement(env, 'DELETE FROM mutation_guards WHERE id=?', guard),
  ]);
  return { verified: true };
}
