// 사진 업로드의 개수·빈도 상한, 본인·권한 범위 삭제, 고아 R2 객체 정리와 버전 충돌을 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { UPLOAD_LIMITS, UPLOAD_RATE_LIMITS } from '../packages/domain/src/index.ts';
import { sweepOrphanUploads, ORPHAN_GRACE_MS } from '../apps/server/src/files/storage-sweep.ts';
import type { Env } from '../apps/server/src/runtime/env.ts';
import { LocalD1 } from './helpers/local-d1.ts';
import { handleRequest } from './helpers/server.ts';

const JPEG = [255, 216, 255, 224];

function setup() {
  const db = new LocalD1();
  const objects = new Map<string, { body: ArrayBuffer; uploaded: Date }>();
  const env = {
    DB: db as unknown as D1Database,
    LOCAL_DEMO: 'true',
    BUCKET: {
      async put(key: string, body: ArrayBuffer) {
        objects.set(key, { body, uploaded: new Date() });
      },
      async get(key: string) {
        const data = objects.get(key);
        return data ? { body: data.body } : null;
      },
      async delete(key: string) {
        objects.delete(key);
      },
      async list({ limit, cursor }: { limit: number; cursor?: string }) {
        // R2처럼 마지막으로 본 키 다음부터 이어서 돌려줍니다.
        const keys = [...objects.keys()].sort().filter((key) => !cursor || key > cursor);
        const page = keys.slice(0, limit);
        const truncated = keys.length > limit;
        return {
          objects: page.map((key) => ({ key, uploaded: objects.get(key)!.uploaded })),
          truncated,
          ...(truncated ? { cursor: page.at(-1) } : {}),
        };
      },
    },
  } satisfies Env;

  async function api(
    path: string,
    options: { method?: string; body?: unknown; cookie?: string; origin?: string } = {},
  ) {
    const headers = new Headers({ Origin: options.origin ?? 'http://localhost:3002' });
    if (options.cookie) headers.set('Cookie', options.cookie);
    if (options.body !== undefined) headers.set('Content-Type', 'application/json');
    return handleRequest(
      new Request(`http://localhost:8787${path}`, {
        method: options.method ?? 'GET',
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      }),
      env,
    );
  }

  async function send(
    cookie: string,
    shootId: string,
    kind: string,
    { origin = 'http://localhost:3002', bytes = JPEG }: { origin?: string; bytes?: number[] } = {},
  ) {
    const form = new FormData();
    form.set('shootId', shootId);
    form.set('kind', kind);
    form.set('file', new File([new Uint8Array(bytes)], 'photo.jpg', { type: 'image/jpeg' }));
    return handleRequest(
      new Request('http://localhost:8787/api/uploads', {
        method: 'POST',
        headers: { Cookie: cookie, Origin: origin },
        body: form,
      }),
      env,
    );
  }

  function seedUploads(shootId: string, kind: string, count: number, uploadedBy = shootId) {
    const insert = db.database.prepare(
      "INSERT INTO uploads(id,shoot_id,kind,object_key,name,content_type,size,uploaded_by) VALUES(?,?,?,?,'기존 사진','image/jpeg',1,?)",
    );
    for (let i = 0; i < count; i++)
      insert.run(
        `seed-${shootId}-${kind}-${i}`,
        shootId,
        kind,
        `seed/${shootId}/${kind}/${i}`,
        uploadedBy,
      );
  }

  return { db, env, objects, api, send, seedUploads };
}

async function staffLogin(api: ReturnType<typeof setup>['api'], role: string) {
  const response = await api('/api/demo/session', { method: 'POST', body: { role } });
  assert.equal(response.status, 200);
  return response.headers.get('Set-Cookie')!.split(';')[0]!;
}

async function customerLogin(api: ReturnType<typeof setup>['api'], token: string, last4: string) {
  const response = await api('/api/auth/customer', {
    method: 'POST',
    body: { token, last4 },
    origin: 'http://localhost:3001',
  });
  assert.equal(response.status, 200);
  return response.headers.get('Set-Cookie')!.split(';')[0]!;
}

async function errorCode(response: Response, status: number) {
  assert.equal(response.status, status, await response.clone().text());
  return ((await response.json()) as { error: { code: string } }).error.code;
}

async function uploadId(response: Response) {
  assert.equal(response.status, 201, await response.clone().text());
  return ((await response.json()) as { data: { id: string } }).data.id;
}

const customerOrigin = { origin: 'http://localhost:3001' };

test('uploads beyond the per-shoot kind limit are rejected without leaving R2 objects', async () => {
  const { api, objects, send, seedUploads } = setup();
  const customer = await customerLogin(api, 'demo-payment-access', '1001');
  seedUploads('demo-payment', 'survey', UPLOAD_LIMITS.survey - 1);
  await uploadId(await send(customer, 'demo-payment', 'survey', customerOrigin));
  assert.equal(objects.size, 1);
  assert.equal(
    await errorCode(await send(customer, 'demo-payment', 'survey', customerOrigin), 409),
    'UPLOAD_LIMIT',
  );
  assert.equal(objects.size, 1);
  // 다른 종류는 따로 셉니다.
  await uploadId(await send(customer, 'demo-payment', 'outfit', customerOrigin));

  const staff = await staffLogin(api, 'staff');
  seedUploads('demo-result', 'internal_photo', UPLOAD_LIMITS.internal_photo - 1, 'demo-staff');
  await uploadId(await send(staff, 'demo-result', 'internal_photo'));
  assert.equal(
    await errorCode(await send(staff, 'demo-result', 'internal_photo'), 409),
    'UPLOAD_LIMIT',
  );
});

test('concurrent uploads at the limit store exactly one photo and clean up the other object', async () => {
  const { api, db, objects, send, seedUploads } = setup();
  const customer = await customerLogin(api, 'demo-payment-access', '1001');
  seedUploads('demo-payment', 'survey', UPLOAD_LIMITS.survey - 1);
  let second: Promise<Response> | undefined;
  db.beforeBatch = async () => {
    db.beforeBatch = undefined;
    second = send(customer, 'demo-payment', 'survey', customerOrigin);
    await (await second).clone().text();
  };
  const first = await send(customer, 'demo-payment', 'survey', customerOrigin);
  const statuses = [first.status, (await second!).status].sort();
  assert.deepEqual(statuses, [201, 409]);
  const rejected = first.status === 409 ? first : (await second)!;
  assert.equal(await errorCode(rejected, 409), 'UPLOAD_LIMIT');
  assert.equal(objects.size, 1);
  assert.equal(
    db.database
      .prepare("SELECT COUNT(*) AS n FROM uploads WHERE shoot_id='demo-payment' AND kind='survey'")
      .get()?.n,
    UPLOAD_LIMITS.survey,
  );
});

test('a session that sends too many uploads in the window is rate limited', async () => {
  const { api, send } = setup();
  const customer = await customerLogin(api, 'demo-payment-access', '1001');
  const other = await customerLogin(api, 'demo-result-access', '1004');
  for (let i = 0; i < UPLOAD_RATE_LIMITS.customer.count; i++)
    assert.notEqual(
      (await send(customer, 'demo-payment', 'survey', { ...customerOrigin, bytes: [1] })).status,
      429,
    );
  assert.equal(
    await errorCode(await send(customer, 'demo-payment', 'survey', customerOrigin), 429),
    'UPLOAD_RATE_LIMITED',
  );
  // 다른 세션은 따로 셉니다.
  await uploadId(await send(other, 'demo-result', 'survey', customerOrigin));
});

test('customers delete only their own uploads and staff only within their permission', async () => {
  const { api, db, objects, send } = setup();
  const customer = await customerLogin(api, 'demo-payment-access', '1001');
  const otherCustomer = await customerLogin(api, 'demo-result-access', '1004');
  const director = await staffLogin(api, 'director');
  const staff = await staffLogin(api, 'staff');
  const admin = await staffLogin(api, 'admin');
  const remove = (id: string, cookie?: string, origin = 'http://localhost:3002') =>
    api(`/api/uploads/${id}`, { method: 'DELETE', cookie, origin });

  const own = await uploadId(await send(customer, 'demo-payment', 'survey', customerOrigin));
  const listed = await api('/api/uploads?shootId=demo-payment', {
    cookie: customer,
    origin: 'http://localhost:3001',
  });
  const items = (
    (await listed.json()) as { data: { items: { id: string; canDelete?: boolean }[] } }
  ).data.items;
  assert.equal(items.find((item) => item.id === own)?.canDelete, true);

  assert.equal(await errorCode(await remove(own), 401), 'UNAUTHENTICATED');
  assert.equal(
    await errorCode(await remove(own, otherCustomer, 'http://localhost:3001'), 404),
    'NOT_FOUND',
  );
  assert.equal(await errorCode(await remove(own, staff), 403), 'FORBIDDEN');
  assert.equal(objects.size, 1);

  // 직원이 공유한 기획 참고 사진은 고객이 볼 수 있어도 지울 수 없습니다.
  db.database
    .prepare(
      "INSERT INTO uploads(id,shoot_id,kind,object_key,name,content_type,size,uploaded_by,visible) VALUES('shared-plan','demo-payment','plan_ref','seed/plan','참고','image/jpeg',1,'demo-director',1)",
    )
    .run();
  assert.equal(
    await errorCode(await remove('shared-plan', customer, 'http://localhost:3001'), 403),
    'FORBIDDEN',
  );
  // 고객 세션으로 직원 내부 사진은 보이지 않으므로 찾을 수 없습니다.
  assert.equal(
    await errorCode(
      await remove('demo-selection-upload-1', customer, 'http://localhost:3001'),
      404,
    ),
    'NOT_FOUND',
  );

  const deleted = await remove(own, customer, 'http://localhost:3001');
  assert.equal(deleted.status, 200, await deleted.clone().text());
  assert.equal(objects.size, 0);
  assert.equal(db.database.prepare('SELECT COUNT(*) AS n FROM uploads WHERE id=?').get(own)?.n, 0);
  assert.equal(
    db.database
      .prepare("SELECT COUNT(*) AS n FROM timeline WHERE shoot_id='demo-payment' AND reason=?")
      .get('survey 파일 삭제')?.n,
    1,
  );
  assert.equal(
    await errorCode(await remove(own, customer, 'http://localhost:3001'), 404),
    'NOT_FOUND',
  );

  // 내부 사진은 올린 직원 본인이나 관리자만 지웁니다.
  const internal = await uploadId(await send(staff, 'demo-result', 'internal_photo'));
  assert.equal(await errorCode(await remove(internal, director), 403), 'FORBIDDEN');
  assert.equal((await remove(internal, staff)).status, 200);
  assert.equal(
    db.database.prepare('SELECT COUNT(*) AS n FROM booking_photos WHERE id=?').get(internal)?.n,
    0,
  );
  assert.equal(await errorCode(await remove('demo-selection-upload-1', staff), 403), 'FORBIDDEN');
  assert.equal((await remove('demo-selection-upload-1', admin)).status, 200);
  assert.equal((await remove('shared-plan', director)).status, 200);
});

test('a submitted survey keeps at least one face photo', async () => {
  const { api, send } = setup();
  const customer = await customerLogin(api, 'demo-result-access', '1004');
  const remove = (id: string) =>
    api(`/api/uploads/${id}`, {
      method: 'DELETE',
      cookie: customer,
      origin: 'http://localhost:3001',
    });
  const firstPhoto = await uploadId(await send(customer, 'demo-result', 'survey', customerOrigin));
  const secondPhoto = await uploadId(await send(customer, 'demo-result', 'survey', customerOrigin));
  assert.equal((await remove(firstPhoto)).status, 200);
  assert.equal(await errorCode(await remove(secondPhoto), 409), 'FACE_PHOTO_REQUIRED');
});

test('uploads do not bump the shoot version, so parallel uploads and survey autosave never 409', async () => {
  const { api, db, send } = setup();
  db.database
    .prepare("UPDATE shoots SET survey_due_at=? WHERE id='demo-payment'")
    .run(new Date(Date.now() + 86400000).toISOString());
  const customer = await customerLogin(api, 'demo-payment-access', '1001');
  const version = () =>
    db.database.prepare("SELECT version FROM shoots WHERE id='demo-payment'").get()?.version;
  const before = version();

  // 한 업로드가 버전을 읽은 뒤 저장하기 직전에 다른 업로드가 끝나도 둘 다 성공해야 합니다.
  let inner: Response | undefined;
  db.beforeBatch = async () => {
    db.beforeBatch = undefined;
    inner = await send(customer, 'demo-payment', 'survey', customerOrigin);
  };
  await uploadId(await send(customer, 'demo-payment', 'survey', customerOrigin));
  await uploadId(inner!);
  assert.equal(version(), before);

  // 설문 자동 저장이 촬영을 읽은 뒤 사진 업로드가 끝나도 자동 저장이 충돌하지 않아야 합니다.
  db.beforeBatch = async () => {
    db.beforeBatch = undefined;
    inner = await send(customer, 'demo-payment', 'outfit', customerOrigin);
  };
  const saved = await api('/api/shoots/demo-payment/actions', {
    method: 'POST',
    cookie: customer,
    origin: 'http://localhost:3001',
    body: { type: 'save_survey', answers: { age: 31 }, pageDone: [1] },
  });
  assert.equal(saved.status, 200, await saved.clone().text());
  await uploadId(inner!);
});

test('the storage sweep deletes old orphan objects in bounded batches and keeps recorded files', async () => {
  const { db, env, objects } = setup();
  const now = new Date();
  const old = new Date(now.getTime() - ORPHAN_GRACE_MS - 1000);
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const put = (key: string, uploaded = old) =>
    objects.set(key, { body: new ArrayBuffer(1), uploaded });
  const orphanA = `demo-payment/survey/${uuid(1)}`;
  const orphanB = `demo-result/internal_photo/${uuid(2)}`;
  const recorded = `demo-payment/survey/${uuid(3)}`;
  const recent = `demo-payment/outfit/${uuid(4)}`;
  const unrelated = 'backups/manual-note.txt';
  for (const key of [orphanA, orphanB, recorded, unrelated]) put(key);
  put(recent, now);
  db.database
    .prepare(
      "INSERT INTO uploads(id,shoot_id,kind,object_key,name,content_type,size,uploaded_by) VALUES('kept','demo-payment','survey',?,'기록된 사진','image/jpeg',1,'demo-payment')",
    )
    .run(recorded);

  const first = await sweepOrphanUploads(env, now, 2);
  assert.equal(first.scanned, 2);
  const second = await sweepOrphanUploads(env, now, 2);
  const third = await sweepOrphanUploads(env, now, 2);
  assert.equal(first.scanned + second.scanned + third.scanned, 5);
  assert.deepEqual(
    [...first.deleted, ...second.deleted, ...third.deleted].sort(),
    [orphanA, orphanB].sort(),
  );
  assert.deepEqual([...objects.keys()].sort(), [recent, recorded, unrelated].sort());
  // 목록 끝까지 본 뒤에는 처음부터 다시 봅니다.
  assert.equal(
    db.database.prepare("SELECT cursor FROM storage_sweeps WHERE name='uploads'").get()?.cursor,
    null,
  );
  // 한 번에 보는 양은 상한을 넘지 않습니다.
  assert.ok((await sweepOrphanUploads(env, now, 1000)).scanned <= 100);
});
