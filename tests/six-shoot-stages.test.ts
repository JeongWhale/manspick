// 기존 DB의 안내 규칙을 이전하고 이후 일곱 번째 단계를 다시 저장할 수 없는지 확인합니다.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { BOARD_STAGE_LABELS, STATUSES } from '../packages/domain/src/index.ts';
import { templateRules } from '../apps/server/src/activity/template-rules.ts';
import { listBoardShoots, listShoots, shootDetail } from '../apps/server/src/shoots/queries.ts';
import { setup } from './helpers/booking-db.ts';

test('all six stages match the board and template editors reject any other stage', () => {
  assert.equal(BOARD_STAGE_LABELS.length, 6);
  assert.ok(STATUSES.every(({ stage }) => stage === null || (stage >= 1 && stage <= 6)));
  const rules = { stages: [5, 6], packageIds: [], addonIds: [], roles: [] };
  assert.deepEqual(templateRules(rules), rules);
  assert.throws(() => templateRules({ ...rules, stages: [7] }), /조건/);
});

test('board, schedule and detail agree on paid, unpaid and completed bookings', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const staff = { kind: 'staff', id: 'demo-director', name: '디렉터', role: 'director' } as const;
  db.exec("UPDATE shoots SET director_id='demo-director'");
  db.exec("UPDATE shoots SET status='review_confirmed' WHERE id='demo-result'");
  const board = await listBoardShoots(env, staff, new URLSearchParams());
  const schedule = await listShoots(env, staff, false, { mine: true });
  for (const { id, boardStage } of board.shoots) {
    const row = schedule.shoots.find((item) => item.id === id)!;
    const detail = await shootDetail(env, staff, id);
    assert.equal(row.boardStage, boardStage);
    assert.equal(row.stage, boardStage ?? 0);
    assert.equal(detail.boardStage, boardStage);
    assert.equal(detail.stage, row.stage);
  }
  assert.equal(schedule.shoots.find(({ id }) => id === 'demo-result')?.stage, 6);
  assert.equal(schedule.shoots.find(({ id }) => id === 'demo-payment')?.stage, 0);
});

test('six-stage migration preserves bookings, history and unrelated template conditions', (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const directory = new URL('../infra/migrations/', import.meta.url);
  const migration = '0031_six_shoot_stages.sql';
  for (const name of readdirSync(directory)
    .filter((file) => file < migration && file.endsWith('.sql'))
    .sort()) {
    db.exec(readFileSync(new URL(name, directory), 'utf8'));
  }
  const reservations = () =>
    db.prepare('SELECT id,status FROM staff_demo_shoots ORDER BY id').all();
  const history = () => db.prepare('SELECT * FROM staff_demo_timeline ORDER BY id').all();
  const bookingsBefore = reservations();
  const historyBefore = history();
  const custom = { stages: [4, 7, 6], packageIds: ['hybrid'], addonIds: [], roles: ['director'] };
  db.prepare(
    "UPDATE template_settings SET rules_json=?,condition_text='직원 조건' WHERE template_key='06-preparation'",
  ).run(JSON.stringify(custom));
  db.exec(readFileSync(new URL(migration, directory), 'utf8'));
  const actual = db
    .prepare(
      "SELECT rules_json,condition_text FROM template_settings WHERE template_key='06-preparation'",
    )
    .get()!;
  assert.deepEqual(JSON.parse(String(actual.rules_json)), { ...custom, stages: [2, 5, 6] });
  assert.equal(actual.condition_text, '직원 조건');
  assert.deepEqual(reservations(), bookingsBefore);
  assert.deepEqual(history(), historyBefore);
  for (const table of ['template_settings', 'staff_demo_template_settings']) {
    const stages = (key: string) =>
      JSON.parse(
        String(
          db
            .prepare(
              `SELECT json_extract(rules_json,'$.stages') AS stages FROM ${table} WHERE template_key=?`,
            )
            .get(key)!.stages,
        ),
      );
    assert.deepEqual(stages('13-review'), [5]);
    assert.deepEqual(stages('14-originals'), [6]);
    assert.deepEqual(stages('15-referral'), [6]);
    const invalid = JSON.stringify({ ...custom, stages: [7] });
    assert.throws(
      () =>
        db.prepare(`UPDATE ${table} SET rules_json=? WHERE template_key='13-review'`).run(invalid),
      /invalid template stage/,
    );
    assert.throws(
      () =>
        db
          .prepare(
            `INSERT INTO ${table}(template_key,active,condition_text,rules_json) VALUES ('invalid',0,'',?)`,
          )
          .run(invalid),
      /invalid template stage/,
    );
  }
});
