// 직원 로그인과 대표 권한, 비밀번호 변경에 따른 자격 폐기를 실제 SQLite로 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hashStaffPassword, verifyStaffPassword } from '../apps/server/src/security/crypto.ts';
import { setup } from './helpers/booking-db.ts';
import { handleRequest } from './helpers/server.ts';

test('password sign-in, CEO boundaries, self-service rotation and session revocation', async () => {
  const { db, env } = setup();
  const request = (path: string, body?: unknown, cookie?: string, surface = 'admin') =>
    handleRequest(
      new Request(`http://localhost:8787/api/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          Origin: 'http://localhost:3002',
          'Content-Type': 'application/json',
          'X-Manspick-Surface': surface,
          ...(cookie && { Cookie: cookie }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      }),
      env,
    );
  const login = (username: string, password: string) =>
    request('auth/staff/login', { username, password });
  const cookie = (response: Response) => response.headers.get('Set-Cookie')!.split(';')[0]!;
  const initial = ' 직원 password ';
  const firstHash = await hashStaffPassword(initial);
  const secondHash = await hashStaffPassword(initial);
  assert.notEqual(firstHash, secondHash);
  assert.equal(await verifyStaffPassword(initial, firstHash), true);
  assert.equal(await verifyStaffPassword(initial.trim(), secondHash), false);
  db.prepare("UPDATE staff SET username='ceo',password_hash=?,is_ceo=1 WHERE id='demo-admin'").run(
    await hashStaffPassword('ceo'),
  );
  db.prepare("UPDATE staff SET username='staff',password_hash=? WHERE id='demo-staff'").run(
    firstHash,
  );
  assert.equal((await request('demo/session', { role: 'admin' })).status, 403);
  assert.equal(
    (await request('auth/staff/login', { username: 'ceo', password: 'ceo' }, undefined, 'user'))
      .status,
    403,
  );
  const ceoResponse = await login('CEO', 'ceo');
  assert.equal(ceoResponse.status, 200);
  const signedIn = (await ceoResponse.json()) as { data: { actor: { isCeo: boolean } } };
  assert.equal(signedIn.data.actor.isCeo, true);
  const ceo = cookie(ceoResponse);
  const regular = cookie(await login('staff', initial));
  assert.equal((await request('staff', undefined, regular)).status, 200);
  const registration = {
    name: '디렉터',
    role: 'director',
    email: 'one@example.test',
    username: 'new-staff',
    password: 'password-for-test',
  };
  for (const role of ['retoucher', 'admin']) {
    assert.equal((await request('staff', { ...registration, role }, ceo)).status, 400);
  }
  const created = await request('staff', { ...registration, isCeo: true }, regular);
  assert.equal(created.status, 201);
  const employee = (await created.json()) as { data: { isCeo: boolean } };
  assert.equal(employee.data.isCeo, false);
  const listed = await (await request('staff', undefined, ceo)).text();
  assert.doesNotMatch(listed, /password|pbkdf2/i);
  assert.equal(
    (
      await request(
        'staff',
        { ...registration, email: 'two@example.test', username: 'NEW-STAFF' },
        ceo,
      )
    ).status,
    409,
  );
  assert.equal((await login('new-staff', registration.password)).status, 200);
  const secondSession = cookie(await login('staff', initial));
  const newPassword = 'changed-password';
  const change = (currentPassword: string) =>
    request(
      'auth/staff/password',
      { currentPassword, newPassword, staffId: 'demo-admin' },
      regular,
    );
  assert.equal((await change('incorrect')).status, 400);
  assert.equal((await request('session', undefined, secondSession)).status, 200);
  db.prepare(
    "INSERT INTO staff_login_tokens(token_hash,staff_id,expires_at) VALUES ('old-link','demo-staff','2999-01-01')",
  ).run();
  const changed = await change(initial);
  assert.equal(changed.status, 200);
  assert.match(changed.headers.get('Set-Cookie')!, /Max-Age=0/);
  assert.equal((await request('session', undefined, regular)).status, 401);
  assert.equal((await request('session', undefined, secondSession)).status, 401);
  assert.equal((await request('session', undefined, ceo)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM staff_login_tokens').get()?.count, 0);
  const wrong = await login('staff', initial);
  assert.equal(wrong.status, 401);
  assert.deepEqual(await wrong.json(), await (await login('absent', initial)).json());
  assert.equal((await login('staff', newPassword)).status, 200);
  db.prepare("UPDATE staff SET active=0 WHERE id='demo-staff'").run();
  assert.equal((await login('staff', newPassword)).status, 401);
  for (let i = 0; i < 15; i++) await login('throttle', 'wrong');
  assert.equal((await login('throttle', 'wrong')).status, 429);
});
