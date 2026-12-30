// 고객별 미리보기와 승인된 카카오톡 요청을 D1과 가상 솔라피로 검증합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Actor } from '@manspick/contracts';
import {
  completeShootMessage,
  previewShootMessage,
  sendShootMessage,
  shootMessages,
} from '../apps/server/src/activity/shoot-messages.ts';
import { saveTemplate } from '../apps/server/src/activity/commands.ts';
import { staffDemoEnvironment } from '../apps/server/src/security/staff-fixtures.ts';
import { setup } from './helpers/booking-db.ts';

const staff: Actor = { id: 'demo-staff', kind: 'staff', role: 'staff', name: '운영' };
const booking = 'kakao-booking';
const key = 'manual-delivery';
const input = {
  다운로드링크: 'https://example.test/private-folder',
  다운로드비밀번호: 'only-this-recipient',
};

function fixture() {
  const { db, env } = setup();
  Object.assign(env, {
    LOCAL_DEMO: 'false',
    SOLAPI_API_KEY: 'fixture',
    SOLAPI_API_SECRET: 'secret',
    SOLAPI_PF_ID: 'profile',
  });
  db.exec(`
    INSERT INTO customers(id,name,phone) VALUES ('recipient','수신자','01012345678');
    INSERT INTO shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount,director_id)
      SELECT 'kakao-booking','recipient','kakao-token','delivered',package_id,package_snapshot,total_amount,director_id FROM shoots WHERE id='demo-preparation';
    INSERT INTO shoot_workspace(shoot_id,profile_json) VALUES ('kakao-booking','{"serviceNotificationConsent":true}');
    UPDATE message_templates SET solapi_template_id='KA01TPtest' WHERE key='manual-delivery';
  `);
  return { db, env };
}

function accepted() {
  return Response.json({
    groupInfo: { groupId: 'group' },
    failedMessageList: [],
    messageList: [{ messageId: 'message', statusCode: '2000' }],
  });
}

test('transfer templates use the saved account and block sending if it is missing', async (t) => {
  const { db, env } = fixture();
  t.after(() => db.close());
  db.exec(`
    UPDATE message_templates SET body='{입금은행} {입금계좌} {예금주}' WHERE key='manual-delivery';
    DELETE FROM settings WHERE key='payment_instructions';
  `);
  const preview = () => previewShootMessage(env, staff, booking, key);
  const missing = await preview();
  assert.deepEqual(missing.missingVariables, ['입금은행', '입금계좌', '예금주']);
  assert.ok(missing.sendUnavailableReason);
  db.exec(`
    INSERT INTO settings(key,value_json) VALUES
      ('payment_instructions','{"bankName":"테스트은행","accountNumber":"000-123","accountHolder":"테스트"}');
  `);
  const configured = await preview();
  assert.equal(configured.renderedBody, '테스트은행 000-123 테스트');
  assert.equal(configured.sendUnavailableReason, null);
});

test('demo workspace stores manual confirmation separately and cannot see production approval settings', async (t) => {
  const { db, env } = fixture();
  t.after(() => db.close());
  const demo = staffDemoEnvironment(env);
  const production = await previewShootMessage(
    env,
    staff,
    'demo-preparation',
    'manual-photo-welcome',
    { 인스타그램: '@photo' },
  );
  assert.ok(production.sendUnavailableReason);
  await completeShootMessage(demo, staff, 'demo-preparation', 'manual-photo-welcome', {
    인스타그램: '@demo',
  });
  const listed = await shootMessages(demo, staff, 'demo-preparation');
  assert.equal(
    listed.templates.find((t) => t.key === 'manual-photo-welcome')?.deliveryState,
    'manually_confirmed',
  );
  assert.ok(!listed.templates.some((t) => t.key === '01-os-link'));
  assert.equal(
    db
      .prepare("SELECT count(*) AS n FROM notifications WHERE kind='template:manual-photo-welcome'")
      .get()?.n,
    0,
  );
  assert.equal(
    db
      .prepare(
        "SELECT solapi_template_id AS approved FROM staff_demo_message_templates WHERE key='manual-delivery'",
      )
      .get()?.approved,
    null,
  );
});

test('a staff preview fixes the recipient, approved copy and private fields; only one provider call and redacted history are saved', async (t) => {
  const { db, env } = fixture();
  t.after(() => db.close());
  let payload: Record<string, unknown> | undefined;
  const post = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    payload = JSON.parse(String(init.body)).messages[0];
    return accepted();
  });
  const preview = await previewShootMessage(env, staff, booking, key, input);
  assert.equal(preview.sendUnavailableReason, null);
  assert.deepEqual(preview.recipient, { name: '수신자', phoneMasked: '010-****-5678' });
  assert.ok(preview.renderedBody.includes(input.다운로드비밀번호));
  const send = () =>
    sendShootMessage(env, staff, booking, key, {
      variables: input,
      previewToken: preview.previewToken,
    });
  db.exec("UPDATE customers SET phone='01087654321' WHERE id='recipient'");
  await assert.rejects(send, { code: 'PREVIEW_CHANGED' });
  db.exec("UPDATE customers SET phone='01012345678' WHERE id='recipient'");
  await assert.rejects(
    sendShootMessage(env, staff, booking, key, {
      variables: { ...input, 다운로드비밀번호: 'different' },
      previewToken: preview.previewToken,
    }),
    { code: 'PREVIEW_CHANGED' },
  );
  assert.equal(post.mock.callCount(), 0);
  await Promise.allSettled([send(), send()]);
  const result = await send();
  assert.equal(result.state, 'accepted');
  assert.equal(post.mock.callCount(), 1);
  assert.equal(payload?.to, '01012345678');
  assert.deepEqual(payload?.kakaoOptions, {
    pfId: 'profile',
    templateId: 'KA01TPtest',
    variables: {
      '#{고객명}': '수신자',
      '#{다운로드링크}': input.다운로드링크,
      '#{다운로드비밀번호}': input.다운로드비밀번호,
    },
    disableSms: true,
  });
  await assert.rejects(completeShootMessage(env, staff, booking, key, input), {
    code: 'MESSAGE_CONFLICT',
  });
  const history = (await shootMessages(env, staff, booking)).items.find(
    (row) => row.id === result.id,
  );
  assert.equal(history?.state, 'accepted');
  for (const secret of Object.values(input)) assert.ok(!history?.body.includes(secret));
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM timeline WHERE reason LIKE '%카카오톡 발송 접수'").get()
      ?.n,
    1,
  );
});

test('customer messages stay blocked while a platform payment awaits staff confirmation', async (t) => {
  const { db, env } = fixture();
  t.after(() => db.close());
  const post = t.mock.method(globalThis, 'fetch', async () => accepted());
  db.exec(`INSERT INTO payments(id,shoot_id,kind,channel,amount,state)
    VALUES('kakao-payment','kakao-booking','base','kmong',95000,'pending')`);
  const preview = await previewShootMessage(env, staff, booking, key, input);
  assert.equal(
    preview.sendUnavailableReason,
    '플랫폼 결제를 확인한 뒤 카카오톡을 발송할 수 있습니다.',
  );
  await assert.rejects(
    sendShootMessage(env, staff, booking, key, {
      variables: input,
      previewToken: preview.previewToken,
    }),
    { code: 'SEND_UNAVAILABLE' },
  );
  assert.equal(post.mock.callCount(), 0);
  db.exec("UPDATE payments SET state='confirmed' WHERE id='kakao-payment'");
  assert.equal(
    (await previewShootMessage(env, staff, booking, key, input)).sendUnavailableReason,
    null,
  );
});

test('missing or unapproved values, non-HTTPS links, customers, fixtures and marketing templates cannot submit', async (t) => {
  const { env, db } = fixture();
  t.after(() => db.close());
  const post = t.mock.method(globalThis, 'fetch', () => {
    throw Error('unexpected send');
  });
  const plain = await previewShootMessage(env, staff, booking, key);
  assert.deepEqual(plain.missingVariables, Object.keys(input));
  await assert.rejects(
    sendShootMessage(env, staff, booking, key, { previewToken: plain.previewToken }),
    { code: 'SEND_UNAVAILABLE' },
  );
  await assert.rejects(completeShootMessage(env, staff, booking, key), {
    code: 'MISSING_VARIABLES',
  });
  await assert.rejects(
    previewShootMessage(env, staff, booking, key, { 다운로드링크: 'http://example.test' }),
    { code: 'INVALID_URL' },
  );
  await assert.rejects(previewShootMessage(env, staff, booking, key, { 고객명: '변경' }), {
    code: 'INVALID_VARIABLES',
  });
  await assert.rejects(
    shootMessages(
      env,
      { kind: 'customer', id: 'recipient', name: '고객', role: 'customer', shootId: booking },
      booking,
    ),
    { code: 'FORBIDDEN' },
  );
  const preview = await previewShootMessage(env, staff, booking, key, input);
  db.exec("UPDATE message_templates SET solapi_template_id=NULL WHERE key='manual-delivery'");
  await assert.rejects(
    sendShootMessage(env, staff, booking, key, {
      variables: input,
      previewToken: preview.previewToken,
    }),
    { code: 'PREVIEW_CHANGED' },
  );
  db.exec("UPDATE template_settings SET rules_json=NULL WHERE template_key='manual-kmong-review'");
  assert.ok(
    !(await shootMessages(env, staff, booking)).templates.some(
      (t) => t.key === 'manual-kmong-review',
    ),
  );
  await assert.rejects(
    saveTemplate(env, staff, 'manual-partner-intro', {
      title: '제휴',
      body: '행사',
      active: true,
      solapiTemplateId: 'KA01TPtest',
    }),
    { code: 'MANUAL_ONLY' },
  );
  db.exec(
    "UPDATE template_settings SET rules_json=NULL WHERE template_key='manual-delivery'; UPDATE message_templates SET solapi_template_id='KA01TPtest' WHERE key='manual-delivery'",
  );
  assert.match(
    (await previewShootMessage(env, staff, 'demo-preparation', key, input)).sendUnavailableReason!,
    /체험/,
  );
  const done = await completeShootMessage(env, staff, booking, key, input);
  assert.equal(done.state, 'manually_confirmed');
  assert.ok(
    !String(db.prepare('SELECT body FROM notifications WHERE id=?').get(done.id)?.body).includes(
      input.다운로드비밀번호,
    ),
  );
  await assert.rejects(
    sendShootMessage(env, staff, booking, key, {
      variables: input,
      previewToken: preview.previewToken,
    }),
    { code: 'SEND_UNAVAILABLE' },
  );
  assert.equal(post.mock.callCount(), 0);
});

test('uncertain provider response is retained without marking completion or repeated submission', async (t) => {
  const { db, env } = fixture();
  t.after(() => db.close());
  const post = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('timeout');
  });
  const { previewToken } = await previewShootMessage(env, staff, booking, key, input);
  const submit = () =>
    sendShootMessage(env, staff, booking, key, { variables: input, previewToken });
  await assert.rejects(submit, { code: 'KAKAO_SEND_FAILED' });
  await assert.rejects(submit, { code: 'SEND_UNAVAILABLE' });
  const templates = (await shootMessages(env, staff, booking)).templates;
  assert.equal(templates.find((t) => t.key === key)?.deliveryState, 'unknown');
  assert.equal(templates.find((t) => t.key === key)?.sent, false);
  await assert.rejects(completeShootMessage(env, staff, booking, key, input), {
    code: 'MESSAGE_CONFLICT',
  });
  assert.equal(post.mock.callCount(), 1);
});

test('a definitive provider rejection permits one manual confirmation and retains both histories', async (t) => {
  const { db, env } = fixture();
  t.after(() => db.close());
  const post = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 400 }));
  const { previewToken } = await previewShootMessage(env, staff, booking, key, input);
  const submit = () =>
    sendShootMessage(env, staff, booking, key, { variables: input, previewToken });
  await assert.rejects(submit, { code: 'KAKAO_SEND_FAILED' });
  const done = await completeShootMessage(env, staff, booking, key, input);
  assert.deepEqual(await completeShootMessage(env, staff, booking, key, input), done);
  await assert.rejects(submit, { code: 'SEND_UNAVAILABLE' });
  const data = await shootMessages(env, staff, booking);
  assert.equal(data.templates.find((t) => t.key === key)?.notificationId, done.id);
  assert.deepEqual(data.items.map((row) => row.state).sort(), ['manually_confirmed', 'rejected']);
  assert.equal(post.mock.callCount(), 1);
});
