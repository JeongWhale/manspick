// 관리자 알림톡 발송 이력이 전송 원장을 읽기만 하고 대상·종류·상태·시각을 전화번호 없이 보여주는지 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { alimtalkDeliveries } from '../apps/server/src/notifications/delivery-history.ts';
import { setup } from './helpers/booking-db.ts';

const admin = { kind: 'staff', role: 'admin', id: 'demo-admin', name: '관리자' } as const;

test('alimtalk history lists ledger rows newest first with their business target and kind', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  db.exec(`
    INSERT INTO staff_notifications(id,booking_id,staff_id,kind,body)
      VALUES('history-alert','demo-preparation','demo-director','schedule_confirmed','안내');
    INSERT INTO shoot_kakao_messages(id,shoot_id,template_key,actor_id,body,preview_token)
      SELECT 'customer:history',id,(SELECT key FROM message_templates LIMIT 1),'demo-admin','본문','token'
      FROM shoots WHERE id='demo-preparation';
    INSERT INTO solapi_deliveries(delivery_key,request_hash,state,group_id,message_id,code,updated_at) VALUES
      ('staff:history-alert','h1','accepted','G1','M1',NULL,4000),
      ('customer:history','h2','rejected',NULL,NULL,'TEMPLATE_MISMATCH',3000),
      ('booking-link:demo-preparation','h3','retryable',NULL,NULL,'RATE_LIMITED',2000),
      ('signup-code:abc','h4','unknown',NULL,NULL,'TIMEOUT',1000);
  `);
  const director = db.prepare("SELECT name FROM staff WHERE id='demo-director'").get()!.name;
  const customer = db
    .prepare(
      "SELECT c.name,c.phone FROM shoots s JOIN customers c ON c.id=s.customer_id WHERE s.id='demo-preparation'",
    )
    .get()!;
  const template = db.prepare('SELECT title FROM message_templates ORDER BY rowid LIMIT 1').get()!
    .title;
  const before = db.prepare('SELECT * FROM solapi_deliveries ORDER BY delivery_key').all();
  const { items } = await alimtalkDeliveries(env, admin);
  assert.deepEqual(items, [
    {
      deliveryKey: 'staff:history-alert',
      kind: 'staff_schedule_confirmed',
      templateTitle: null,
      targetName: director,
      bookingId: 'demo-preparation',
      state: 'accepted',
      code: null,
      updatedAt: new Date(4000).toISOString(),
    },
    {
      deliveryKey: 'customer:history',
      kind: 'customer_message',
      templateTitle: template,
      targetName: customer.name,
      bookingId: 'demo-preparation',
      state: 'rejected',
      code: 'TEMPLATE_MISMATCH',
      updatedAt: new Date(3000).toISOString(),
    },
    {
      deliveryKey: 'booking-link:demo-preparation',
      kind: 'booking_link',
      templateTitle: null,
      targetName: customer.name,
      bookingId: 'demo-preparation',
      state: 'retryable',
      code: 'RATE_LIMITED',
      updatedAt: new Date(2000).toISOString(),
    },
    {
      deliveryKey: 'signup-code:abc',
      kind: 'signup_code',
      templateTitle: null,
      targetName: null,
      bookingId: null,
      state: 'unknown',
      code: 'TIMEOUT',
      updatedAt: new Date(1000).toISOString(),
    },
  ]);
  assert.doesNotMatch(JSON.stringify(items), new RegExp(String(customer.phone)));
  assert.deepEqual(
    db.prepare('SELECT * FROM solapi_deliveries ORDER BY delivery_key').all(),
    before,
  );
});

test('alimtalk history requires staff and stays empty in the staff demo workspace', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  db.exec(
    "INSERT INTO solapi_deliveries(delivery_key,request_hash,state,updated_at) VALUES('signup-code:x','h','rejected',1)",
  );
  await assert.rejects(
    alimtalkDeliveries(env, {
      kind: 'customer',
      role: 'customer',
      id: 'customer',
      name: '고객',
      shootId: 'demo-preparation',
    }),
    { code: 'FORBIDDEN' },
  );
  assert.deepEqual(await alimtalkDeliveries({ ...env, STAFF_WORKSPACE: 'demo' }, admin), {
    items: [],
  });
});
