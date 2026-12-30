// 실제 예약 트랜잭션과 가상 알림톡 발송기를 연결해 수신자·링크·재시도를 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { start } from '../apps/server/src/booking/start.ts';
import { act } from '../apps/server/src/shoots/actions.ts';
import {
  retryBookingLinkNotifications,
  sendBookingLinkNotification,
} from '../apps/server/src/notifications/booking-link.ts';
import { datePlusDays, koreaDate } from '../packages/domain/src/index.ts';
import { bookedShootId, setup } from './helpers/booking-db.ts';

const admin = { kind: 'staff', role: 'admin', id: 'demo-admin', name: '관리자' } as const;

function booking(gatewayCodes: number[]) {
  const { db, env } = setup();
  env.LOCAL_DEMO = 'false';
  env.CUSTOMER_APP_ORIGIN = 'https://customer.example.test';
  env.BOOKING_LINK_ENCRYPTION_KEY = btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))),
  );
  const messages: { id: string | null; body: unknown }[] = [];
  env.KAKAO_ALIMTALK = {
    async fetch(request) {
      messages.push({ id: request.headers.get('Idempotency-Key'), body: await request.json() });
      return new Response(null, { status: gatewayCodes.shift() ?? 202 });
    },
  };
  const phone = '01010002468';
  const submit = () =>
    start(
      new Request('https://customer.example.test/api/bookings', {
        headers: { 'X-Manspick-Surface': 'user' },
      }),
      env,
      {
        name: '예약 고객',
        phone,
        packageId: 'one',
        paymentChannel: 'kmong',
        platformNickname: '구매자',
        privacyConsent: true,
        serviceNotificationConsent: true,
        timeOptions: [{ date: datePlusDays(koreaDate(new Date()), 14), time: '11:00' }],
      },
    );
  return { db, env, phone, submit, messages };
}

test('new and repeated orders never issue or enqueue a personal link even with a gateway configured', async () => {
  const { db, env, submit, messages } = booking([]);
  const receipt = await submit();
  assert.equal(receipt.bookingStatus, undefined);
  for (const result of [receipt, await submit()]) {
    assert.equal('localAccess' in result || 'bookingAccess' in result, false);
  }
  assert.equal(db.prepare('SELECT shoot_id FROM booking_link_notifications').get(), undefined);
  await retryBookingLinkNotifications(env);
  assert.equal(messages.length, 0);
});

async function enqueueLegacyLink(
  { db, env, submit, phone }: ReturnType<typeof booking>,
  confirmPayment = true,
) {
  await submit();
  const shootId = bookedShootId(db, phone);
  if (confirmPayment) await act(env, admin, shootId, { type: 'confirm_platform_payment' });
  const message = {
    template: 'booking_received',
    to: phone,
    variables: { url: 'https://customer.example.test/user/legacy' },
  };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    Uint8Array.from(atob(env.BOOKING_LINK_ENCRYPTION_KEY!), (c) => c.charCodeAt(0)),
    'AES-GCM',
    false,
    ['encrypt'],
  );
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(shootId) },
    key,
    encoder.encode(JSON.stringify(message)),
  );
  const payload = btoa(String.fromCharCode(...iv, ...new Uint8Array(encrypted)));
  db.prepare(
    "INSERT INTO booking_link_notifications(shoot_id,state,payload) VALUES(?,'pending',?)",
  ).run(shootId, payload);
  return { shootId, message };
}

test('a queued booking link waits until staff confirm the platform payment', async (t) => {
  const fixture = booking([]);
  const { db, env, messages } = fixture;
  t.after(() => db.close());
  const { shootId, message } = await enqueueLegacyLink(fixture, false);
  await retryBookingLinkNotifications(env);
  assert.equal(await sendBookingLinkNotification(env, shootId), 'pending');
  assert.equal(messages.length, 0);
  await act(env, admin, shootId, { type: 'confirm_platform_payment' });
  await retryBookingLinkNotifications(env);
  assert.deepEqual(messages, [{ id: shootId, body: message }]);
});

test('an encrypted notification queued by a previous release can finish its retry', async (t) => {
  const fixture = booking([503, 202]);
  const { db, env, messages } = fixture;
  t.after(() => db.close());
  const { shootId, message } = await enqueueLegacyLink(fixture);
  await retryBookingLinkNotifications(env);
  assert.deepEqual(messages, [{ id: shootId, body: message }]);
  assert.equal(db.prepare('SELECT state FROM booking_link_notifications').get()?.state, 'pending');
  db.exec('UPDATE booking_link_notifications SET next_attempt_at=0');
  await Promise.all([
    sendBookingLinkNotification(env, shootId),
    retryBookingLinkNotifications(env),
  ]);
  assert.deepEqual(messages[1], messages[0]);
  assert.equal(messages.length, 2);
  const row = db.prepare('SELECT state,payload FROM booking_link_notifications').get();
  assert.equal(row?.state, 'accepted');
  assert.equal(row?.payload, null);
});

test('Solapi processes an existing encrypted booking link and retains the provider across retries', async (t) => {
  const fixture = booking([]);
  const { db, env, messages } = fixture;
  t.after(() => db.close());
  const { shootId, message } = await enqueueLegacyLink(fixture);
  const gateway = env.KAKAO_ALIMTALK;
  delete env.KAKAO_ALIMTALK;
  Object.assign(env, {
    SOLAPI_API_KEY: 'test-key',
    SOLAPI_API_SECRET: 'test-secret',
    SOLAPI_PF_ID: 'KA01PF-test',
    SOLAPI_TEMPLATE_BOOKING_RECEIVED: 'KA01TP-booking',
  });
  const sent: {
    to: string;
    kakaoOptions: { templateId: string; variables: Record<string, string> };
  }[] = [];
  const transport = t.mock.method(
    globalThis,
    'fetch',
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const payload = await new Request(input, init).json<{ messages: typeof sent }>();
      sent.push(...payload.messages);
      if (sent.length === 1)
        return Response.json({ errorCode: 'TooManyRequests' }, { status: 429 });
      return Response.json({
        failedMessageList: [],
        groupInfo: { groupId: 'G4V-test', count: { registeredSuccess: 1, registeredFailed: 0 } },
        messageList: [{ messageId: 'M4V-test', statusCode: '2000' }],
      });
    },
  );
  env.CUSTOMER_TEST = true;
  await retryBookingLinkNotifications(env);
  assert.equal(transport.mock.callCount(), 0);
  delete env.CUSTOMER_TEST;
  assert.equal(await sendBookingLinkNotification(env, shootId), 'pending');
  db.exec('UPDATE booking_link_notifications SET next_attempt_at=0');
  env.KAKAO_ALIMTALK = gateway;
  await retryBookingLinkNotifications(env);
  await retryBookingLinkNotifications(env);
  assert.equal(messages.length, 0);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].to, message.to);
  assert.equal(sent[0].kakaoOptions.templateId, 'KA01TP-booking');
  assert.deepEqual(sent[0].kakaoOptions.variables, { '#{url}': message.variables.url });
  assert.deepEqual(sent[1], sent[0]);
  const row = db
    .prepare('SELECT state,payload,delivery_provider FROM booking_link_notifications')
    .get();
  assert.equal(row?.state, 'accepted');
  assert.equal(row?.delivery_provider, 'solapi');
  assert.equal(row?.payload, null);
});
