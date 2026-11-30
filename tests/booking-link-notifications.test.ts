// 실제 예약 트랜잭션과 가상 알림톡 발송기를 연결해 수신자·링크·재시도를 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { start } from '../apps/server/src/booking/start.ts';
import {
  retryBookingLinkNotifications,
  sendBookingLinkNotification,
} from '../apps/server/src/notifications/booking-link.ts';
import { datePlusDays, koreaDate } from '../packages/domain/src/index.ts';
import { bookedShootId, setup } from './helpers/booking-db.ts';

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
      new Request('https://customer.example.test/api/start', {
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

test('an encrypted notification queued by a previous release can finish its retry', async () => {
  const { db, env, submit, messages, phone } = booking([503, 202]);
  await submit();
  const shootId = bookedShootId(db, phone);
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
