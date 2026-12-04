// 실제 마이그레이션을 적용한 D1 대역으로 중복 요청, 불확실한 접수와 환경 격리를 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { sendAlimtalk } from '../apps/server/src/notifications/send-alimtalk.ts';
import { setup } from './helpers/booking-db.ts';

const message = {
  deliveryKey: 'shoot-ready:event-1:customer-1',
  templateId: 'KA01TPtest',
  to: '01000000001',
  variables: { '#{name}': '테스트', '#{day}': '금요일' },
};

function fixture() {
  const { db, env } = setup();
  Object.assign(env, {
    LOCAL_DEMO: 'false',
    SOLAPI_API_KEY: 'fixture-key',
    SOLAPI_API_SECRET: 'fixture-secret',
    SOLAPI_PF_ID: 'KA01PFtest',
  });
  return { db, env };
}

function accepted() {
  return Response.json({
    groupInfo: { groupId: 'G4V-test', count: { registeredSuccess: 1, registeredFailed: 0 } },
    failedMessageList: [],
    messageList: [{ messageId: 'M4V-test', statusCode: '2000' }],
  });
}

test('concurrent and repeated calls share one receipt, including reordered template variables', async (t) => {
  const { db, env } = fixture();
  t.after(() => db.close());
  let signalStarted!: () => void;
  let signalFinished!: () => void;
  const started = new Promise<void>((resolve) => {
    signalStarted = resolve;
  });
  const finish = new Promise<void>((resolve) => {
    signalFinished = resolve;
  });
  const bodies: string[] = [];
  const post = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    bodies.push(String(init.body));
    signalStarted();
    await finish;
    return accepted();
  });
  const input = { ...message, variables: { ...message.variables } };
  const sending = sendAlimtalk(env, input);
  input.deliveryKey = 'different-key';
  input.to = '01000000002';
  input.variables['#{name}'] = 'changed';
  await started;
  try {
    assert.deepEqual(await sendAlimtalk(env, message), {
      status: 'retryable',
      code: 'SUBMISSION_IN_PROGRESS',
    });
  } finally {
    signalFinished();
  }
  const receipt = { status: 'accepted', groupId: 'G4V-test', messageId: 'M4V-test' };
  assert.deepEqual(await sending, receipt);
  assert.deepEqual(
    await sendAlimtalk(env, {
      ...message,
      to: '+82 10-0000-0001',
      variables: { '#{day}': '금요일', '#{name}': '테스트' },
    }),
    receipt,
  );
  assert.deepEqual(await sendAlimtalk(env, { ...message, to: '01000000002' }), {
    status: 'rejected',
    code: 'DELIVERY_KEY_CONFLICT',
  });
  assert.equal(post.mock.callCount(), 1);
  const [submitted] = JSON.parse(bodies[0]).messages;
  assert.equal(submitted.to, message.to);
  assert.equal(submitted.customFields.deliveryKey, message.deliveryKey);
  assert.deepEqual(submitted.kakaoOptions.variables, message.variables);
  const row = JSON.stringify(db.prepare('SELECT * FROM solapi_deliveries').get());
  for (const sensitive of [message.to, '테스트', 'fixture-secret'])
    assert.ok(!row.includes(sensitive));
});

test('a lost response or an interrupted submission is held for review across queue retries', async (t) => {
  const { db, env } = fixture();
  t.after(() => db.close());
  const post = t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('connection lost');
  });
  const result = await sendAlimtalk(env, message);
  assert.equal(result.status, 'unknown');
  assert.deepEqual(await sendAlimtalk(env, message), result);
  db.exec("UPDATE solapi_deliveries SET state='submitting',code=NULL,updated_at=0");
  assert.deepEqual(await sendAlimtalk(env, message), {
    status: 'unknown',
    code: 'INTERRUPTED_SUBMISSION',
  });
  assert.equal(post.mock.callCount(), 1);
});

test('a confirmed rate limit allows a later attempt with the same key', async (t) => {
  const { db, env } = fixture();
  t.after(() => db.close());
  const responses = [new Response(null, { status: 429 }), accepted()];
  const post = t.mock.method(globalThis, 'fetch', async () => responses.shift()!);
  assert.equal((await sendAlimtalk(env, message)).status, 'retryable');
  assert.equal((await sendAlimtalk(env, message)).status, 'accepted');
  assert.equal((await sendAlimtalk(env, message)).status, 'accepted');
  assert.equal(post.mock.callCount(), 2);
});

test('demo modes and incomplete settings never reserve a key or contact Solapi', async (t) => {
  const { db, env } = fixture();
  t.after(() => db.close());
  const post = t.mock.method(globalThis, 'fetch', () => {
    throw Error('unexpected send');
  });
  for (const options of [
    { LOCAL_DEMO: 'true' },
    { STAFF_WORKSPACE: 'demo' as const },
    { ADMIN_TEST: true },
    { CUSTOMER_TEST: true },
    { SOLAPI_API_SECRET: '  ' },
  ]) {
    assert.deepEqual(await sendAlimtalk({ ...env, ...options }, message), { status: 'disabled' });
  }
  assert.equal(post.mock.callCount(), 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM solapi_deliveries').get()?.n, 0);
});
