// 확정 전 최초 설문 제출만 현재 담당 디렉터의 내 알림에 한 번 기록되는지 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Actor } from '@manspick/contracts';
import { writeShootAction } from '../apps/server/src/shoots/actions.ts';
import { setup } from './helpers/booking-db.ts';

test('only the first submitted survey of an unconfirmed shoot notifies its director', async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const booking = 'demo-payment';
  const customer: Actor = {
    kind: 'customer',
    role: 'customer',
    id: 'demo-customer-1',
    name: '고객',
    shootId: booking,
  };
  const answers = {
    age: 30,
    style: '캐주얼',
    motivation: '새 프로필',
    purposes: ['비즈니스'],
    selector: 'customer',
    referral: '네이버 검색',
    reviewParticipation: false,
    safetyRead: true,
  };
  const save = (submit: boolean, inputs = answers) =>
    writeShootAction(env, customer, booking, {
      type: 'save_survey',
      answers: inputs,
      pageDone: [1, 2, 3, 4],
      submit,
    });
  const notices = db.prepare(
    "SELECT staff_id,delivery_due_at FROM staff_notifications WHERE booking_id=? AND kind='survey_submitted'",
  );
  db.prepare('UPDATE shoots SET survey_due_at=NULL WHERE id=?').run(booking);
  await assert.rejects(save(true), { code: 'FACE_PHOTO_REQUIRED' });
  db.prepare(
    "INSERT INTO uploads(id,shoot_id,kind,object_key,name,content_type,size,uploaded_by) VALUES('portrait',?,'survey','portrait','얼굴 사진','image/jpeg',1,?)",
  ).run(booking, booking);
  await save(true);
  // 최초 제출이라도 기존 고정 일정이 있으면 일정 확정 요청을 보내지 않습니다.
  assert.equal(notices.all(booking).length, 0);

  db.prepare('UPDATE surveys SET submitted_at=NULL WHERE shoot_id=?').run(booking);
  db.prepare('UPDATE shoots SET starts_at=NULL,ends_at=NULL WHERE id=?').run(booking);
  db.prepare(
    "INSERT INTO booking_staff(booking_id,staff_id,role,assigned_at) VALUES(?,'demo-staff','cs',CURRENT_TIMESTAMP)",
  ).run(booking);
  await save(false);
  assert.equal(notices.all(booking).length, 0);
  await save(true);
  await save(true);
  await save(true, { ...answers, style: '정장' });
  assert.deepEqual(
    notices.all(booking).map((row) => ({ ...row })),
    [{ staff_id: 'demo-director', delivery_due_at: null }],
  );
});
