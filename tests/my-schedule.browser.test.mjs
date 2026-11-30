// 내 스케줄에서 미확정 고객과 오늘 촬영, 개인 알림, 근무 불가일의 연결과 역할 범위를 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const appUrl = process.env.ADMIN_APP_URL;

test('내 스케줄에서 담당 촬영과 개인 업무를 확인한다', { skip: !appUrl }, async (t) => {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
    new URL('../.local/playwright', import.meta.url),
  );
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const role of ['director', 'staff']) {
    const page = await browser.newPage({ viewport: { width: 390, height: 840 } });
    const listRequests = [];
    const unexpected = [];
    const unavailable = new Set();
    await page.route('**/api/**', (route) => {
      const { pathname, searchParams } = new URL(route.request().url());
      const respond = (data) => route.fulfill({ json: { data } });
      if (pathname === '/api/session') {
        return respond({ actor: { kind: 'staff', id: 'employee', role, name: '직원' } });
      }
      if (pathname === '/api/shoots') {
        listRequests.push([searchParams.get('mine'), searchParams.get('group')]);
        const today = searchParams.get('group') === 'today';
        return respond({
          shoots: [
            {
              id: 'sample',
              stage: 4,
              packageName: '프로필',
              customerName: today ? '오늘 고객' : '미확정 고객',
              startsAt: today ? '2026-11-30T01:00:00Z' : null,
            },
          ],
          groupCounts: { today: 1, week: 1, preparation: 1, complete: 0 },
        });
      }
      if (pathname === '/api/me/days-off') return respond({ dates: [...unavailable] });
      if (pathname.startsWith('/api/me/days-off/') && route.request().method() === 'PUT') {
        const date = pathname.split('/').at(-1);
        if (route.request().postDataJSON().unavailable) unavailable.add(date);
        else unavailable.delete(date);
        return respond({ dates: [...unavailable] });
      }
      if (pathname === '/api/staff/inbox') {
        return respond({
          items: [
            {
              id: 'n',
              body: '담당 배정 알림',
              status: 'pending',
              createdAt: '2026-11-30T01:00:00Z',
            },
          ],
        });
      }
      unexpected.push(pathname);
      return route.fulfill({ status: 404 });
    });
    await page.goto(new URL('/?view=my-schedule', appUrl).href);
    await page.getByRole('heading', { name: '내 스케줄', exact: true }).waitFor();
    if (role === 'director') {
      await page.getByRole('link', { name: /촬영 일정 확정 전.*미확정 고객/ }).waitFor();
      await page.getByText('오늘 촬영 1', { exact: true }).click();
      await page.getByRole('link', { name: /오늘 고객/ }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('group'), 'today');
      await page.goBack();
      await page.getByRole('link', { name: /미확정 고객/ }).waitFor();
      assert.ok(listRequests.some(([, group]) => group === 'today'));
      assert.ok(listRequests.every(([mine]) => mine === 'true'));
    } else {
      assert.equal(await page.getByRole('tab', { name: '담당 촬영' }).count(), 0);
    }
    await page.getByRole('tab', { name: '근무 불가일' }).click();
    const calendar = page.getByRole('group', { name: /근무 불가일 선택/ });
    const summary = page.getByRole('region', { name: '이달의 근무 불가일' });
    const firstDay = calendar.getByRole('button').first();
    await firstDay.click();
    await summary.locator('time').filter({ hasText: /^1일$/ }).waitFor();
    assert.equal(await firstDay.getAttribute('aria-pressed'), 'true');
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 840 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const bounds = await calendar.boundingBox();
      const summaryBounds = await summary.boundingBox();
      assert.ok(bounds && summaryBounds);
      if (width === 320) assert.ok(summaryBounds.y >= bounds.y + bounds.height);
      if (width === 1440) assert.ok(summaryBounds.x >= bounds.x + bounds.width);
    }
    await firstDay.click();
    await summary.getByText('이번 달에 등록한 근무 불가일이 없습니다.').waitFor();
    await page.getByRole('tab', { name: '담당 알림' }).click();
    await page.getByText(/담당 배정 알림/).waitFor();
    if (role === 'staff') assert.equal(listRequests.length, 0);
    assert.deepEqual(unexpected, []);
    await page.close();
  }
});
