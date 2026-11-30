// 기존 스키마와 합성 시드만으로 직원 체험용 D1 마이그레이션을 재현합니다.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const infra = new URL('../infra/', import.meta.url);
const read = (name) => readFileSync(new URL(name, infra), 'utf8').replaceAll('\r\n', '\n');
const migration = 'migrations/0025_staff_demo_workspace.sql';
const schema = new DatabaseSync(':memory:');
for (const file of readdirSync(new URL('migrations/', infra)).sort()) {
  if (file.endsWith('.sql') && file < '0023') schema.exec(read('migrations/' + file));
}

const objects = schema
  .prepare('SELECT name,type,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY rowid')
  .all();
const names = new Set(objects.map((object) => object.name));

// 스키마와 시드의 식별자만 치환합니다. 표시 문구, JSON, 조건 상수와 주석은 보존합니다.
function isolated(sql) {
  return sql.replace(
    /'(?:''|[^'])*'|"(?:""|[^"])*"|--[^\n]*|\/\*[\s\S]*?\*\/|[a-z_][a-z0-9_]*/gi,
    (token) => {
      const quoted = token.startsWith('"');
      const name = quoted ? token.slice(1, -1) : token;
      if (!names.has(name)) return token;
      return quoted ? '"staff_demo_' + name + '"' : 'staff_demo_' + name;
    },
  );
}

function literal(value) {
  if (value === null) return 'NULL';
  return typeof value === 'string' ? "'" + value.replaceAll("'", "''") + "'" : String(value);
}

const parts = [
  '-- 가상 직원 업무를 같은 D1의 별도 테이블에 저장합니다. 운영 데이터는 읽거나 복사하지 않습니다.',
  '-- 생성 원본: scripts/generate-staff-demo-migration.mjs, 업무 스키마 0022 및 합성 시드.',
];
for (const { name, type, sql } of objects) {
  if (type !== 'table' && type !== 'view') continue;
  const columns = schema.prepare('SELECT name FROM pragma_table_info(?)').all(name);
  if (columns.some((column) => names.has(column.name)))
    throw new Error(name + ': 스키마 객체명과 열 이름이 겹칩니다.');
  parts.push(isolated(sql) + ';');
}

// 템플릿 등 이전 마이그레이션이 자체적으로 등록한 기본값도 빈 DB에서만 읽습니다.
for (const { name, type } of objects) {
  if (type !== 'table') continue;
  const rows = schema.prepare('SELECT * FROM ' + name + ' ORDER BY rowid').all();
  if (!rows.length) continue;
  const columns = Object.keys(rows[0]);
  const values = rows.map(
    (row) => '(' + columns.map((column) => literal(row[column])).join(',') + ')',
  );
  parts.push(
    'INSERT INTO staff_demo_' +
      name +
      '(' +
      columns.join(',') +
      ') VALUES\n' +
      values.join(',\n') +
      ';',
  );
}
for (const { type, sql } of objects) {
  if (type === 'index' || type === 'trigger') parts.push(isolated(sql) + ';');
}
for (const file of ['seed.sql', 'seed-customer-pages.sql', 'fixtures/board-customers.sql']) {
  parts.push(
    '-- ' +
      file +
      '\n' +
      isolated(read(file))
        .replace(/^PRAGMA foreign_keys = ON;\n/m, '')
        .trimEnd(),
  );
}
// 첫 디렉터가 배정받은 고객 중 한 명은 설문을 마치고 촬영 일시 확정을 기다립니다.
parts.push(
  "UPDATE staff_demo_booking_surveys SET answers_json=(SELECT answers_json FROM staff_demo_booking_surveys WHERE booking_id='demo-board-02'),page_done_json='[1,2,3,4]',submitted_at=CURRENT_TIMESTAMP WHERE booking_id='demo-board-01';",
  "UPDATE staff_demo_shoots SET status='survey_submitted',version=version+1 WHERE id='demo-board-01';",
  "UPDATE staff_demo_booking_time_options SET starts_at=strftime('%Y-%m-%dT02:00:00.000Z',date('now','+9 hours','+10 days')) WHERE id='demo-board-01-option';",
);

// 공개 로그인 조합은 기존 체험 계정 시드에서 가져오고 업무 DB의 직원 계정과 독립적으로 저장합니다.
schema.exec(read('migrations/0023_staff_fixtures.sql'));
schema.exec(read('migrations/0024_staff_fixture_assignments.sql'));
schema.exec(read('fixtures/production-staff-accounts.sql'));
const accounts = schema
  .prepare('SELECT username,role,password_hash FROM staff_fixture_accounts ORDER BY username')
  .all();
for (const { username, role, password_hash } of accounts) {
  parts.push(
    'UPDATE staff_demo_staff SET username=' +
      literal(username) +
      ',password_hash=' +
      literal(password_hash) +
      ',email=' +
      literal(username + '@example.invalid') +
      ',is_ceo=' +
      Number(username === 'ceo') +
      ' WHERE id=' +
      literal('demo-' + role) +
      ';',
  );
}

// 기본 사진도 D1에서 제공하므로 체험 화면의 첫 다운로드부터 운영 파일 저장소가 필요 없습니다.
const photo = readFileSync(new URL('fixtures/public-test-photo.svg', infra)).toString('hex');
parts.push(
  'CREATE TABLE staff_demo_file_chunks (object_key TEXT NOT NULL, part INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(object_key,part));',
  "INSERT INTO staff_demo_file_chunks(object_key,part,bytes) SELECT object_key,0,X'" +
    photo +
    "' FROM staff_demo_uploads WHERE object_key LIKE 'demo/selection/%';",
  'CREATE TABLE staff_demo_workspace (id INTEGER PRIMARY KEY CHECK(id=1));',
  'INSERT INTO staff_demo_workspace(id) VALUES(1);',
);
schema.close();

const output = parts.join('\n\n') + '\n';
if (process.argv.includes('--check')) {
  if (read(migration) !== output) throw new Error('직원 체험 마이그레이션과 생성 원본이 다릅니다.');
} else {
  writeFileSync(new URL(migration, infra), output);
}
