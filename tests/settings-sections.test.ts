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

test('bank instructions are retired and operations settings require staff access', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const body = { type: 'payment_instructions' };
  await assert.rejects(saveSettingsSection(env, customer, 'operations', body), {
    code: 'FORBIDDEN',
  });
  await assert.rejects(saveSettingsSection(env, admin, 'operations', body), {
    code: 'UNKNOWN_ACTION',
  });
});

test('catalog management, operations settings and operator campaigns return their own data', async (t) => {
  const { db, env } = setup();
  t.after(() => db.close());
  const operations = await readSettingsSection(env, admin, 'operations');
  assert.deepEqual(Object.keys(operations).sort(), [
    'neighborhoods',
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
