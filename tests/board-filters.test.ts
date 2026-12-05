// 보드 옵션이 실제 주문 스냅샷과 권한 범위를 따르고 기존 검색 조건과 함께 동작하는지 확인합니다.
import assert from 'node:assert/strict';
import { LocalD1, LocalStatement } from './helpers/local-d1.ts';
import test from 'node:test';
import { SHOOT_SELECT } from '../apps/server/src/shoots/access.ts';
import { assignmentOptions } from '../apps/server/src/shoots/assignment.ts';
import { assignBooking } from '../apps/server/src/shoots/booking-resources.ts';
import { listBoardShoots, listShoots, shootDetail } from '../apps/server/src/shoots/queries.ts';
import { hash } from '../apps/server/src/security/crypto.ts';
import type { Env } from '../apps/server/src/runtime/env.ts';
import { handleRequest } from './helpers/server.ts';

test('list search and director groups filter all scoped bookings before paging', async (t) => {
  const { env, database } = setup();
  t.after(() => database.close());
  database.exec(`
    WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<4001)
    INSERT INTO shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount,created_at)
    SELECT 'large-'||n,customer_id,'large-hash-'||n,'follow_up',package_id,package_snapshot,total_amount,'2030-01-01'
    FROM seq CROSS JOIN shoots WHERE id='demo-preparation';
    UPDATE shoots SET starts_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id='demo-preparation';
    INSERT INTO shoot_workspace(shoot_id,profile_json) VALUES('large-1','{"bookingName":"옛 예약 이름"}')
    ON CONFLICT(shoot_id) DO UPDATE SET profile_json=excluded.profile_json;
  `);
  const employee = { kind: 'staff', role: 'staff', id: 'demo-staff', name: '운영' } as const;
  const result = await listShoots(env, employee, false, { search: '옛 예약', pageSize: 20 });
  assert.deepEqual(
    result.shoots.map((s) => s.id),
    ['large-1'],
  );
  assert.equal(result.nextCursor, undefined);
  const directorId = database
    .prepare('SELECT director_id FROM shoots WHERE id=?')
    .get('demo-preparation')!.director_id as string;
  const director = { kind: 'staff', role: 'director', id: directorId, name: '담당자' } as const;
  assert.equal((await listShoots(env, director, false, { search: '옛 예약' })).shoots.length, 1);
  assert.equal(
    (await listShoots(env, director, false, { mine: true, search: '옛 예약' })).shoots.length,
    0,
  );
  const page = await listShoots(env, director, false, { mine: true, group: 'today', pageSize: 1 });
  assert.equal(page.shoots.length, 1);
  assert.ok(page.groupCounts!.today >= 1);
  assert.ok(page.groupCounts!.week >= page.groupCounts!.today);
});

test('담당 촬영은 모든 페이지에서 오늘, 확정 대기, 예정, 후속 업무, 완료 순서를 유지한다', async (t) => {
  const { env, database } = setup();
  t.after(() => database.close());
  database.exec(`
    INSERT INTO staff(id,name,email,role) VALUES('priority-director','정렬 테스트','priority@example.test','director');
    CREATE TEMP TABLE cases(id TEXT,status TEXT,day TEXT,registered TEXT);
    INSERT INTO cases VALUES
      ('today-am','shoot_day','now','2020-01-01'),('today-pm','shoot_day','now','2020-01-01'),
      ('confirm-old','booking_confirmed',NULL,'2020-02-01'),('confirm-new','booking_confirmed',NULL,'2020-03-01'),
      ('soon','preparing','+1 day','2020-04-01'),('later','preparing','+2 days','2020-05-01'),
      ('post-old','shoot_complete','-8 days','2020-07-01'),('post-new','delivered','-4 days','2020-07-01'),
      ('done-old','review_confirmed','-10 days','2020-09-01'),('done-new','follow_up','-7 days','2020-08-01'),
      ('done-undated','follow_up',NULL,'2019-01-01'),('unpaid','payment_pending',NULL,'2019-03-01');
    INSERT INTO customers(id,name,phone)
      SELECT id,id,printf('0105555%04d',rowid) FROM cases;
    INSERT INTO shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount,director_id,starts_at,created_at)
    SELECT cases.id,cases.id,cases.id,cases.status,package_id,package_snapshot,total_amount,'priority-director',
           CASE WHEN cases.day='now' THEN date('now','+9 hours') || CASE cases.id WHEN 'today-am' THEN 'T09:00:00+09:00' ELSE 'T14:00:00+09:00' END
           ELSE date('now','+9 hours',cases.day) || 'T12:00:00+09:00' END,registered
      FROM cases CROSS JOIN shoots WHERE shoots.id='demo-preparation';
    INSERT INTO payments(id,shoot_id,kind,channel,state,amount)
      SELECT 'pay-'||id,id,'base','bank','confirmed',total_amount FROM shoots
      WHERE director_id='priority-director' AND id!='unpaid';
  `);
  const actor = {
    kind: 'staff',
    role: 'director',
    id: 'priority-director',
    name: '정렬 테스트',
  } as const;
  const filters = { mine: true, group: 'all', pageSize: 3 };
  const entries: string[][] = [];
  let cursor: string | undefined;
  do {
    const page = await listShoots(env, actor, false, { ...filters, cursor });
    for (const row of page.shoots) entries.push([row.id, row.schedulePriority ?? '']);
    cursor = page.nextCursor;
    assert.ok(entries.length <= 12, '커서가 같은 예약을 반복하지 않아야 합니다');
  } while (cursor);
  assert.deepEqual(entries, [
    ['today-am', 'today'],
    ['today-pm', 'today'],
    ['confirm-old', 'confirm'],
    ['confirm-new', 'confirm'],
    ['soon', 'scheduled'],
    ['later', 'scheduled'],
    ['post-old', 'followUp'],
    ['post-new', 'followUp'],
    ['done-new', 'complete'],
    ['done-old', 'complete'],
    ['done-undated', 'complete'],
    ['unpaid', 'other'],
  ]);
});

test('customer search pages distinct customers by their newest matching reservation', async (t) => {
  const { env, database } = setup();
  t.after(() => database.close());
  database.exec(`
    WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<21)
    INSERT INTO customers(id,name,phone)
    SELECT 'same-name-'||n,'동명이인',printf('010%04d1002',n) FROM seq;
    WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<21)
    INSERT INTO shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount,created_at)
    SELECT printf('recent-%02d',n), 'same-name-'||n, 'recent-hash-'||n, 'follow_up', package_id,
           package_snapshot,total_amount,'2099-01-01'
    FROM seq CROSS JOIN shoots WHERE id='demo-preparation';
    INSERT INTO shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount,created_at)
    SELECT 'older-hybrid','same-name-21','older-hash','follow_up',package_id,package_snapshot,total_amount,'2000-01-01'
    FROM shoots WHERE id='demo-preparation';
    INSERT INTO shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount,created_at)
    SELECT 'newer-one','same-name-21','newer-hash','follow_up',package_id,package_snapshot,total_amount,'2100-01-01'
    FROM shoots WHERE id='demo-payment';
    INSERT INTO shoot_workspace(shoot_id,profile_json) VALUES('older-hybrid','{"bookingName":"과거 예약명"}');
  `);
  const staff = { kind: 'staff', role: 'staff', id: 'demo-staff', name: '운영' } as const;
  const filters = {
    packageId: 'hybrid',
    search: ' 1002 ',
    pageSize: 20,
    includePackages: true,
    distinctCustomers: true,
  };
  const firstPage = await listShoots(env, staff, false, filters);
  assert.equal(firstPage.shoots.length, 20);
  assert.equal(firstPage.shoots[0]!.id, 'recent-21');
  assert.ok(firstPage.shoots.every((s) => s.phoneMasked === '010-****-1002'));
  assert.ok(firstPage.packages?.some((p) => p.id === 'one' && p.name === '원'));
  assert.ok(firstPage.nextCursor);
  const more = await listShoots(env, staff, false, { ...filters, cursor: firstPage.nextCursor });
  assert.deepEqual(
    more.shoots.map((s) => s.id),
    ['recent-01', 'demo-preparation'],
  );
  assert.equal(more.nextCursor, undefined);
  const byName = await listShoots(env, staff, false, { ...filters, search: '과거 예약명' });
  assert.deepEqual(
    byName.shoots.map((shoot) => shoot.id),
    ['older-hybrid'],
  );
  const allPackages = await listShoots(env, staff, false, { ...filters, packageId: undefined });
  assert.equal(allPackages.shoots[0]?.id, 'newer-one');
  const allBookings = await listShoots(env, staff, false, {
    ...filters,
    distinctCustomers: false,
    pageSize: 200,
  });
  assert.ok(allBookings.shoots.some((shoot) => shoot.id === 'older-hybrid'));
  for (const search of ['01000001002', '010-', '0000']) {
    assert.equal((await listShoots(env, staff, false, { ...filters, search })).shoots.length, 0);
  }
  const own = { kind: 'customer', role: 'customer', id: 'demo-payment', name: '고객' } as const;
  const scoped = await listShoots(env, own, false, filters);
  assert.deepEqual(scoped.shoots, []);
  assert.deepEqual(
    scoped.packages?.map(({ id, name }) => [id, name]),
    [['one', '원']],
  );
});

test('customer search pages the confirmed Seoul shoot date before selecting each customer', async (t) => {
  const { env, database } = setup();
  t.after(() => database.close());
  database.exec(`
    UPDATE shoots SET starts_at=NULL;
    UPDATE shoots SET starts_at='2026-12-01T14:59:59Z',created_at='2099-01-01' WHERE id='demo-preparation';
    INSERT INTO shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount,created_at,starts_at)
    SELECT 'older-scheduled',customer_id,'older-scheduled-hash','follow_up',package_id,package_snapshot,total_amount,
           '2020-01-01','2026-12-01T15:00:00Z' FROM shoots WHERE id='demo-preparation';
    UPDATE shoots SET starts_at='2026-12-01T15:00:00Z' WHERE id='demo-payment';
    INSERT INTO booking_time_options(id,booking_id,starts_at) VALUES
      ('pending-date','demo-payment','2026-12-01T15:00:00Z'),
      ('confirmed-date','demo-selection','2026-12-02T14:59:59Z');
    INSERT INTO booking_confirmations(booking_id,option_id,confirmed_by_staff_id,location,confirmed_at,occupancy_starts_at,occupancy_ends_at)
    VALUES('demo-selection','confirmed-date','demo-director','스튜디오','2026-11-01T00:00:00Z','2026-12-02T14:59:59Z','2026-12-02T16:59:59Z');
    UPDATE shoots SET starts_at='2026-12-02T15:00:00Z' WHERE id='demo-result';
  `);
  const staff = { kind: 'staff', role: 'staff', id: 'demo-staff', name: '운영' } as const;
  const filters = { shootDate: '2026-12-02', distinctCustomers: true, pageSize: 1 };
  const first = await listShoots(env, staff, false, filters);
  assert.equal(first.shoots[0]?.id, 'demo-selection');
  assert.equal(first.shoots[0]?.startsAt, '2026-12-02T14:59:59Z');
  assert.ok(first.nextCursor);
  const more = await listShoots(env, staff, false, { ...filters, cursor: first.nextCursor });
  assert.deepEqual(
    more.shoots.map((shoot) => shoot.id),
    ['older-scheduled'],
  );
  assert.equal(more.nextCursor, undefined);
  const combined = { ...filters, packageId: 'hybrid', search: '1002' };
  const result = await listShoots(env, staff, false, combined);
  assert.equal(result.shoots[0]?.id, 'older-scheduled');
  const own = { kind: 'customer', role: 'customer', id: 'demo-preparation', name: '고객' } as const;
  assert.deepEqual((await listShoots(env, own, false, combined)).shoots, []);
});

test('only operators can read a booking’s assignment choices without loading the weekly schedule', async (t) => {
  const { env, database } = setup();
  t.after(() => database.close());
  const employee = { kind: 'staff', role: 'staff', id: 'demo-staff', name: '운영' } as const;
  const options = await assignmentOptions(env, employee, 'demo-preparation');
  assert.ok(options.candidates.length > 0);
  assert.ok(options.operators.some((p) => p.id === employee.id));
  assert.deepEqual(Object.keys(options).sort(), [
    'candidates',
    'directorId',
    'operators',
    'revision',
  ]);
  await assert.rejects(
    assignmentOptions(env, { ...employee, kind: 'customer', role: 'customer' }, 'demo-preparation'),
    { code: 'FORBIDDEN' },
  );
  await assert.rejects(assignmentOptions(env, employee, 'missing'), { code: 'NOT_FOUND' });
});

test('assignment writes return the committed timeline event and refresh candidates only on request', async (t) => {
  const { env, database } = setup();
  t.after(() => database.close());
  const employee = { kind: 'staff', id: 'demo-admin', name: '대표', role: 'admin' } as const;
  const revision = (await assignmentOptions(env, employee, 'demo-preparation')).revision;
  const body = { csId: 'demo-admin', reason: '고객 문의 담당', revision };
  await assert.rejects(
    assignBooking(
      env,
      { ...employee, kind: 'customer', role: 'customer' },
      'demo-preparation',
      body,
    ),
    { code: 'FORBIDDEN' },
  );
  const [changed, simultaneous] = await Promise.all([
    assignBooking(env, employee, 'demo-preparation', body),
    assignBooking(env, employee, 'demo-preparation', body),
  ]);
  assert.deepEqual(simultaneous, changed);
  const replayed = await assignBooking(env, employee, 'demo-preparation', body);
  assert.deepEqual(replayed, changed);
  await assert.rejects(
    assignBooking(env, employee, 'demo-preparation', { ...body, reason: '오래된 화면' }),
    { code: 'ASSIGNMENT_CONFLICT' },
  );
  assert.deepEqual(Object.keys(changed).sort(), [
    'directorId',
    'directorName',
    'event',
    'revision',
  ]);
  assert.match(changed.event.reason, /고객 문의 담당/);
  assert.equal(
    database.prepare('SELECT reason FROM timeline WHERE id=?').get(changed.event.id)?.reason,
    changed.event.reason,
  );
  const withCandidates = await assignBooking(
    env,
    employee,
    'demo-preparation',
    { ...body, revision: changed.revision, reason: '직원 교대 확인' },
    true,
  );
  assert.ok(withCandidates.assignmentCandidates?.length);
  assert.equal(withCandidates.revision, changed.revision + 1);
});

function setup() {
  const d1 = new LocalD1();
  const env = { DB: d1 as unknown as D1Database, BUCKET: {} as R2Bucket } satisfies Env;
  return { database: d1.database, env };
}

test('shoot summaries and recent timeline entries use booking-specific indexes', (context) => {
  const { database } = setup();
  context.after(() => database.close());
  const summary = `${SHOOT_SELECT} WHERE s.id=?`;
  const recentEvents =
    'SELECT id FROM timeline WHERE shoot_id=? ORDER BY created_at DESC LIMIT 100';
  const shootId = 'demo-payment';
  const shoot = database.prepare(summary).get(shootId);
  assert.equal(shoot?.payment_state, 'confirmed');
  assert.equal(shoot?.pending_notifications, 1);
  assert.equal(database.prepare(summary).get('demo-preparation')?.payment_state, 'confirmed');
  assert.deepEqual(
    database
      .prepare(recentEvents)
      .all(shootId)
      .map((event) => event.id),
    ['demo-timeline-demo-payment'],
  );

  function queryPlan(query: string) {
    return database
      .prepare(`EXPLAIN QUERY PLAN ${query}`)
      .all(shootId)
      .map((row) => row.detail)
      .join('\n');
  }

  const summaryPlan = queryPlan(summary);
  assert.match(summaryPlan, /SEARCH payments .*payments_shoot_kind/);
  assert.match(summaryPlan, /SEARCH notifications .*notifications_pending_shoot/);
  const eventsPlan = queryPlan(recentEvents);
  assert.match(eventsPlan, /SEARCH booking_events .*booking_events_booking_created/);
  assert.doesNotMatch(eventsPlan, /TEMP B-TREE/);
});

test('operator board paginates all shootings with independent counts and search facets', async () => {
  const { database, env } = setup();
  try {
    database.exec(`
      WITH RECURSIVE sequence(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM sequence WHERE n<205)
      INSERT INTO shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount,starts_at,created_at)
      SELECT printf('old-%03d',n),customer_id,'test-old-hash-'||n,'follow_up',package_id,package_snapshot,total_amount,
             CASE WHEN n%4=0 THEN '2025-01-01T00:00:00Z' ELSE '2025-01-02T00:00:00Z' END,'2025-01-01 00:00:00'
      FROM sequence CROSS JOIN shoots WHERE id='demo-preparation';
      UPDATE shoots SET starts_at='2026-11-05T15:00:00Z' WHERE id='demo-preparation';
      UPDATE shoots SET starts_at='2026-11-05T14:59:59Z' WHERE id='demo-payment';
      UPDATE shoots SET starts_at='2026-11-12T15:00:00Z' WHERE id IN ('demo-selection','demo-result');
      INSERT OR REPLACE INTO shoot_addons(shoot_id,addon_id,name,quantity,unit_price)
      VALUES ('demo-preparation','hair','예약 당시 헤어',1,70000);
      INSERT INTO notifications(id,shoot_id,kind,body,send_at)
      VALUES ('board-test-message','demo-preparation','test','test','2026-11-05T15:00:00Z'),
             ('board-test-message-2','demo-preparation','test','test','2026-11-06T15:00:00Z');
    `);
    const operator = { kind: 'staff', role: 'admin', id: 'demo-admin', name: '대표' } as const;
    const now = new Date('2026-11-06T00:00:00Z');
    const result = await listBoardShoots(env, operator, new URLSearchParams('page=1'), now);
    assert.ok(result.shoots.some((item) => item.id === 'demo-preparation'));
    assert.equal(result.counts.total, 205 + 4);
    assert.equal(result.pageSize, 50);
    assert.equal(result.shoots.length, 50);
    assert.equal(result.counts.today, 1);
    assert.equal(result.counts.pendingTemplates, 3);
    assert.equal(result.counts.pendingTemplateShoots, 2);
    assert.equal(result.matchesByStage[5], 205);
    const last = await listBoardShoots(env, operator, new URLSearchParams('page=9999'), now);
    assert.equal(last.page, Math.ceil(result.counts.total / result.pageSize));
    assert.equal(last.shoots.length, 9);
    assert.ok(!last.shoots.some((item) => result.shoots.some((first) => first.id === item.id)));
    assert.deepEqual(last.counts, result.counts);
    const kanban = await listBoardShoots(env, operator, new URLSearchParams('kanban=true'), now);
    assert.deepEqual(
      new Set(kanban.shoots.map((shoot) => shoot.boardStage)),
      new Set([3, 4, 5, 6]),
    );
    const followups = (page: number) =>
      listBoardShoots(
        env,
        operator,
        new URLSearchParams({ kanban: 'true', search: '후속관리중', page: String(page) }),
        now,
      );
    const pageOne = await followups(1);
    const pageTwo = await followups(2);
    const earliest = '2025-01-01T00:00:00Z';
    assert.ok(pageOne.shoots.every((shoot) => shoot.startsAt === earliest));
    assert.equal(pageTwo.shoots[0]?.startsAt, earliest);
    assert.ok(pageTwo.shoots.slice(1).every((shoot) => shoot.startsAt === '2025-01-02T00:00:00Z'));
    assert.equal(new Set([...pageOne.shoots, ...pageTwo.shoots].map(({ id }) => id)).size, 100);
    const filtered = await listBoardShoots(
      env,
      operator,
      new URLSearchParams({
        scope: 'today',
        pending: 'true',
        addonId: 'hair',
        search: '촬영 준비중 010-****-1002',
        packageId: 'hybrid',
        director: '정디렉터',
      }),
      now,
    );
    assert.deepEqual(
      filtered.shoots.map((item) => item.id),
      ['demo-preparation'],
    );
    assert.equal(filtered.totalMatches, 1);
    assert.deepEqual(filtered.matchesByStage, [0, 0, 1, 0, 0, 0]);
    assert.deepEqual(filtered.counts, result.counts);
    assert.deepEqual(filtered.facets, result.facets);
    assert.ok(
      result.facets.addons.some((item) => item.id === 'hair' && item.name === '예약 당시 헤어'),
    );
    const find = async (query: string) =>
      (await listBoardShoots(env, operator, new URLSearchParams(query), now)).shoots.map(
        (item) => item.id,
      );
    const pending = await listBoardShoots(env, operator, new URLSearchParams('pending=true'), now);
    assert.equal(pending.totalMatches, result.counts.pendingTemplateShoots);
    assert.deepEqual(
      Object.fromEntries(pending.shoots.map((shoot) => [shoot.id, shoot.pendingNotifications])),
      { 'demo-payment': 1, 'demo-preparation': 2 },
    );
    assert.deepEqual(await find('kanban=true&pending=true'), ['demo-preparation', 'demo-payment']);
    assert.deepEqual(await find('scope=week'), ['demo-preparation']);
    assert.deepEqual(await find('search=01000001002'), []);
    const first = await listShoots(env, operator);
    assert.equal(first.shoots.length, 200);
    assert.ok(first.shoots.some((item) => item.id === 'demo-preparation'));
    assert.ok(first.nextCursor);
    const second = await listShoots(env, operator, false, { cursor: first.nextCursor });
    assert.equal(second.shoots.length, 9);
    assert.equal(second.nextCursor, undefined);
    assert.equal(new Set([...first.shoots, ...second.shoots].map(({ id }) => id)).size, 209);
  } finally {
    database.close();
  }
});

test('historical requests are absent from board counts and shoot details', async (t) => {
  const { database, env } = setup();
  t.after(() => database.close());
  database.exec(
    "INSERT INTO requests(id,shoot_id,type,state) VALUES('old-deposit','demo-payment','deposit','new')",
  );
  const actor = { kind: 'staff', role: 'staff', id: 'demo-staff', name: '운영' } as const;
  const board = await listBoardShoots(env, actor, new URLSearchParams());
  assert.equal('depositRequests' in board.counts, false);
  assert.equal('requests' in (await shootDetail(env, actor, 'demo-payment')), false);
});

test('board reports profile completion from each booking survey submission', async (context) => {
  const { database, env } = setup();
  context.after(() => database.close());
  database.exec(`
    DELETE FROM booking_surveys WHERE booking_id='demo-selection';
    UPDATE booking_surveys SET submitted_at=NULL WHERE booking_id='demo-preparation';
  `);
  const actor = { kind: 'staff', role: 'admin', id: 'demo-admin', name: '대표' } as const;
  const { shoots } = await listBoardShoots(env, actor, new URLSearchParams());
  const profile = (id: string) => shoots.find((shoot) => shoot.id === id)?.profileSubmitted;
  assert.equal(profile('demo-selection'), false);
  assert.equal(profile('demo-preparation'), false);
  assert.equal(profile('demo-result'), true);
});

test('kanban orders waiting bookings by age and scheduled bookings by shoot time within each stage', async (context) => {
  const { database, env } = setup();
  context.after(() => database.close());
  const operator = { kind: 'staff', role: 'admin', id: 'demo-admin', name: '대표' } as const;
  const boardOn = (date: string) =>
    listBoardShoots(env, operator, new URLSearchParams('kanban=true'), new Date(date));
  const stageIds = async (stage: number, date: string) => {
    const board = await boardOn(date);
    return board.shoots.filter((shoot) => shoot.boardStage === stage).map(({ id }) => id);
  };
  const beforeShoot = '2026-11-01T00:00:00Z';
  const shootDay = '2026-11-03T00:00:00Z';
  database.exec(`
    UPDATE shoots SET status='preparing',starts_at=NULL,created_at=CASE id
      WHEN 'demo-payment' THEN '2026-10-01T00:30:00+09:00' WHEN 'demo-result' THEN '2026-09-30T16:00:00Z'
      WHEN 'demo-selection' THEN '2026-10-03' ELSE '2026-10-04' END;
    UPDATE bookings SET created_at=(SELECT created_at FROM shoots WHERE id=bookings.id);
    UPDATE payments SET state='confirmed' WHERE kind='base';
    UPDATE shoots SET starts_at='2030-01-01T04:00:00Z' WHERE id='demo-payment';
    INSERT INTO booking_time_options(id,booking_id,starts_at)
    VALUES('sort-option','demo-payment','2026-11-03T09:00:00+09:00');
  `);
  assert.deepEqual(await stageIds(1, beforeShoot), [
    'demo-payment',
    'demo-result',
    'demo-selection',
    'demo-preparation',
  ]);

  database.exec(`
    INSERT INTO booking_confirmations(booking_id,option_id,confirmed_by_staff_id,location,confirmed_at,occupancy_starts_at,occupancy_ends_at)
    VALUES('demo-payment','sort-option','demo-director','스튜디오','2026-11-01T00:00:00Z','2026-11-03T00:00:00Z','2026-11-03T01:00:00Z');
    UPDATE shoots SET starts_at='2026-11-03T00:30:00Z' WHERE id='demo-selection';
    UPDATE shoots SET starts_at='2026-11-03T01:00:00Z' WHERE id='demo-preparation';
  `);
  const scheduled = ['demo-payment', 'demo-selection', 'demo-preparation'];
  assert.deepEqual(await stageIds(2, beforeShoot), scheduled);
  const confirmed = (await boardOn(beforeShoot)).shoots.find(
    (shoot) => shoot.id === 'demo-payment',
  );
  assert.equal(confirmed?.startsAt, '2026-11-03T09:00:00+09:00');

  database.exec(`
    UPDATE shoots SET starts_at='2026-11-03T00:00:00Z' WHERE id='demo-preparation';
    INSERT INTO shoot_workspace(shoot_id,profile_json) VALUES('demo-preparation','{"bookingName":"강한결"}')
    ON CONFLICT(shoot_id) DO UPDATE SET profile_json=excluded.profile_json;
  `);
  assert.deepEqual(await stageIds(3, shootDay), [
    'demo-preparation',
    'demo-payment',
    'demo-selection',
  ]);

  database.exec("UPDATE shoots SET starts_at='2026-11-03T01:00:00Z' WHERE id='demo-preparation'");
  for (const [stage, status] of [
    [4, 'shoot_complete'],
    [5, 'delivered'],
    [6, 'follow_up'],
  ] as const) {
    database.prepare('UPDATE shoots SET status=?').run(status);
    assert.deepEqual(await stageIds(stage, shootDay), [...scheduled, 'demo-result']);
  }
});

test('kanban stages follow payment, confirmed Seoul schedule, shoot, delivery and review milestones', async (context) => {
  const { database, env } = setup();
  context.after(() => database.close());
  const operator = { kind: 'staff', role: 'admin', id: 'demo-admin', name: '대표' } as const;
  const now = new Date('2026-11-05T15:00:00Z');
  const board = () => listBoardShoots(env, operator, new URLSearchParams('kanban=true'), now);
  const stageOf = async (id: string) => (await board()).shoots.find((s) => s.id === id)?.boardStage;
  const updateStatus = database.prepare("UPDATE shoots SET status=? WHERE id='demo-result'");

  database.exec(`
    UPDATE shoots SET starts_at='2026-11-07T04:00:00Z' WHERE id='demo-payment';
    UPDATE shoots SET starts_at='2026-11-07T02:00:00Z' WHERE id='demo-preparation';
    INSERT INTO booking_time_options(id,booking_id,starts_at)
    VALUES('board-option','demo-preparation','2026-11-05T16:00:00Z');
  `);
  assert.equal(await stageOf('demo-payment'), 2);
  assert.equal(await stageOf('demo-preparation'), 1);
  assert.equal(await stageOf('demo-selection'), 4);
  assert.equal(await stageOf('demo-result'), 5);

  database.exec(`
    INSERT INTO booking_confirmations(booking_id,option_id,confirmed_by_staff_id,location,confirmed_at,occupancy_starts_at,occupancy_ends_at)
    VALUES('demo-preparation','board-option','demo-director','스튜디오','2026-11-01T00:00:00Z','2026-11-05T16:00:00Z','2026-11-05T18:00:00Z');
  `);
  assert.equal(await stageOf('demo-preparation'), 3);
  assert.equal(
    (
      await listBoardShoots(
        env,
        operator,
        new URLSearchParams('kanban=true'),
        new Date('2026-11-05T14:59:59Z'),
      )
    ).shoots.find((s) => s.id === 'demo-preparation')?.boardStage,
    2,
  );
  for (const [status, stage] of [
    ['shoot_complete', 4],
    ['delivered', 5],
    ['review_requested', 5],
    ['review_pending', 5],
    ['review_confirmed', 6],
    ['originals_pending', 6],
    ['follow_up', 6],
  ] as const) {
    updateStatus.run(status);
    assert.equal(await stageOf('demo-result'), stage, status);
  }
  updateStatus.run('cancelled');
  const result = await listBoardShoots(
    env,
    operator,
    new URLSearchParams('kanban=true&includeCancelled=true'),
    now,
  );
  assert.deepEqual(result.matchesByStage, [0, 1, 1, 1, 0, 0]);
  assert.equal(result.totalMatches, 3);
  const list = await listBoardShoots(
    env,
    operator,
    new URLSearchParams('includeCancelled=true'),
    now,
  );
  assert.equal(list.totalMatches, 4);
  assert.equal(list.shoots.find((s) => s.id === 'demo-result')?.boardStage, null);
});

test('shoot day, counts and both board views use the confirmed Seoul date', async (t) => {
  const { database, env } = setup();
  t.after(() => database.close());
  const staff = { kind: 'staff', role: 'staff', id: 'demo-staff', name: '운영' } as const;
  const read = (query: string, now = '2026-12-05T15:00:00Z') =>
    listBoardShoots(env, staff, new URLSearchParams(query), new Date(now));
  database.exec(`
    UPDATE shoots SET created_at='2026-10-01',
      status=CASE id WHEN 'demo-payment' THEN 'shoot_day' ELSE 'shooting' END,
      starts_at=CASE id WHEN 'demo-payment' THEN '2026-11-28T02:00:00Z'
        WHEN 'demo-preparation' THEN '2026-11-28T06:00:00Z'
        WHEN 'demo-selection' THEN '2026-11-01T00:00:00Z'
        ELSE '2026-12-06T03:00:00Z' END;
    UPDATE payments SET state='confirmed' WHERE kind='base';
    INSERT INTO booking_time_options(id,booking_id,starts_at) VALUES
      ('confirmed-option','demo-selection','2026-12-05T15:00:00Z'),
      ('proposed-option','demo-result','2026-12-06T03:00:00Z');
    INSERT INTO booking_confirmations(booking_id,option_id,confirmed_by_staff_id,location,confirmed_at,occupancy_starts_at,occupancy_ends_at)
      VALUES('demo-selection','confirmed-option','demo-director','스튜디오','2026-12-01T00:00:00Z','2026-12-05T15:00:00Z','2026-12-05T17:00:00Z');
  `);
  const list = await read('');
  assert.deepEqual(
    list.shoots.map(({ id, startsAt, boardStage }) => [id, startsAt, boardStage]),
    [
      ['demo-selection', '2026-12-05T15:00:00Z', 3],
      ['demo-preparation', '2026-11-28T06:00:00Z', 4],
      ['demo-payment', '2026-11-28T02:00:00Z', 4],
      ['demo-result', null, 1],
    ],
  );
  for (const query of [
    'scope=today',
    'scope=week',
    'kanban=true&scope=today',
    'kanban=true&scope=week',
  ]) {
    const filtered = await read(query);
    assert.equal(filtered.counts.today, 1);
    assert.deepEqual(
      filtered.shoots.map(({ id }) => id),
      ['demo-selection'],
    );
    assert.deepEqual(filtered.matchesByStage, [0, 0, 1, 0, 0, 0]);
  }
  const beforeMidnight = await read('kanban=true', '2026-12-05T14:59:59Z');
  assert.deepEqual(beforeMidnight.matchesByStage, [1, 1, 0, 2, 0, 0]);
  const endOfShootDay = await read('kanban=true', '2026-12-06T14:59:59Z');
  assert.deepEqual(endOfShootDay.matchesByStage, [1, 0, 1, 2, 0, 0]);
  const nextDay = await read('kanban=true', '2026-12-06T15:00:00Z');
  assert.deepEqual(nextDay.matchesByStage, [1, 0, 0, 3, 0, 0]);
  database.exec(
    "UPDATE payments SET state='pending' WHERE shoot_id='demo-selection' AND kind='base'",
  );
  assert.equal((await read('')).shoots.find(({ id }) => id === 'demo-selection')?.boardStage, null);
});

test('HTTP list, assignment and settings routes enforce roles and return scoped data', async () => {
  const { database, env } = setup();
  try {
    const session = async (staffId: string) => {
      const token = crypto.randomUUID();
      const now = new Date();
      database
        .prepare(
          `INSERT INTO sessions(token_hash,kind,staff_id,token_version,created_at,expires_at)
          SELECT ?,'staff',id,auth_version,?,? FROM staff WHERE id=?`,
        )
        .run(
          await hash(token),
          now.toISOString(),
          new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
          staffId,
        );
      return `manspick_staff=${token}`;
    };
    const request = (path: string, cookie = '', body?: object) =>
      handleRequest(
        new Request(`http://localhost:8787/api${path}`, {
          method: body ? 'POST' : 'GET',
          headers: {
            Cookie: cookie,
            'X-Manspick-Surface': 'admin',
            Origin: 'http://localhost:8787',
            'Content-Type': 'application/json',
          },
          ...(body && { body: JSON.stringify(body) }),
        }),
        env,
      );
    assert.equal((await request('/shoots/board')).status, 401);
    const director = await session('demo-director');
    assert.equal((await request('/shoots/board', director)).status, 200);
    assert.equal((await request('/shoots', director)).status, 200);
    const staff = await session('demo-staff');
    assert.equal((await request('/shoots/board', staff)).status, 200);
    const assignmentPath = '/bookings/demo-payment/assignments';

    async function responseData<T extends object = Record<string, unknown>>(response: Response) {
      const result = (await response.json()) as { data: T };
      return result.data;
    }

    const options = await request('/shoots/demo-payment/assignment-options', staff);
    const body = {
      csId: 'demo-staff',
      reason: '고객 응대 배정',
      revision: (await responseData<{ revision: number }>(options)).revision,
    };
    const saved = await request(assignmentPath, director, body);
    assert.equal(saved.status, 200);
    assert.deepEqual(Object.keys(await responseData(saved)).sort(), [
      'directorId',
      'directorName',
      'event',
      'revision',
    ]);
    assert.equal((await request('/settings/operations', staff)).status, 200);
    const campaigns = await request('/campaigns', staff);
    assert.deepEqual(Object.keys(await responseData(campaigns)), ['campaigns']);
    const admin = await session('demo-admin');
    const value = {
      bookingHorizonWeeks: 4,
      surveyLeadDays: 3,
      outfitLeadDays: 2,
      slotTimes: ['11:00'],
    };
    const policySave = await request('/settings/operations', admin, {
      type: 'operations_policy',
      value,
    });
    assert.deepEqual(await responseData(policySave), { policy: value });
  } finally {
    database.close();
  }
});

test('board summaries use ordered addon snapshots without per-shoot queries or current catalog names', async (context) => {
  const { database, env } = setup();
  const first = context.mock.method(LocalStatement.prototype, 'first');
  const all = context.mock.method(LocalStatement.prototype, 'all');
  try {
    database.exec(`
      DELETE FROM shoot_addons;
      INSERT INTO shoot_addons(shoot_id,addon_id,name,quantity,unit_price) VALUES
        ('demo-preparation','rental','예약 당시 대여',2,25000),
        ('demo-preparation','hair','예약 당시 헤어',1,70000);
      UPDATE addons SET name='새 상품명',active=0;
    `);
    const result = await listShoots(env, {
      kind: 'staff',
      role: 'admin',
      id: 'demo-admin',
      name: '대표',
    });
    assert.deepEqual(result.shoots.find((shoot) => shoot.id === 'demo-preparation')?.addons, [
      { id: 'hair', name: '예약 당시 헤어' },
      { id: 'rental', name: '예약 당시 대여' },
    ]);
    assert.deepEqual(result.shoots.find((shoot) => shoot.id === 'demo-payment')?.addons, []);
    const reads = first.mock.callCount() + all.mock.callCount();
    assert.ok(reads > 0 && reads <= 3, 'list queries must not grow once per shoot');
  } finally {
    database.close();
  }
});

test('addon summaries scope customers to their shoot and directors to the shared workspace', async () => {
  const { database, env } = setup();
  try {
    database.exec(`
      DELETE FROM shoot_addons;
      INSERT INTO shoot_addons(shoot_id,addon_id,name,quantity,unit_price) VALUES
        ('demo-preparation','hair','준비 촬영 전용 옵션',1,70000),
        ('demo-result','rental','별도 촬영 옵션',1,25000);
      UPDATE shoots SET director_id=NULL WHERE id='demo-result';
    `);
    const customer = await listShoots(env, {
      kind: 'customer',
      role: 'customer',
      id: 'demo-preparation',
      shootId: 'demo-preparation',
      name: '고객',
    });
    assert.deepEqual(
      customer.shoots.map((shoot) => shoot.id),
      ['demo-preparation'],
    );
    assert.deepEqual(customer.shoots[0]?.addons, [{ id: 'hair', name: '준비 촬영 전용 옵션' }]);
    const director = await listShoots(env, {
      kind: 'staff',
      role: 'director',
      id: 'demo-director',
      name: '담당자',
    });
    assert.ok(director.shoots.some((shoot) => shoot.id === 'demo-result'));
  } finally {
    database.close();
  }
});
