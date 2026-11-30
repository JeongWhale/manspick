// SQLite가 체험용 테이블, 뷰, 트리거와 외래 키를 실제 업무 테이블과 독립적으로 해석하는지 확인합니다.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { constants, DatabaseSync } from 'node:sqlite';
import test from 'node:test';

test('staff workspace migration seeds synthetic workflows and isolates every schema object', (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const migrations = new URL('../infra/migrations/', import.meta.url);
  const migration = (name: string) => readFileSync(new URL(name, migrations), 'utf8');
  for (const file of readdirSync(migrations).sort()) {
    if (file.endsWith('.sql') && file < '0025') db.exec(migration(file));
  }
  // 운영에도 동일한 기본 키가 있을 때 직원 체험 준비 과정에서 읽거나 덮어쓰면 실패합니다.
  db.exec(
    "INSERT INTO staff(id,name,email,role) VALUES('demo-admin','운영 직원','real@example.invalid','staff')",
  );
  const objects = db.prepare("SELECT name FROM sqlite_schema WHERE type IN ('table','view')").all();
  const live = new Set(objects.map(({ name }) => String(name)));
  const accesses = new Set([
    constants.SQLITE_READ,
    constants.SQLITE_INSERT,
    constants.SQLITE_UPDATE,
    constants.SQLITE_DELETE,
  ]);
  db.setAuthorizer((action, relation) =>
    accesses.has(action) && relation && live.has(relation)
      ? constants.SQLITE_DENY
      : constants.SQLITE_OK,
  );
  const sql = migration('0025_staff_demo_workspace.sql');
  db.exec(sql);
  const all = db
    .prepare(
      "SELECT type,name,tbl_name AS owner,sql FROM sqlite_schema WHERE name GLOB 'staff_demo_*'",
    )
    .all();
  const relations = all.filter(({ type }) => type === 'view' || type === 'table');
  const mirrors = new Set(relations.map(({ name }) => String(name).slice('staff_demo_'.length)));
  for (const name of live) {
    if (!name.startsWith('staff_fixture_')) assert.ok(mirrors.has(name), name);
  }
  for (const { name: raw, type } of relations) {
    const name = String(raw);
    const columns = db.prepare('SELECT name FROM pragma_table_info(?)').all(name);
    db.prepare('SELECT * FROM ' + name + ' LIMIT 0').all();
    const triggers = all.filter(({ owner, type }) => owner === name && type === 'trigger');
    const has = (event: string) =>
      type === 'table' || triggers.some(({ sql }) => String(sql).includes('INSTEAD OF ' + event));
    if (has('INSERT')) db.prepare('EXPLAIN INSERT INTO ' + name + ' DEFAULT VALUES');
    if (has('UPDATE')) {
      const fields = columns.map(({ name }) => '"' + name + '"="' + name + '"').join(',');
      db.prepare('EXPLAIN UPDATE ' + name + ' SET ' + fields);
    }
    if (has('DELETE')) db.prepare('EXPLAIN DELETE FROM ' + name);
    for (const target of db
      .prepare('SELECT "table" AS parent FROM pragma_foreign_key_list(?)')
      .all(name))
      assert.ok(String(target.parent).startsWith('staff_demo_'), name + ' -> ' + target.parent);
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM staff_demo_shoots').get()?.n, 16);
  assert.equal(
    db.prepare("SELECT role FROM staff_demo_staff WHERE username='staff'").get()?.role,
    'staff',
  );
  assert.equal(
    db.prepare("SELECT is_ceo AS ok FROM staff_demo_staff WHERE id='demo-admin'").get()?.ok,
    1,
  );
  assert.ok(
    db
      .prepare(
        "SELECT 1 FROM staff_demo_shoots WHERE director_id='demo-director' AND date(starts_at,'+9 hours')=date('now','+9 hours')",
      )
      .get(),
  );
  assert.equal(
    db.prepare('SELECT count(*) AS n FROM staff_demo_file_chunks WHERE length(bytes)>0').get()?.n,
    8,
  );
  assert.ok(db.prepare('SELECT 1 FROM staff_demo_workspace WHERE id=1').get());
  db.setAuthorizer(null);
  assert.equal(db.prepare("SELECT name FROM staff WHERE id='demo-admin'").get()?.name, '운영 직원');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});
