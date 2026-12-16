// 운영 고객 앱의 체험 세션은 운영 API의 지정된 두 가상 촬영에만 연결합니다.
import type { SessionDTO } from '@manspick/contracts';
import { proxyRequest } from '@manspick/web/proxy';

const productionOrigin = 'https://manspick-user.manspick.workers.dev';
const demoCookie = '__Host-manspick_demo';
const sessionCookie = 'manspick_customer';
const loginPath = '/api/auth/customer/demo';
const fixtureIds = { '1001': 'demo-page-survey', '1002': 'demo-page-prep' } as const;
const tokenPattern = /^[a-f0-9]{64}$/;
const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};

function error(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status, headers: privateHeaders });
}

function cookie(name: string, value: string) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict${value ? '' : '; Max-Age=0'}`;
}

function clearDemo(response: Response) {
  const outgoing = new Response(response.body, response);
  outgoing.headers.append('Set-Cookie', cookie(demoCookie, ''));
  return outgoing;
}

function expired() {
  return clearDemo(error(401, 'UNAUTHENTICATED', '테스트 계정으로 다시 로그인해주세요.'));
}

function forbidden() {
  return error(403, 'FORBIDDEN', '이 테스트 계정에서 사용할 수 없는 경로입니다.');
}

// 로그인과 사진 업로드의 본문을 읽을 때 길이 헤더가 없는 요청도 제한합니다.
function boundedBody(request: Request, limit: number) {
  let size = 0;
  const checked = request.body?.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > limit) throw new RangeError();
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(checked, { headers: request.headers });
}

function passthrough(response: Response) {
  if (response.status >= 300 && response.status < 400)
    return error(502, 'DEMO_UNAVAILABLE', '테스트 서버 응답을 확인할 수 없습니다.');
  const headers = new Headers(privateHeaders);
  for (const name of ['Content-Type', 'Content-Disposition', 'Content-Security-Policy']) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(response.body, { status: response.status, headers });
}

async function verifiedFixture(response: Response) {
  const json: { data?: SessionDTO } = await response.json();
  const session = json.data;
  if (
    !session?.shootId ||
    !Object.values<string>(fixtureIds).includes(session.shootId) ||
    session.actor?.kind !== 'customer' ||
    session.actor.id !== session.shootId ||
    session.actor.shootId !== session.shootId
  )
    return null;
  return session;
}

function demoFetch(send: typeof fetch, path: string, token?: string, request?: Request) {
  const headers = new Headers({ Origin: productionOrigin });
  if (token) headers.set('Cookie', `${sessionCookie}=${token}`);
  const body = request?.body;
  if (body) {
    for (const name of ['Content-Type', 'Idempotency-Key']) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
  }
  const init: RequestInit & { duplex?: 'half' } = {
    method: request?.method ?? 'GET',
    headers,
    ...(body && { body, duplex: 'half' }),
    redirect: 'manual',
    credentials: 'omit',
    cache: 'no-store',
  };
  return send(productionOrigin + path, init);
}

async function login(request: Request, send: typeof fetch) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json'))
    return error(400, 'INVALID_ACCOUNT', '테스트 계정을 선택해주세요.');
  const body = await boundedBody(request, 256)
    .json<{ last4?: unknown }>()
    .catch(() => null);
  const last4 = body?.last4;
  if (last4 !== '1001' && last4 !== '1002')
    return error(400, 'INVALID_ACCOUNT', '테스트 계정을 선택해주세요.');
  const response = await demoFetch(
    send,
    loginPath,
    undefined,
    new Request(productionOrigin, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ last4 }),
    }),
  );
  if (!response.ok) return passthrough(response);
  const session = await verifiedFixture(response);
  const value = response.headers
    .getSetCookie()
    .find((entry) => entry.startsWith(sessionCookie + '='));
  const token = value?.split(';', 1)[0]?.slice(sessionCookie.length + 1);
  if (!session || session.shootId !== fixtureIds[last4] || !token || !tokenPattern.test(token))
    return error(502, 'DEMO_UNAVAILABLE', '테스트 계정을 확인할 수 없습니다.');
  const result = Response.json({ data: session }, { headers: privateHeaders });
  result.headers.append('Set-Cookie', cookie(demoCookie, token));
  result.headers.append('Set-Cookie', cookie(sessionCookie, ''));
  return result;
}

async function upload(request: Request, send: typeof fetch, token: string, id: string) {
  const form = await boundedBody(request, 10 * 1024 * 1024 + 512 * 1024)
    .formData()
    .catch(() => null);
  if (!form || form.get('shootId') !== id) return forbidden();
  const kind = form.get('kind');
  const file = form.get('file');
  if ((kind !== 'survey' && kind !== 'outfit') || !file || typeof file === 'string')
    return error(400, 'INVALID_FILE', '올릴 사진을 확인해주세요.');
  const data = new FormData();
  data.set('shootId', id);
  data.set('kind', kind);
  data.set('file', file);
  const headers = new Headers();
  const key = request.headers.get('Idempotency-Key');
  if (key) headers.set('Idempotency-Key', key);
  return demoFetch(
    send,
    '/api/uploads',
    token,
    new Request(productionOrigin, { method: 'POST', body: data, headers }),
  );
}

function fixturePath(url: URL, method: string, id: string) {
  if (method === 'GET' && url.pathname === '/api/uploads') {
    if (url.searchParams.size === 1 && url.searchParams.get('shootId') === id)
      return '/api/uploads?shootId=' + id;
    return null;
  }
  if (url.search) return null;
  const route = method + ' ' + url.pathname;
  if (
    [
      `GET /api/bookings/${id}/overview`,
      `GET /api/bookings/${id}/survey`,
      `PUT /api/bookings/${id}/survey`,
      `POST /api/bookings/${id}/survey/submit`,
      `GET /api/bookings/${id}/time-options/availability`,
      `PUT /api/bookings/${id}/time-options`,
      `GET /api/shoots/${id}`,
      `POST /api/shoots/${id}/actions`,
      'POST /api/uploads',
    ].includes(route) ||
    /^GET \/api\/uploads\/[a-zA-Z0-9_-]{1,128}\/blob$/.test(route)
  )
    return url.pathname;
  return null;
}

// 주문·상품·기존 개인 링크의 로그인은 운영 API에 남깁니다.
const publicProductionRoutes = new Set([
  'GET /api/catalog',
  'GET /api/availability',
  'GET /api/calendar',
  'GET /api/health',
  'POST /api/bookings',
  'POST /api/start',
  'POST /api/analytics/events',
  'GET /api/auth/customer/signin',
  'POST /api/auth/customer/signin/kakao/start',
  'POST /api/auth/customer/signin/naver/start',
  'POST /api/auth/customer/signin/google/start',
  'POST /api/auth/customer/signup/email',
  'POST /api/auth/customer/signup/code',
]);
// 실제 고객 세션을 발급하는 경로는 성공하면 체험 쿠키를 지웁니다.
const productionLoginRoutes = new Set([
  'POST /api/auth/customer',
  'POST /api/auth/customer/resume',
  'POST /api/auth/customer/signin/kakao/finish',
  'POST /api/auth/customer/signin/naver/finish',
  'POST /api/auth/customer/signin/google/finish',
  'POST /api/auth/customer/signup/verify',
  'POST /api/auth/customer/login',
]);

export async function customerApiRequest(
  request: Request,
  enabled: boolean,
  production = (req: Request) => proxyRequest(req, 'user'),
  send: typeof fetch = (url, init) =>
    proxyRequest(new Request(url, init), 'user', { customerFixture: true }),
): Promise<Response> {
  const url = new URL(request.url);
  if (url.origin !== productionOrigin) return production(request);
  const cookies = (request.headers.get('Cookie') ?? '').split(';').map((part) => part.trim());
  const entry = cookies.find((part) => part.startsWith(demoCookie + '='));
  const route = request.method + ' ' + url.pathname;
  const signingIn = url.pathname === loginPath;
  if (signingIn && !enabled) return error(404, 'NOT_FOUND', '요청한 경로를 찾을 수 없습니다.');
  if (!entry && !signingIn) return production(request);
  if (publicProductionRoutes.has(route) || productionLoginRoutes.has(route)) {
    const headers = new Headers(request.headers);
    headers.delete('Cookie');
    const remaining = cookies.filter((part) => part && !part.startsWith(demoCookie + '='));
    if (remaining.length) headers.set('Cookie', remaining.join('; '));
    const response = await production(new Request(request, { headers }));
    return productionLoginRoutes.has(route) && response.ok ? clearDemo(response) : response;
  }
  const origin = request.headers.get('Origin');
  const site = request.headers.get('Sec-Fetch-Site');
  if (
    (origin !== null && origin !== productionOrigin) ||
    (request.method !== 'GET' && origin !== productionOrigin) ||
    (site && site !== 'same-origin' && site !== 'none')
  )
    return error(403, 'FORBIDDEN', '이 주소에서는 테스트 계정을 사용할 수 없습니다.');
  if (!enabled) return expired();
  try {
    if (signingIn) {
      if (route !== 'POST ' + loginPath || url.search)
        return error(404, 'NOT_FOUND', '요청한 경로를 찾을 수 없습니다.');
      return await login(request, send);
    }
    const token = entry?.slice(demoCookie.length + 1);
    if (!token || !tokenPattern.test(token)) return expired();
    const check = await demoFetch(send, '/api/session', token);
    if (!check.ok) return check.status === 401 ? expired() : passthrough(check);
    const session = await verifiedFixture(check);
    if (!session?.shootId) return expired();
    if (route === 'POST /api/auth/logout' && !url.search) {
      const response = await demoFetch(
        send,
        '/api/auth/logout',
        token,
        new Request(productionOrigin, { method: 'POST' }),
      );
      return clearDemo(passthrough(response));
    }
    if (route === 'GET /api/session' && !url.search)
      return Response.json({ data: session }, { headers: privateHeaders });
    const path = fixturePath(url, request.method, session.shootId);
    if (!path) return forbidden();
    if (path.endsWith('/blob')) {
      const list = await demoFetch(send, '/api/uploads?shootId=' + session.shootId, token);
      if (!list.ok) return list.status === 401 ? expired() : passthrough(list);
      const { data } = await list.json<{ data: { items: { id: string; shootId: string }[] } }>();
      if (
        !data.items.some(
          (item) =>
            item.shootId === session.shootId && path === '/api/uploads/' + item.id + '/blob',
        )
      )
        return forbidden();
    }
    const response =
      route === 'POST /api/uploads'
        ? await upload(request, send, token, session.shootId)
        : await demoFetch(send, path, token, request);
    return response.status === 401 ? expired() : passthrough(response);
  } catch {
    return error(
      503,
      'DEMO_UNAVAILABLE',
      '테스트 서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.',
    );
  }
}
