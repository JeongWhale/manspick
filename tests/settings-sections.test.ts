// 화면별 설정 조회와 저장이 해당 업무 데이터와 권한 범위 안에서 끝나는지 검사합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setup } from './helpers/booking-db.ts';
import { saveSettingsSection } from '../apps/server/src/settings/commands.ts';
import { readSettingsSection } from '../apps/server/src/settings/queries.ts';
import { listCampaigns } from '../apps/server/src/activity/followups.ts';

const admin = { id: 'demo-admin', name: '대표', kind: 'staff', role: 'admin' } as const;
const employee = { id: 'demo-staff', name: '운영', kind: 'staff', role: 'staff' } as const;
const customer = { id: 'demo-payment', name: '고객', kind: 'customer', role: 'customer' } as const;

test('saving bank details reads only the old setting and returns the committed account', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const prepare = t.mock.method(env.DB, 'prepare');
  const value = { bankName: '테스트 은행', accountNumber: '123', accountHolder: '예약팀' };
  const body = { type: 'payment_instructions', value };
  await assert.rejects(saveSettingsSection(env, customer, 'operations', body), {
    code: 'FORBIDDEN',
  });
  await assert.rejects(saveSettingsSection(env, admin, 'catalog', body), {
    code: 'UNKNOWN_ACTION',
  });
  assert.deepEqual(await saveSettingsSection(env, employee, 'operations', body), {
    paymentInstructions: value,
  });
  const reads = prepare.mock.calls
    .map((c) => c.arguments[0])
    .filter((sql) => /^\s*(SELECT|WITH)\b/i.test(sql));
  assert.equal(reads.length, 1);
  assert.match(reads[0]!, /FROM settings WHERE key/);
  const operations = await readSettingsSection(env, admin, 'operations');
  assert.ok('paymentInstructions' in operations);
  assert.equal(operations.paymentInstructions?.accountNumber, '123');
});

test('catalog management, operations settings and operator campaigns return their own data', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const operations = await readSettingsSection(env, admin, 'operations');
  assert.deepEqual(Object.keys(operations).sort(), [
    'neighborhoods',
    'paymentInstructions',
    'policy',
    'preparationGuides',
  ]);
  const sales = await readSettingsSection(env, admin, 'catalog');
  assert.ok('packages' in sales);
  assert.ok(sales.packages.length > 0);
  assert.ok(sales.directorSkills);
  assert.equal('paymentInstructions' in sales, false);
  const prepare = t.mock.method(env.DB, 'prepare');
  assert.ok(Array.isArray((await listCampaigns(env, employee)).campaigns));
  assert.equal(prepare.mock.callCount(), 1);
  assert.deepEqual(
    await listCampaigns(env, { ...employee, role: 'director' }),
    await listCampaigns(env, employee),
  );
  await assert.rejects(listCampaigns(env, customer), { code: 'FORBIDDEN' });
});
