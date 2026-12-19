// 운영 API에서 체험 로그인의 쿠키·예약·파일이 지정된 가상 고객에게만 연결되는지 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { customerApiRequest } from '../apps/frontend-customer-page/src/server/customer-demo-proxy';

const production = 'https://manspick-user.manspick.workers.dev';
const otherOrigin = 'https://other-customer.example';
const token = '3'.repeat(64);
const demo = '__Host-manspick_demo=' + token;
const real = 'manspick_customer=real-customer; manspick_staff=real-staff';
const id = 'demo-page-survey';
const session = (shootId: string) => ({
  data: {
    shootId,
    actor: { kind: 'customer', id: shootId, shootId, role: 'customer', name: '테스트' },
  },
});
const unexpected = async (): Promise<Response> => {
  throw Error('Unexpected production API call');
};

function request(path: string, options: RequestInit = {}) {
  return new Request(production + '/api/' + path, {
    ...options,
    headers: {
      Origin: production,
      Cookie: demo + '; ' + real,
      ...options.headers,
    },
  });
}

test('explicit production demo login creates only the isolated fixture session', async () => {
  for (const [last4, shootId] of [
    ['1001', id],
    ['1002', 'demo-page-prep'],
  ]) {
    const incoming = request('auth/customer/demo', {
      method: 'POST',
      headers: { Cookie: real, 'Content-Type': 'application/json', Authorization: 'sensitive' },
      body: JSON.stringify({ last4, unused: 'must not be sent' }),
    });
    const res = await customerApiRequest(incoming, true, unexpected, async (url, init) => {
      const out = new Request(url, init);
      assert.equal(out.url, production + '/api/auth/customer/demo');
      assert.equal(out.headers.get('origin'), production);
      assert.equal(out.headers.get('cookie'), null);
      assert.equal(out.headers.get('authorization'), null);
      assert.deepEqual(await out.json(), { last4 });
      return Response.json(session(shootId), {
        headers: { 'Set-Cookie': 'manspick_customer=' + token + '; Path=/; HttpOnly' },
      });
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), session(shootId));
    assert.deepEqual(res.headers.getSetCookie(), [
      demo + '; Path=/; HttpOnly; Secure; SameSite=Strict',
      'manspick_customer=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
    ]);
  }
});

test('production and non-production modes retain their own API, even with a demo cookie', async () => {
  for (const origin of [otherOrigin, 'http://localhost:3001']) {
    const req = new Request(origin + '/api/auth/customer/demo', { method: 'POST' });
    assert.equal(
      (
        await customerApiRequest(
          req,
          true,
          async (got) => {
            assert.equal(got, req);
            return new Response(null, { status: 204 });
          },
          unexpected,
        )
      ).status,
      204,
    );
  }
  const disabled = new Request(production + '/api/auth/customer/demo', { method: 'POST' });
  assert.equal((await customerApiRequest(disabled, false, unexpected, unexpected)).status, 404);
  for (const [path, method] of [
    ['catalog', 'GET'],
    ['bookings', 'POST'],
    ['auth/customer', 'POST'],
    ['auth/customer/signin', 'GET'],
    ['auth/customer/signin/kakao/start', 'POST'],
    ['auth/customer/signup/code', 'POST'],
    ['auth/customer/signin/naver/start', 'POST'],
    ['auth/customer/signup/email', 'POST'],
    ['auth/customer/signin/google/finish', 'POST'],
    ['auth/customer/signin/naver/finish', 'POST'],
    ['auth/customer/signup/verify', 'POST'],
    ['auth/customer/login', 'POST'],
  ]) {
    const res = await customerApiRequest(
      request(path, { method }),
      true,
      async (got) => {
        assert.equal(got.url, production + '/api/' + path);
        assert.equal(got.headers.get('cookie'), real);
        return Response.json({ data: {} });
      },
      unexpected,
    );
    assert.equal(res.status, 200);
    // 실제 고객 세션을 발급하는 경로만 성공 후 체험 쿠키를 지웁니다.
    assert.equal(
      res.headers.has('Set-Cookie'),
      [
        'auth/customer',
        'auth/customer/signin/google/finish',
        'auth/customer/signin/naver/finish',
        'auth/customer/signup/verify',
        'auth/customer/login',
      ].includes(path),
    );
  }
});

test('checks same origin and fixture ownership before forwarding session traffic', async () => {
  const expired = await customerApiRequest(
    request('session'),
    true,
    unexpected,
    async () => new Response(null, { status: 401 }),
  );
  assert.equal(expired.status, 401);
  assert.match(expired.headers.get('Set-Cookie')!, /Max-Age=0/);
  assert.equal(
    (
      await customerApiRequest(
        request('auth/customer/demo', {
          method: 'POST',
          headers: { Origin: 'https://unrelated.example' },
        }),
        true,
        unexpected,
        unexpected,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await customerApiRequest(
        request('session', { headers: { 'Sec-Fetch-Site': 'cross-site' } }),
        true,
        unexpected,
        unexpected,
      )
    ).status,
    403,
  );
  for (const path of [
    'bookings/demo-page-prep/overview',
    'staff/bookings',
    'uploads?shootId=other',
    'bookings/' + id + '/overview?unknown=1',
  ]) {
    const res = await customerApiRequest(request(path), true, unexpected, async (url, init) => {
      assert.equal(url, production + '/api/session');
      assert.equal(new Headers(init?.headers).get('cookie'), 'manspick_customer=' + token);
      return Response.json(session(id));
    });
    assert.equal(res.status, 403);
  }
  const wrongActor = await customerApiRequest(request('session'), true, unexpected, async () =>
    Response.json(session('non-fixture')),
  );
  assert.equal(wrongActor.status, 401);
});

test('authenticated survey updates and logout only carry the test customer cookie', async () => {
  const survey = '/api/bookings/' + id + '/survey';
  const data = { answers: {}, revision: 1, pageDone: [1] };
  const res = await customerApiRequest(
    request('bookings/' + id + '/survey', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: 'private' },
      body: JSON.stringify(data),
    }),
    true,
    unexpected,
    async (url, init) => {
      const out = new Request(url, init);
      assert.equal(out.headers.get('cookie'), 'manspick_customer=' + token);
      assert.equal(out.headers.get('authorization'), null);
      if (out.url === production + '/api/session') return Response.json(session(id));
      assert.equal(out.url, production + survey);
      assert.deepEqual(await out.json(), data);
      return Response.json(
        { data: { saved: true } },
        { headers: { 'Set-Cookie': 'other=ignore', Location: 'https://unrelated.example' } },
      );
    },
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.has('set-cookie'), false);
  assert.equal(res.headers.has('location'), false);
  const out = await customerApiRequest(
    request('auth/logout', { method: 'POST' }),
    true,
    unexpected,
    async (url, init) => {
      if (url === production + '/api/session') return Response.json(session(id));
      assert.equal(url, production + '/api/auth/logout');
      assert.equal(init?.method, 'POST');
      return Response.json(
        { data: { ok: true } },
        { headers: { 'Set-Cookie': 'manspick_staff=; Max-Age=0' } },
      );
    },
  );
  assert.equal(out.status, 200);
  assert.deepEqual(out.headers.getSetCookie(), [
    '__Host-manspick_demo=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
  ]);
});

test('only the fixture upload and its visible files are accessible through the production binding', async () => {
  for (const uploadShootId of [id, 'private-production-shoot']) {
    const form = new FormData();
    form.set('shootId', uploadShootId);
    form.set('kind', 'survey');
    form.set('file', new File(['content'], 'a.png', { type: 'image/png' }));
    const res = await customerApiRequest(
      request('uploads', { method: 'POST', body: form, headers: { 'Idempotency-Key': 'abc' } }),
      true,
      unexpected,
      async (url, init) => {
        if (url === production + '/api/session') return Response.json(session(id));
        assert.equal(uploadShootId, id);
        assert.equal(url, production + '/api/uploads');
        const req = new Request(url, init);
        assert.equal(req.headers.get('Idempotency-Key'), 'abc');
        const body = await req.formData();
        assert.equal(body.get('shootId'), id);
        assert.equal((body.get('file') as File).name, 'a.png');
        return Response.json({ data: { id: 'file' } }, { status: 201 });
      },
    );
    assert.equal(res.status, uploadShootId === id ? 201 : 403);
  }
  for (const file of ['visible', 'private']) {
    const res = await customerApiRequest(
      request('uploads/' + file + '/blob'),
      true,
      unexpected,
      async (url) => {
        if (url === production + '/api/session') return Response.json(session(id));
        if (url === production + '/api/uploads?shootId=' + id)
          return Response.json({ data: { items: [{ id: 'visible', shootId: id }] } });
        assert.equal(url, production + '/api/uploads/visible/blob');
        return new Response('image', {
          headers: { 'Content-Type': 'image/png', 'Content-Security-Policy': 'sandbox' },
        });
      },
    );
    assert.equal(res.status, file === 'visible' ? 200 : 403);
    if (file === 'visible') assert.equal(res.headers.get('Content-Security-Policy'), 'sandbox');
  }
});
