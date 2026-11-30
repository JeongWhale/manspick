// 관리자 화면 주소와 역할별 메뉴가 화면 개편 뒤에도 권한에 맞게 연결되는지 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detailScreen,
  needsShootList,
  resolveView,
  shootHref,
  visibleMenu,
} from '../apps/frontend-admin-page/src/features/workspace/model.ts';

test('every employee can open all CEO menu items and operating deep links', () => {
  const shared = visibleMenu('admin');
  for (const role of ['admin', 'staff', 'director'] as const) {
    const items = visibleMenu(role);
    assert.deepEqual(items.slice(0, shared.length), shared);
    assert.equal(resolveView(null, role), 'board');
    for (const { id } of shared) assert.equal(resolveView(id, role), id);
    for (const id of ['settings', 'notifications', 'requests'] as const) {
      assert.equal(resolveView(id, role), id);
    }
    assert.equal(resolveView('detail', role), 'search');
  }
});

test('directors keep their personal work routes alongside the shared customer overview', () => {
  assert.equal(resolveView('my-customers', 'director'), 'my-customers');
  assert.equal(resolveView('today', 'director'), 'today');
  assert.equal(resolveView('my-customers', 'staff'), 'board');
  assert.equal(shootHref('a/b', 'field'), '/shoots/a%2Fb?screen=field');
  assert.equal(detailScreen('field', 'director'), 'field');
  assert.equal(detailScreen('manage', 'director'), 'manage');
  assert.equal(detailScreen(null, 'director'), 'overview');
  assert.equal(detailScreen('field', 'staff'), 'overview');
  assert.equal(detailScreen('manage', 'admin'), 'overview');
});

test('all roles can manage accounts and share the same limited legacy fixture views', () => {
  for (const role of ['admin', 'staff', 'director'] as const) {
    assert.equal(resolveView('accounts', role), 'accounts');
    assert.equal(resolveView('my-days-off', role), 'my-days-off');
    const items = visibleMenu(role, true).map(({ id }) => id);
    assert.deepEqual(items.slice(0, 3), ['board', 'accounts', 'profile']);
    assert.equal(resolveView('accounts', role, true), 'accounts');
    for (const view of ['settings', 'search', 'requests', 'my-days-off']) {
      assert.equal(resolveView(view, role, true), 'board');
    }
  }
});

test('only views rendering the shared shoot list need that request before rendering', () => {
  for (const view of ['my-customers', 'today'] as const)
    assert.equal(needsShootList(view), true, view);
  for (const view of [
    'board',
    'search',
    'requests',
    'calendar',
    'notifications',
    'templates',
    'packages',
    'followups',
    'settings',
    'profile',
  ] as const)
    assert.equal(needsShootList(view), false, view);
});

// 템플릿 조건은 차원 간 AND, 같은 차원의 여러 값은 OR로 적용합니다.
import { templateMatches } from '../apps/frontend-admin-page/src/features/operations/template-model.ts';

test('message preview includes only active templates matching stage package addon and role', () => {
  const template = {
    active: true,
    rules: {
      stages: [4],
      packageIds: ['hybrid', 'all_day'],
      addonIds: ['hair', 'shopping'],
      roles: ['staff', 'director'],
    },
  } as const;
  const shoot = { stage: 4, packageId: 'hybrid', addonIds: ['hair'] };
  assert.equal(templateMatches(template, shoot, 'staff'), true);
  assert.equal(templateMatches({ ...template, active: false }, shoot, 'staff'), false);
  assert.equal(templateMatches(template, { ...shoot, stage: 3 }, 'staff'), false);
  assert.equal(templateMatches(template, { ...shoot, packageId: 'one' }, 'staff'), false);
  assert.equal(templateMatches(template, { ...shoot, addonIds: [] }, 'staff'), false);
  assert.equal(templateMatches(template, shoot, 'admin'), false);
  assert.equal(
    templateMatches(
      { active: true, rules: { stages: [], packageIds: [], addonIds: [], roles: [] } },
      shoot,
      'admin',
    ),
    true,
  );
  assert.equal(templateMatches({ active: true }, shoot, 'director'), true);
});
