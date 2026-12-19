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
    await page.clock.setFixedTime(new Date('2026-12-01T16:00:00Z'));
    const listRequests = [];
    const unexpected = [];
    const unavailable = new Set();
    const bookedByMonth = new Map();
    const mutations = [];
    let calendarReads = 0;

    function monthCalendar(month) {
      if (!bookedByMonth.has(month)) {
        // 다음 달은 이미 근무 불가와 일정이 겹쳐 있는 기존 데이터입니다.
        const date = month + (bookedByMonth.size ? '-04' : '-02');
        if (bookedByMonth.size) unavailable.add(date);
        bookedByMonth.set(month, new Set([date]));
      }
      return {
        month,
        dates: [...unavailable].filter((date) => date.startsWith(month + '-')),
        bookedDates: [...bookedByMonth.get(month)],
      };
    }

    await page.route('**/api/**', (route) => {
      const { pathname, searchParams } = new URL(route.request().url());
      const respond = (data) => route.fulfill({ json: { data } });
      if (pathname === '/api/session') {
        return respond({ actor: { kind: 'staff', id: 'employee', role, name: '직원' } });
      }
      if (pathname === '/api/shoots') {
        listRequests.push([searchParams.get('mine'), searchParams.get('group')]);
        const today = searchParams.get('group') === 'today';
        const morningShoot = {
          id: 'morning',
          boardStage: 3,
          packageName: '프로필',
          customerName: '오전 고객',
          startsAt: '2026-12-02T00:00:00Z',
          schedulePriority: 'today',
          statusLabel: '촬영 당일 대기',
        };
        const afternoonShoot = {
          ...morningShoot,
          id: 'afternoon',
          customerName: '오후 고객',
          startsAt: '2026-12-02T04:00:00Z',
        };
        return respond({
          shoots: today
            ? [morningShoot, afternoonShoot]
            : [
                morningShoot,
                afternoonShoot,
                {
                  id: 'sample',
                  boardStage: 1,
                  schedulePriority: 'confirm',
                  packageName: '프로필',
                  customerName: '미확정 고객',
                  startsAt: null,
                  createdAt: '2026-11-30T01:00:00Z',
                  statusLabel: '설문 제출 완료',
                },
                {
                  id: 'complete',
                  boardStage: 6,
                  schedulePriority: 'complete',
                  packageName: '프로필',
                  customerName: '완료 고객',
                  startsAt: '2026-11-28T04:00:00Z',
                  statusLabel: '후기 확인 완료',
                },
              ],
          groupCounts: { today: 2, week: 2, preparation: 1, complete: 1 },
        });
      }
      if (pathname === '/api/me/days-off') {
        calendarReads++;
        return respond(monthCalendar(searchParams.get('month')));
      }
      if (pathname.startsWith('/api/me/days-off/') && route.request().method() === 'PUT') {
        const date = pathname.split('/').at(-1);
        const body = route.request().postDataJSON();
        mutations.push([date, body.unavailable]);
        if (body.unavailable && date.endsWith('-03')) {
          bookedByMonth.get(date.slice(0, 7)).add(date);
          return route.fulfill({
            status: 409,
            json: {
              error: { code: 'DAY_OCCUPIED', message: '예약된 촬영을 먼저 재배정해주세요.' },
            },
          });
        }
        if (body.unavailable) unavailable.add(date);
        else unavailable.delete(date);
        return respond(monthCalendar(date.slice(0, 7)));
      }
      if (pathname === '/api/staff/inbox/unread-count') return respond({ unreadCount: 1 });
      if (pathname === '/api/staff/inbox') {
        return respond({
          unreadCount: 1,
          externalMessages: false,
          items: [
            {
              id: 'n',
              bookingId: 'sample',
              kind: 'assignment',
              body: '담당 배정 알림',
              customerName: '배정 고객',
              startsAt: null,
              readAt: null,
              status: 'pending',
              deliveryQueued: 0,
              createdAt: '2026-11-30T01:00:00Z',
            },
          ],
        });
      }
      unexpected.push(pathname);
      return route.fulfill({ status: 404 });
    });
    await page.goto(new URL('/?view=my-schedule', appUrl).href, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: '내 스케줄', exact: true }).waitFor();
    if (role === 'director') {
      const agenda = page.getByRole('region', { name: '업무 우선순위' });
      await agenda.getByRole('link', { name: /미확정 고객/ }).waitFor();
      const filters = page.getByRole('button', { name: /검색·필터/ });
      const search = page.getByRole('searchbox', { name: '고객 이름 검색' });
      assert.equal(await filters.getAttribute('aria-expanded'), 'false');
      assert.ok(!(await search.isVisible()));
      await filters.focus();
      await page.keyboard.press('Enter');
      await search.fill('오전');
      await filters.click();
      await page.getByRole('button', { name: /검색·필터.*전체.*오전/ }).waitFor();
      await filters.click();
      await search.fill('');
      await filters.click();
      await agenda.getByRole('link', { name: /미확정 고객/ }).waitFor();
      assert.deepEqual(await agenda.getByRole('heading', { level: 3 }).allTextContents(), [
        '오늘 촬영',
        '일정 확정 대기',
        '완료된 예약',
      ]);
      const current = agenda.getByRole('region', { name: '오늘 촬영' });
      await current.getByText('이른 시간순', { exact: true }).waitFor();
      const morning = current.getByRole('link', { name: /오전 고객/ });
      const afternoon = current.getByRole('link', { name: /오후 고객/ });
      await morning.getByText('3 · 촬영 당일', { exact: true }).waitFor();
      await agenda
        .getByRole('link', { name: /미확정 고객/ })
        .getByText('1 · 예약 및 결제 완료', { exact: true })
        .waitFor();
      await agenda
        .getByRole('link', { name: /완료 고객/ })
        .getByText('6 · 후기 및 설문 완료', { exact: true })
        .waitFor();
      for (const width of [320, 1440]) {
        await page.setViewportSize({ width, height: 840 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const first = await morning.boundingBox();
        const second = await afternoon.boundingBox();
        assert.ok(
          first && second && second.y >= first.y + first.height,
          '같은 우선순위의 촬영은 한 열로 이어진다',
        );
      }
      await page.getByText('오늘 촬영 2', { exact: true }).click();
      await page.waitForURL((url) => url.searchParams.get('group') === 'today');
      await page.waitForFunction(
        () =>
          !document.body.innerText.includes('미확정 고객') &&
          document.body.innerText.includes('오후 고객'),
      );
      assert.equal(new URL(page.url()).searchParams.get('group'), 'today');
      await page.setViewportSize({ width: 390, height: 840 });
      await page.getByRole('button', { name: /검색·필터.*오늘 촬영/ }).waitFor();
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
    const bookedDay = calendar.getByRole('button').nth(1);
    const conflictDay = calendar.getByRole('button').nth(2);
    await bookedDay.getByText('오늘', { exact: true }).waitFor();
    assert.equal(await bookedDay.getAttribute('aria-current'), 'date');
    assert.equal(await calendar.getByText('오늘', { exact: true }).count(), 1);
    assert.ok(await bookedDay.isDisabled());
    await bookedDay.getByText('일정 있음', { exact: true }).waitFor();
    await bookedDay.evaluate((button) => button.click());
    await firstDay.click();
    await summary.locator('time').filter({ hasText: /^1일$/ }).waitFor();
    assert.equal(await firstDay.getAttribute('aria-pressed'), 'true');
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 840 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const bounds = await calendar.boundingBox();
      const summaryBounds = await summary.boundingBox();
      assert.ok(bounds && summaryBounds);
      const captionsFit = await bookedDay.evaluate((button) => {
        const cell = button.getBoundingClientRect();
        return [...button.querySelectorAll('span')].every((caption) => {
          const range = document.createRange();
          range.selectNodeContents(caption);
          return [...range.getClientRects()].every(
            (text) =>
              text.width > 0 &&
              text.height > 0 &&
              text.left >= cell.left - 1 &&
              text.right <= cell.right + 1 &&
              text.top >= cell.top - 1 &&
              text.bottom <= cell.bottom + 1,
          );
        });
      });
      assert.ok(
        captionsFit,
        width + 'px 달력에서 오늘 표시와 일정 문구가 이웃 날짜를 가리지 않는다',
      );
      if (width === 320) assert.ok(summaryBounds.y >= bounds.y + bounds.height);
      if (width === 1440) assert.ok(summaryBounds.x >= bounds.x + bounds.width);
    }
    await firstDay.click();
    await summary.getByText('이번 달에 등록한 근무 불가일이 없습니다.').waitFor();
    const readsBeforeConflict = calendarReads;
    assert.ok(await conflictDay.isEnabled());
    await conflictDay.click();
    await conflictDay.getByText('일정 있음', { exact: true }).waitFor();
    assert.ok(await conflictDay.isDisabled());
    assert.ok(calendarReads > readsBeforeConflict, '저장 중 생긴 일정 충돌은 달력을 재조회한다');
    await page.getByRole('button', { name: '다음 달' }).click();
    const overlap = calendar.getByRole('button').nth(3);
    await summary.locator('time').filter({ hasText: /^4일$/ }).waitFor();
    assert.equal(await calendar.getByText('오늘', { exact: true }).count(), 0);
    assert.ok(await bookedDay.isEnabled(), '다른 달의 일정으로 두 번째 날짜를 막지 않는다');
    await overlap.getByText('일정 있음', { exact: true }).waitFor();
    assert.equal(await overlap.getAttribute('aria-pressed'), 'true');
    await overlap.click();
    await summary.getByText('이번 달에 등록한 근무 불가일이 없습니다.').waitFor();
    assert.ok(await overlap.isDisabled(), '기존 근무 불가 등록만 해제하고 새 등록은 차단한다');
    await overlap.evaluate((button) => button.click());
    await page.getByRole('button', { name: '이전 달' }).click();
    await conflictDay.getByText('일정 있음', { exact: true }).waitFor();
    assert.ok(await bookedDay.isDisabled());
    assert.deepEqual(
      mutations.map(([date, state]) => [date.slice(-2), state]),
      [
        ['01', true],
        ['01', false],
        ['03', true],
        ['04', false],
      ],
    );
    assert.equal(await summary.locator('time').count(), 0);
    await page.getByRole('tab', { name: '내 알림', exact: true }).click();
    await page.getByText(/담당 배정 알림/).waitFor();
    if (role === 'staff') assert.equal(listRequests.length, 0);
    assert.deepEqual(unexpected, []);
    await page.close();
  }
});
