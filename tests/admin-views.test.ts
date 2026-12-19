// 관리자 화면 주소와 역할별 메뉴가 화면 개편 뒤에도 권한에 맞게 연결되는지 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  customerHref,
  detailScreen,
  menuParent,
  resolveView,
  shootHref,
  viewFromSearch,
  viewHref,
  visibleMenu,
} from '../apps/frontend-admin-page/src/features/workspace/model.ts';

test('shared navigation keeps customer workflows and groups settings and personal schedules', () => {
  for (const role of ['admin', 'staff', 'director'] as const) {
    assert.deepEqual(
      visibleMenu(role).map(({ id }) => id),
      role === 'director'
        ? ['dashboard', 'my-schedule', 'my-days-off', 'inbox', 'profile']
        : ['board', 'search', 'calendar', 'my-schedule', 'settings'],
    );
    assert.equal(resolveView(null, role), role === 'director' ? 'dashboard' : 'board');
    assert.equal(resolveView('dashboard', role), role === 'director' ? 'dashboard' : 'board');
    assert.equal(resolveView('board', role), 'board');
    assert.equal(resolveView('detail', role), 'search');
    assert.equal(resolveView('requests', role), role === 'director' ? 'dashboard' : 'board');
    assert.equal(resolveView('profile', role), 'profile');
    assert.equal(resolveView('followups', role), 'settings');
    assert.equal(resolveView('notifications', role), 'inbox');
    for (const section of ['templates', 'packages', 'accounts'] as const) {
      assert.equal(resolveView(section, role), section);
      assert.equal(menuParent(section), 'settings');
      assert.equal(
        viewFromSearch(new URLSearchParams({ view: 'settings', section }), role),
        section,
      );
    }
    for (const view of ['today', 'my-days-off', 'inbox'] as const)
      assert.equal(menuParent(view), 'my-schedule');
  }
  // 디렉터 콘솔은 스케줄·알림을 각자 탭으로 강조합니다.
  assert.equal(menuParent('my-days-off', true), 'my-days-off');
  assert.equal(menuParent('inbox', true), 'inbox');
  assert.equal(menuParent('today', true), 'my-schedule');
  assert.equal(
    viewFromSearch(new URL(viewHref('dashboard'), 'https://example.org').searchParams, 'director'),
    'dashboard',
  );
});

test('personal routes preserve director filters and only expose assigned shoots to directors', () => {
  assert.equal(resolveView('my-customers', 'director'), 'my-schedule');
  assert.equal(resolveView('today', 'director'), 'today');
  for (const role of ['staff', 'admin'] as const) {
    assert.equal(resolveView('my-customers', role), 'my-days-off');
    assert.equal(resolveView('my-schedule', role), 'my-days-off');
    assert.equal(resolveView('today', role), 'my-days-off');
  }
  for (const view of [
    'my-days-off',
    'inbox',
    'today',
    'my-schedule',
    'templates',
    'packages',
    'accounts',
  ] as const)
    assert.equal(
      viewFromSearch(new URL(viewHref(view), 'https://example.org').searchParams, 'director'),
      view,
    );
  assert.equal(shootHref('a/b', 'field'), '/shoots/a%2Fb?screen=field');
  assert.equal(customerHref('고객/a'), '/user/%EA%B3%A0%EA%B0%9D%2Fa');
  assert.equal(
    shootHref({ id: 'a/b', customerId: 'one' }, 'field'),
    '/user/one?shoot=a%2Fb&screen=field',
  );
  assert.equal(detailScreen('field', 'director'), 'field');
  assert.equal(detailScreen('manage', 'director'), 'manage');
  assert.equal(detailScreen(null, 'director'), 'overview');
  assert.equal(detailScreen('field', 'staff'), 'overview');
  assert.equal(detailScreen('manage', 'admin'), 'overview');
});

test('limited fixture sessions retain their original read-only directory and profile access', () => {
  for (const role of ['admin', 'staff', 'director'] as const) {
    assert.deepEqual(
      visibleMenu(role, true).map(({ id }) => id),
      role === 'director' ? ['board', 'my-schedule', 'accounts'] : ['board', 'accounts'],
    );
    assert.equal(resolveView('accounts', role, true), 'accounts');
    assert.equal(resolveView('profile', role, true), 'profile');
    for (const view of [
      'settings',
      'search',
      'requests',
      'my-days-off',
      'inbox',
      'notifications',
      'followups',
    ]) {
      assert.equal(resolveView(view, role, true), 'board');
    }
    assert.equal(
      viewFromSearch(new URLSearchParams('view=settings&section=packages'), role, true),
      'board',
    );
    assert.equal(
      resolveView('my-schedule', role, true),
      role === 'director' ? 'my-schedule' : 'board',
    );
  }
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
