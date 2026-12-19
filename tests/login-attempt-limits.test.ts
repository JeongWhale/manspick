// 고객 링크와 직원 비밀번호 로그인의 시도 제한·잠금·정리가 병렬 요청에서도 지켜지는지 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { SQLInputValue } from 'node:sqlite';
import { LocalD1, type LocalStatement } from './helpers/local-d1.ts';
import { handleRequest } from './helpers/server.ts';
import type { Env } from '../apps/server/src/runtime/env.ts';
import { hash, hashStaffPassword } from '../apps/server/src/security/crypto.ts';

// 실제 D1처럼 각 쿼리가 네트워크를 기다리는 동안 다른 요청이 끼어들 수 있게 합니다.
function withLatency(db: LocalD1) {
  const delay = () => new Promise((resolve) => setTimeout(resolve, 1));
  const wrap = (statement: LocalStatement): LocalStatement =>
    new Proxy(statement, {
      get(target, key, receiver) {
        if (key === 'bind') return (...values: SQLInputValue[]) => wrap(target.bind(...values));
        if (key === 'first' || key === 'all' || key === 'run')
          return async (...args: [string?]) => {
            await delay();
            return target[key](...(args as []));
          };
        return Reflect.get(target, key, receiver);
      },
    });
  return {
    prepare: (sql: string) => wrap(db.prepare(sql)),
    batch: async (statements: LocalStatement[]) => {
      await delay();
      return db.batch(statements);
    },
  };
}

function setup() {
  const db = new LocalD1();
  const env = {
    DB: withLatency(db) as unknown as D1Database,
    LOCAL_DEMO: 'true',
  } as unknown as Env;
  async function api(
    path: string,
    options: { body?: unknown; cookie?: string; ip?: string; origin?: string } = {},
  ) {
    const headers = new Headers({
      Origin: options.origin ?? 'http://localhost:3002',
      'Content-Type': 'application/json',
      'CF-Connecting-IP': options.ip ?? '203.0.113.1',
    });
    if (options.cookie) headers.set('Cookie', options.cookie);
    return handleRequest(
      new Request(`http://localhost:8787${path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(options.body ?? {}),
      }),
      env,
    );
  }
  return { db, env, api };
}

async function errorCode(response: Response) {
  return ((await response.json()) as { error?: { code?: string } }).error?.code;
}

function customerAttempt(
  api: ReturnType<typeof setup>['api'],
  token: string,
  last4: string,
  ip?: string,
) {
  return api('/api/auth/customer', {
    body: { token, last4 },
    origin: 'http://localhost:3001',
    ...(ip && { ip }),
  });
}

async function attemptsRow(db: LocalD1, token: string) {
  return db.database
    .prepare('SELECT failures,total_failures,locked_until FROM access_attempts WHERE token_hash=?')
    .get(await hash(token));
}

test('parallel wrong customer guesses cannot get past the per-link lock', async (t) => {
  const { db, api } = setup();
  t.after(() => db.database.close());
  const responses = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      customerAttempt(api, 'demo-payment-access', String(2000 + i), `198.51.100.${i}`),
    ),
  );
  const codes = await Promise.all(responses.map(errorCode));
  // 잠금 전에 실제로 전화번호를 비교한 요청은 5개를 넘지 않아야 합니다.
  assert.equal(codes.filter((code) => code === 'AUTH_FAILED').length, 5);
  assert.equal(codes.filter((code) => code === 'LOCKED').length, 7);
  assert.equal((await customerAttempt(api, 'demo-payment-access', '1001')).status, 429);
});

test('customer links are revoked after the cumulative failure cap and a new link works', async (t) => {
  const { db, api } = setup();
  t.after(() => db.database.close());
  const token = 'demo-payment-access';
  const expire = () =>
    db.database
      .prepare('UPDATE access_attempts SET locked_until=? WHERE token_hash=?')
      .run(new Date(Date.now() - 1000).toISOString(), hashed);
  const hashed = await hash(token);
  const codes: (string | undefined)[] = [];
  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < 5; i++)
      codes.push(await errorCode(await customerAttempt(api, token, '9999', `192.0.2.${round}`)));
    if (round < 3) {
      assert.equal(
        await errorCode(await customerAttempt(api, token, '1001', '192.0.2.9')),
        'LOCKED',
      );
      expire();
    }
  }
  assert.deepEqual(codes.slice(0, 19), Array(19).fill('AUTH_FAILED'));
  assert.equal(codes[19], 'LINK_REVOKED');
  assert.equal((await attemptsRow(db, token))?.total_failures, 20);
  // 무효화된 링크는 잠금이 풀린 뒤 올바른 번호로도 다시 쓸 수 없습니다.
  expire();
  const revoked = await customerAttempt(api, token, '1001', '192.0.2.10');
  assert.equal(revoked.status, 410);
  assert.equal(await errorCode(revoked), 'LINK_REVOKED');
  assert.equal(
    db.database
      .prepare("SELECT COUNT(*) AS n FROM shoots WHERE id='demo-payment' AND access_token_hash=?")
      .get(hashed)?.n,
    0,
  );
  // 어드민이 새 링크를 발급하면 새 링크로 다시 로그인할 수 있습니다.
  const staffLogin = await api('/api/demo/session', { body: { role: 'staff' } });
  const staff = staffLogin.headers.get('Set-Cookie')!.split(';')[0]!;
  const issued = await api('/api/auth/customer-link/demo-payment', { cookie: staff });
  assert.equal(issued.status, 200, await issued.clone().text());
  const { data } = (await issued.json()) as { data: { url: string } };
  const fresh = data.url.split('/user/')[1]!;
  assert.equal((await customerAttempt(api, fresh, '1001', '192.0.2.11')).status, 200);
});

test('successful customer login clears the failure counters', async (t) => {
  const { db, api } = setup();
  t.after(() => db.database.close());
  for (let i = 0; i < 4; i++) await customerAttempt(api, 'demo-payment-access', '9999');
  assert.equal((await attemptsRow(db, 'demo-payment-access'))?.failures, 4);
  assert.equal((await customerAttempt(api, 'demo-payment-access', '1001')).status, 200);
  assert.equal(await attemptsRow(db, 'demo-payment-access'), undefined);
});

test('unknown customer tokens are only counted per IP and leave no attempt rows', async (t) => {
  const { db, api } = setup();
  t.after(() => db.database.close());
  const unknown = await customerAttempt(api, 'no-such-link', '1001');
  const wrong = await customerAttempt(api, 'demo-payment-access', '9999');
  assert.equal(unknown.status, wrong.status);
  assert.deepEqual(await unknown.json(), await wrong.json());
  assert.equal(await attemptsRow(db, 'no-such-link'), undefined);
  for (let i = 0; i < 30; i++) await customerAttempt(api, `missing-${i}`, '1001', '198.18.0.1');
  assert.equal(
    await errorCode(await customerAttempt(api, 'missing-x', '1001', '198.18.0.1')),
    'RATE_LIMITED',
  );
  assert.equal(db.database.prepare('SELECT COUNT(*) AS n FROM access_attempts').get()?.n, 1);
});

async function staffAccount(db: LocalD1, username: string, password: string) {
  db.database
    .prepare('UPDATE staff SET username=?,password_hash=? WHERE id=?')
    .run(username, await hashStaffPassword(password), 'demo-staff');
}

function staffAttempt(
  api: ReturnType<typeof setup>['api'],
  username: string,
  password: string,
  ip = '203.0.113.7',
) {
  return api('/api/auth/staff/login', { body: { username, password }, ip });
}

test('staff accounts lock after repeated failures, also under parallel guesses', async (t) => {
  const { db, api } = setup();
  t.after(() => db.database.close());
  await staffAccount(db, 'employee', 'correct-password');
  const responses = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      staffAttempt(api, 'employee', `wrong-${i}`, `198.51.100.${i}`),
    ),
  );
  const codes = await Promise.all(responses.map(errorCode));
  assert.equal(codes.filter((code) => code === 'INVALID_CREDENTIALS').length, 5);
  assert.equal(codes.filter((code) => code === 'ACCOUNT_LOCKED').length, 3);
  // 잠긴 동안에는 올바른 비밀번호도 거절합니다.
  assert.equal(
    await errorCode(await staffAttempt(api, 'employee', 'correct-password')),
    'ACCOUNT_LOCKED',
  );
  // 없는 아이디도 같은 횟수에서 같은 응답으로 잠겨 계정 존재 여부가 드러나지 않습니다.
  const ghost: (string | undefined)[] = [];
  for (let i = 0; i < 6; i++)
    ghost.push(await errorCode(await staffAttempt(api, 'nobody', `x-${i}`)));
  assert.deepEqual(ghost, [...Array(5).fill('INVALID_CREDENTIALS'), 'ACCOUNT_LOCKED']);
});

test('staff lock periods grow and only the CEO can lift them', async (t) => {
  const { db, api } = setup();
  t.after(() => db.database.close());
  await staffAccount(db, 'employee', 'correct-password');
  const lockRow = async () =>
    db.database
      .prepare('SELECT failures,locked_until FROM staff_login_locks WHERE identity_hash=?')
      .get(await hash('staff-login:employee')) as { failures: number; locked_until: string };
  for (let i = 0; i < 5; i++) await staffAttempt(api, 'employee', 'wrong');
  const first = Date.parse((await lockRow()).locked_until) - Date.now();
  assert.ok(first > 14 * 60_000 && first <= 15 * 60_000, String(first));
  db.database.prepare('UPDATE staff_login_locks SET locked_until=?').run(new Date(0).toISOString());
  for (let i = 0; i < 5; i++) await staffAttempt(api, 'employee', 'wrong');
  const second = Date.parse((await lockRow()).locked_until) - Date.now();
  assert.ok(second > 29 * 60_000 && second <= 30 * 60_000, String(second));
  assert.equal((await lockRow()).failures, 10);

  const director = (await api('/api/demo/session', { body: { role: 'director' } })).headers
    .get('Set-Cookie')!
    .split(';')[0]!;
  assert.equal(
    await errorCode(await api('/api/staff/demo-staff/unlock-login', { cookie: director })),
    'CEO_REQUIRED',
  );
  db.database
    .prepare("UPDATE staff SET username='ceo',is_ceo=1,password_hash=? WHERE id='demo-admin'")
    .run(await hashStaffPassword('ceo-password'));
  const ceoLogin = await staffAttempt(api, 'ceo', 'ceo-password');
  assert.equal(ceoLogin.status, 200);
  const ceo = ceoLogin.headers.get('Set-Cookie')!.split(';')[0]!;
  const unlocked = await api('/api/staff/demo-staff/unlock-login', { cookie: ceo });
  assert.equal(unlocked.status, 200, await unlocked.clone().text());
  assert.equal((await staffAttempt(api, 'employee', 'correct-password')).status, 200);
  assert.equal(
    db.database.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE action='unlock_login'").get()
      ?.n,
    1,
  );
});

test('the scheduled cleanup removes expired rate limits and stale attempt rows', async (t) => {
  const { db, env } = setup();
  t.after(() => db.database.close());
  const { cleanupLoginAttempts } = await import('../apps/server/src/security/login-attempts.ts');
  const past = new Date(Date.now() - 1000).toISOString();
  const old = new Date(Date.now() - 31 * 86_400_000).toISOString();
  const future = new Date(Date.now() + 60_000).toISOString();
  const live = await hash('demo-payment-access');
  db.database
    .exec(`INSERT INTO rate_limits(key,count,resets_at) VALUES('expired',1,'${past}'),('active',1,'${future}');
    INSERT INTO access_attempts(token_hash,failures,total_failures,locked_until,updated_at) VALUES
      ('orphan-old',1,1,NULL,'${old}'),('orphan-new',1,1,NULL,'${past}'),('${live}',2,7,NULL,'${old}');
    INSERT INTO staff_login_locks(identity_hash,failures,locked_until,attempt_id,updated_at) VALUES
      ('stale',3,NULL,'a','${old}'),('locked',5,'${future}','b','${old}'),('recent',1,NULL,'c','${past}')`);
  await cleanupLoginAttempts(env);
  const keys = (table: string, column: string) =>
    db.database
      .prepare(`SELECT ${column} AS k FROM ${table} ORDER BY ${column}`)
      .all()
      .map((row) => row.k);
  assert.deepEqual(keys('rate_limits', 'key'), ['active']);
  assert.deepEqual(keys('access_attempts', 'token_hash').sort(), [live, 'orphan-new'].sort());
  assert.deepEqual(keys('staff_login_locks', 'identity_hash'), ['locked', 'recent']);
});
