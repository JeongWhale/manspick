// 고객 미리보기의 직원 세션, 체험 데이터 분리, 읽기 전용 범위와 로그아웃을 검증합니다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { CustomerPreviewDTO } from '@manspick/contracts';
import { setup } from './helpers/booking-db.ts';
import { handleRequest } from './helpers/server.ts';

test('customer preview is a session-bound customer projection from the staff workspace', async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const admin = 'https://admin.example.invalid';
  const user = 'https://customer.example.invalid';
  Object.assign(env, {
    STAFF_APP_ORIGIN: admin,
    CUSTOMER_APP_ORIGIN: user,
    STAFF_FIXTURE_LOGIN: 'true',
  });
  db.exec(
    readFileSync(
      new URL('../infra/fixtures/production-staff-accounts.sql', import.meta.url),
      'utf8',
    ),
  );
  db.exec("UPDATE customers SET name='운영 원본' WHERE id='demo-customer-2'");
  const request = (path: string, cookie = '', body?: object, surface = 'admin') => {
    const origin = surface === 'user' ? user : admin;
    return handleRequest(
      new Request(origin + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { Origin: origin, Cookie: cookie, 'X-Manspick-Surface': surface },
        body: body && JSON.stringify(body),
      }),
      env,
    );
  };
  const path = 'shoots/demo-preparation/customer-preview';
  assert.equal((await request(path)).status, 401);
  const login = await request('auth/staff/login', '', { username: 'staff', password: 'staff' });
  const cookie = login.headers.get('Set-Cookie')!.split(';')[0]!;
  const response = await request(path, cookie);
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get('Set-Cookie'), null);
  const { data } = (await response.json()) as { data: CustomerPreviewDTO };
  assert.equal(data.customerOrigin, user);
  assert.equal(data.shoot.id, data.overview.id);
  assert.notEqual(data.overview.customerName, '운영 원본');
  assert.deepEqual(data.shoot.notes, []);
  assert.deepEqual(data.shoot.capabilities, []);
  assert.ok(data.shoot.uploads.every((item) => item.kind !== 'internal_photo'));
  assert.equal(
    (await request('shoots/demo-selection/customer-preview/photos/demo-selection-upload-1', cookie))
      .status,
    404,
  );
  db.exec(`INSERT INTO staff_demo_uploads(id,shoot_id,kind,object_key,name,content_type,size,visible,uploaded_by)
    VALUES('survey-preview','demo-selection','survey','demo/preview/survey','테스트 사진','image/png',100,1,'demo-selection')`);
  const photoPath = '/customer-preview/photos/survey-preview';
  assert.equal((await request('shoots/demo-selection' + photoPath, cookie)).status, 200);
  assert.equal((await request('shoots/demo-preparation' + photoPath, cookie)).status, 404);
  assert.equal((await request(path, cookie, {})).status, 404);
  assert.notEqual((await request(path, cookie, undefined, 'user')).status, 200);
  assert.equal((await request('shoots/nonexistent/customer-preview', cookie)).status, 404);
  await request('auth/logout', cookie, {});
  assert.equal((await request(path, cookie)).status, 401);
});
