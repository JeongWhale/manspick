// 담당자별 가능 시간과 일정 저장 시 충돌·권한·버전의 재확인을 검증합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Actor } from '@manspick/contracts';
import { datePlusDays, koreaDate } from '@manspick/domain';
import { start } from '../apps/server/src/booking/start.ts';
import { staffScheduleCalendar } from '../apps/server/src/shoots/staff-schedule.ts';
import { staffDemoEnvironment } from '../apps/server/src/security/staff-fixtures.ts';
import { writeShootAction } from '../apps/server/src/shoots/actions.ts';
import { shootDetail } from '../apps/server/src/shoots/queries.ts';
import { bookedShootId, setup } from './helpers/booking-db.ts';

test('staff schedule uses the assigned director’s shifts, even without a submitted time option', async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const date = datePlusDays(koreaDate(), 10);
  const dateOff = datePlusDays(date, 1);
  const actor: Actor = { id: 'demo-staff', name: '운영', role: 'staff', kind: 'staff' };
  await start(new Request('http://localhost/api/bookings'), env, {
    name: '일정 고객',
    phone: '01091911313',
    packageId: 'one',
    paymentChannel: 'kmong',
    platformNickname: '구매자',
    privacyConsent: true,
    serviceNotificationConsent: true,
    timeOptions: [{ date, time: '11:00' }],
  });
  const shootId = bookedShootId(db, '01091911313');
  const director = String(
    db.prepare('SELECT director_id FROM shoots WHERE id=?').get(shootId)?.director_id,
  );
  db.prepare(
    "INSERT INTO booking_staff(booking_id,staff_id,role,assigned_at) VALUES(?,?,'cs',CURRENT_TIMESTAMP)",
  ).run(shootId, actor.id);
  const notices = () =>
    db
      .prepare(
        "SELECT staff_id,body,delivery_due_at FROM staff_notifications WHERE booking_id=? AND kind='staff_schedule_updated' ORDER BY rowid",
      )
      .all(shootId);
  const availableFrom = new Date(date + 'T13:00:00+09:00').toISOString();
  const availableTo = new Date(date + 'T17:00:00+09:00').toISOString();
  db.prepare('DELETE FROM booking_time_options WHERE booking_id=?').run(shootId);
  await assert.rejects(staffScheduleCalendar(env, actor, shootId), { status: 409 });
  db.prepare('UPDATE surveys SET submitted_at=? WHERE shoot_id=?').run(
    new Date().toISOString(),
    shootId,
  );
  db.prepare('INSERT INTO director_availability VALUES(?,?,?)').run(
    director,
    availableFrom,
    availableTo,
  );
  db.prepare('INSERT INTO director_availability VALUES(?,?,?)').run(
    director,
    availableFrom.replace(date, dateOff),
    availableTo.replace(date, dateOff),
  );
  db.prepare('INSERT INTO director_days_off(director_id,date) VALUES(?,?)').run(director, dateOff);
  const calendar = await staffScheduleCalendar(env, actor, shootId);
  const times = calendar.days
    .find((d) => d.date === date)
    ?.slots.filter((s) => s.available)
    .map((s) => s.time);
  assert.ok(times?.includes('13:00'));
  assert.ok(!times?.includes('11:00'));
  assert.ok(!calendar.days.find((d) => d.date === dateOff)?.slots.some((s) => s.available));
  const body = {
    type: 'set_staff_schedule',
    date,
    time: '13:00',
    location: '서울역',
    revision: calendar.revision,
  };
  const outsider: Actor = { kind: 'staff', role: 'director', id: 'other', name: '타 디렉터' };
  await assert.rejects(staffScheduleCalendar(env, outsider, shootId), { status: 403 });
  await assert.rejects(writeShootAction(env, outsider, shootId, body), { status: 403 });
  await assert.rejects(writeShootAction(env, actor, shootId, { ...body, time: '11:00' }), {
    status: 409,
  });
  const hook = env.DB as unknown as { beforeBatch?: () => Promise<void> };
  // 휴무가 조회 후 저장 직전에 생겨도 새 확정이나 슬롯이 남지 않아야 합니다.
  hook.beforeBatch = async () => {
    delete hook.beforeBatch;
    db.prepare('INSERT INTO director_days_off(director_id,date) VALUES(?,?)').run(director, date);
  };
  await assert.rejects(writeShootAction(env, actor, shootId, body), { status: 409 });
  assert.equal(
    db.prepare('SELECT option_id FROM booking_confirmations WHERE booking_id=?').get(shootId),
    undefined,
  );
  db.prepare('DELETE FROM director_days_off WHERE director_id=? AND date=?').run(director, date);
  assert.equal(notices().length, 0);
  await writeShootAction(env, actor, shootId, body);
  const firstNotices = notices();
  assert.deepEqual(firstNotices.map((n) => n.staff_id).sort(), [director, actor.id].sort());
  for (const notice of firstNotices) {
    assert.match(String(notice.body), /^확정 일정 .+13:00 · 서울역$/);
    assert.equal(notice.delivery_due_at, null);
  }
  const detail = await shootDetail(env, actor, shootId, false);
  assert.equal(detail.startsAt, availableFrom);
  assert.equal(detail.confirmedSchedule?.location, '서울역');
  assert.equal(detail.timeOptions?.length, 0);
  assert.equal(
    db.prepare('SELECT director_id FROM slots WHERE shoot_id=?').get(shootId)?.director_id,
    director,
  );
  const next = await staffScheduleCalendar(env, actor, shootId);
  assert.ok(
    next.days.find((d) => d.date === date)?.slots.find((s) => s.time === '13:00')?.available,
  );
  await assert.rejects(writeShootAction(env, actor, shootId, { ...body, location: '시청' }), {
    status: 409,
  });
  assert.equal(notices().length, 2);
  await writeShootAction(env, actor, shootId, {
    ...body,
    location: '시청',
    revision: next.revision,
  });
  const changes = notices().slice(2);
  assert.deepEqual(changes.map((n) => n.staff_id).sort(), [director, actor.id].sort());
  for (const notice of changes)
    assert.match(String(notice.body), /^변경 전 .+13:00 · 서울역 → 변경 후 .+13:00 · 시청$/);
  await writeShootAction(env, actor, shootId, {
    ...body,
    location: '시청',
    revision: Number(db.prepare('SELECT version FROM shoots WHERE id=?').get(shootId)?.version),
  });
  assert.equal(notices().length, 4);
  db.prepare("UPDATE shoots SET status='shoot_complete' WHERE id=?").run(shootId);
  await assert.rejects(staffScheduleCalendar(env, actor, shootId), { status: 409 });
});

test('a legacy demo reservation without candidate rows or assignment history can be rescheduled without disturbing a competing shoot', async (t) => {
  const { env, db } = setup();
  t.after(() => db.close());
  const demo = staffDemoEnvironment(env);
  const actor: Actor = { kind: 'staff', role: 'staff', name: '운영', id: 'demo-staff' };
  const id = 'demo-page-prep';
  db.prepare('DELETE FROM staff_demo_booking_confirmations WHERE booking_id=?').run(id);
  db.prepare('DELETE FROM staff_demo_booking_time_options WHERE booking_id=?').run(id);
  db.prepare('DELETE FROM staff_demo_booking_staff WHERE booking_id=?').run(id);
  db.prepare('UPDATE staff_demo_surveys SET submitted_at=NULL WHERE shoot_id=?').run(id);
  const current = new Date(datePlusDays(koreaDate(), 4) + 'T13:00:00+09:00').toISOString();
  db.prepare('UPDATE staff_demo_shoots SET starts_at=?,ends_at=? WHERE id=?').run(
    current,
    new Date(Date.parse(current) + 7200000).toISOString(),
    id,
  );
  // 이전 판매 스냅샷에 소요 시간이 없어도 기존 예약의 실제 촬영 시간을 유지합니다.
  db.prepare('UPDATE staff_demo_orders SET shoot_duration_minutes=NULL WHERE id=?').run(id);
  const calendar = await staffScheduleCalendar(demo, actor, id);
  const day = calendar.days.find((day) => day.slots.some((cell) => cell.available));
  assert.ok(day);
  const time = day.slots.find((cell) => cell.available)!.time;
  const body = {
    type: 'set_staff_schedule',
    date: day.date,
    time,
    location: '새 미팅 장소',
    revision: calendar.revision,
  };
  const startsAt = new Date(day.date + 'T' + time + ':00+09:00').toISOString();
  const sql = 'UPDATE staff_demo_shoots SET starts_at=?,ends_at=?,director_id=? WHERE id=?';
  const other = 'demo-page-survey';
  const hook = env.DB as unknown as { beforeBatch?: () => Promise<void> };
  hook.beforeBatch = async () => {
    delete hook.beforeBatch;
    db.prepare(sql).run(
      startsAt,
      new Date(Date.parse(startsAt) + 7200000).toISOString(),
      'demo-director',
      other,
    );
  };
  await assert.rejects(writeShootAction(demo, actor, id, body), { status: 409 });
  assert.equal(
    db.prepare('SELECT starts_at FROM staff_demo_shoots WHERE id=?').get(id)?.starts_at,
    current,
  );
  db.prepare(sql).run(null, null, null, other);
  await writeShootAction(demo, actor, id, body);
  const notice = db
    .prepare(
      "SELECT staff_id,body FROM staff_demo_staff_notifications WHERE booking_id=? AND kind='staff_schedule_updated'",
    )
    .get(id);
  assert.equal(notice?.staff_id, 'demo-director');
  assert.match(
    String(notice?.body),
    /^변경 전 .+13:00 · 장소 기록 없음 → 변경 후 .+ · 새 미팅 장소$/,
  );
  const detail = await shootDetail(demo, actor, id, false);
  assert.equal(detail.startsAt, startsAt);
  assert.equal(detail.confirmedSchedule?.location, body.location);
  assert.equal(detail.timeOptions?.length, 0);
  const end = db.prepare('SELECT ends_at FROM staff_demo_shoots WHERE id=?').get(id)?.ends_at;
  assert.equal(Date.parse(String(end)) - Date.parse(startsAt), 7200000);
});
