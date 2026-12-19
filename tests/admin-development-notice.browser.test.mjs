// 운영 메뉴와 각 화면에 개발중 표시·임시 안내가 남지 않았는지 데스크톱·모바일에서 검증합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const appUrl = process.env.ADMIN_APP_URL;
const noticeText = '개발도중 임시 화면입니다.';
const views = [
  ['calendar', '디렉터 배정'],
  ['my-schedule', '내 스케줄'],
  ['settings', '운영 설정'],
];

test('운영 메뉴와 화면에 개발중 배지·임시 안내를 표시하지 않는다', { skip: !appUrl }, async (t) => {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
    new URL('../.local/playwright', import.meta.url),
  );
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: 'block' });
  let fixture = false;
  let fixtureMetricsRequests = 0;
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/session')
      return route.fulfill({
        json: {
          data: {
            actor: { kind: 'staff', role: 'director', id: 'director', name: '김디렉터' },
            fixture,
          },
        },
      });
    if (path === '/api/analytics/metrics') {
      if (fixture) fixtureMetricsRequests++;
      return route.fulfill({
        json: {
          data: {
            visits: [],
            sections: [],
            orders: [],
            confirmedPayments: 0,
            postOrder: {
              signup: 0,
              login: 0,
              completed: 0,
              authenticated: 0,
              surveyStarted: 0,
              surveySubmitted: 0,
            },
          },
        },
      });
    }
    return route.fulfill({
      status: 404,
      json: { error: { code: 'NOT_FOUND', message: '테스트 데이터가 없습니다.' } },
    });
  });

  const menu = page.getByRole('navigation', { name: '운영 메뉴' });
  const main = page.getByRole('main');
  const notice = main.getByText(noticeText, { exact: true });
  const marked = menu.getByRole('link', { name: /\(개발중\)$/ });
  const current = menu.locator('a[aria-current="page"]');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(new URL('/?view=board', appUrl).href);
    await main.getByRole('heading', { name: '진행 보드', exact: true }).waitFor();
    assert.equal(await notice.count(), 0);
    assert.equal(await marked.count(), 0);
    assert.equal(await page.getByText('(개발중)').count(), 0);
    for (const [, heading] of views) {
      await menu.getByRole('link', { name: heading, exact: true }).click();
      await main.getByRole('heading', { name: heading, exact: true }).waitFor();
      assert.equal(await notice.count(), 0, heading);
    }
    await main.getByRole('tab', { name: '안내 템플릿', exact: true }).click();
    await main.getByRole('heading', { name: '안내 템플릿', exact: true }).waitFor();
    assert.equal(new URL(page.url()).search, '?view=settings&section=templates');
    assert.match(await menu.locator('[aria-current="page"]').innerText(), /운영 설정/);
    await page.goBack();
    await main.getByRole('tab', { name: '기본 설정', selected: true }).waitFor();
    await page.getByRole('link', { name: '내 정보', exact: true }).click();
    await main.getByRole('heading', { name: '내 정보', exact: true }).waitFor();
    assert.equal(await notice.count(), 0, '내 정보');
    await menu.getByRole('link', { name: '고객 검색', exact: true }).click();
    await main.getByRole('heading', { name: '고객 검색', exact: true }).waitFor();
    assert.equal(await notice.count(), 0);
    await menu.locator('a[href="/metrics"]').click();
    await main.getByRole('heading', { name: '랜딩페이지', exact: true }).waitFor();
    assert.equal(await notice.count(), 0, '통계');
    assert.equal(await current.count(), 1);
    assert.equal(await current.getAttribute('href'), '/metrics');
    const navBox = await menu.boundingBox();
    const contentBox = await main.boundingBox();
    assert.ok(navBox && contentBox);
    if (width === 390) {
      assert.ok(
        navBox.y + navBox.height <= contentBox.y,
        '모바일에서는 운영 메뉴가 본문 위에 표시됩니다.',
      );
    } else {
      assert.ok(
        navBox.x + navBox.width <= contentBox.x,
        '데스크톱에서는 운영 메뉴가 본문 왼쪽에 표시됩니다.',
      );
    }
    await menu.getByRole('link', { name: '진행 보드', exact: true }).click();
    await main.getByRole('heading', { name: '진행 보드', exact: true }).waitFor();
    assert.equal(await current.getAttribute('href'), '/?view=board');
    await page.goBack();
    await main.getByRole('heading', { name: '운영 지표', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/metrics');
    assert.equal(await current.getAttribute('href'), '/metrics');
    await page.reload();
    await main.getByRole('heading', { name: '랜딩페이지', exact: true }).waitFor();
    assert.equal(await current.getAttribute('href'), '/metrics');
    if (width === 390) {
      await page.waitForFunction(
        (link) => {
          const menuBounds = link.closest('nav').getBoundingClientRect();
          const linkBounds = link.getBoundingClientRect();
          return linkBounds.left >= menuBounds.left - 1 && linkBounds.right <= menuBounds.right + 1;
        },
        await current.elementHandle(),
        { timeout: 5000 },
      );
    }
  }
  fixture = true;
  await page.goto(new URL('/metrics', appUrl).href);
  await main.getByRole('heading', { name: '진행 보드', exact: true }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/');
  assert.equal(await menu.locator('a[href="/metrics"]').count(), 0);
  assert.equal(fixtureMetricsRequests, 0);
});
