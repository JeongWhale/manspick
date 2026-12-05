// 로컬 D1에 시드를 적용하고 가상 직원의 초기 비밀번호를 설정합니다.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hashStaffPassword } from '../apps/server/src/security/crypto.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const wrangler = fileURLToPath(
  new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url),
);
function runLocal(args, json = false) {
  const result = spawnSync(
    process.execPath,
    [wrangler, ...args, '--config', 'infra/wrangler.jsonc', '--persist-to', '.local/state'],
    {
      cwd: root,
      encoding: 'utf8',
      stdio: json ? ['ignore', 'pipe', 'inherit'] : 'inherit',
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: 'false',
        WRANGLER_LOG_PATH: fileURLToPath(new URL('../.local/logs/', import.meta.url)),
        XDG_CONFIG_HOME: fileURLToPath(new URL('../.local/config/', import.meta.url)),
      },
    },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
  if (json) return JSON.parse(result.stdout)[0].results;
}

function seedRepeatOrders() {
  const file = 'infra/fixtures/staff-demo-repeat-orders.sql';
  const sql = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const args = ['d1', 'execute', 'manspick-local', '--local'];
  runLocal([...args, '--file', file]);
  // 로컬 기본 직원은 독립 체험 세션과 달리 기본 테이블을 사용합니다.
  runLocal([...args, `--command=${sql.replaceAll('staff_demo_', '')}`]);
}

if (process.argv.includes('--repeat-orders-only')) {
  seedRepeatOrders();
  process.exit(0);
}

runLocal(['d1', 'migrations', 'apply', 'manspick-local', '--local']);
const resetDemoPasswords = process.argv.includes('--reset-demo-passwords');
const credentialsOnly = resetDemoPasswords || process.argv.includes('--staff-credentials');
const seed = (file) => runLocal(['d1', 'execute', 'manspick-local', '--local', '--file', file]);
if (!credentialsOnly && !process.argv.includes('--demo-data')) seed('infra/seed.sql');
if (!credentialsOnly) {
  seed('infra/seed-customer-pages.sql');
  seed('infra/fixtures/board-customers.sql');
  seed('infra/fixtures/local-director-schedules.sql');
  seedRepeatOrders();
}

const fixtureLogins = {
  'demo-admin': 'ceo',
  'demo-staff': 'staff',
  'demo-director': 'director1',
  'demo-board-director-2': 'director2',
};
const execute = ['d1', 'execute', 'manspick-local', '--local', '--command'];
const accounts = runLocal(
  [
    ...execute,
    "SELECT id, name, username, password_hash IS NULL AS needsPassword FROM staff WHERE id IN ('demo-admin','demo-staff','demo-director','demo-board-director-2') ORDER BY id",
    '--json',
  ],
  true,
);
if (
  !['demo-admin', 'demo-staff', 'demo-director'].every((id) =>
    accounts.some((row) => row.id === id),
  )
)
  throw new Error('대표, 운영 직원, 디렉터 기본 시드를 먼저 적용해주세요.');
const updates = [];
const credentials = [];
for (const { id, name, username: previous, needsPassword } of accounts) {
  const username = fixtureLogins[id];
  const sharedDirector = id === 'demo-director' && previous?.toLowerCase() === 'director';
  if (previous && previous.toLowerCase() !== username && !sharedDirector)
    throw new Error(name + '의 기존 개인 아이디를 확인해주세요.');
  credentials.push({ id, name, username, password: username });
  if (!resetDemoPasswords && !needsPassword && !sharedDirector) continue;
  const encoded = await hashStaffPassword(username);
  const condition = resetDemoPasswords || sharedDirector ? '' : ' AND password_hash IS NULL';
  const expectedLogin = sharedDirector ? "'director'" : previous ? "'" + username + "'" : 'NULL';
  const target = `id='${id}' AND username IS ${expectedLogin}${condition}`;
  updates.push(
    `DELETE FROM sessions WHERE staff_id IN (SELECT id FROM staff WHERE ${target})`,
    `DELETE FROM staff_login_tokens WHERE staff_id IN (SELECT id FROM staff WHERE ${target})`,
    `UPDATE staff SET username='${username}',password_hash='${encoded}',is_ceo=${Number(username === 'ceo')},auth_version=auth_version+1 WHERE ${target}`,
  );
}
if (updates.length) runLocal([...execute, updates.join(';')]);
const output = new URL('../.local/staff-credentials.json', import.meta.url);
mkdirSync(new URL('.', output), { recursive: true });
const temp = new URL(`staff-credentials-${randomUUID()}.tmp`, output);
writeFileSync(temp, JSON.stringify(credentials, null, 2) + '\n', { mode: 0o600 });
renameSync(temp, output);
console.log('로컬 테스트 계정: ' + credentials.map(({ username }) => username).join(', '));
