// 운영 주간표의 슬롯 표시와 촬영별 건수를 실제 관리자 화면에서 확인합니다.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const appUrl = process.env.ADMIN_APP_URL;
test(
  '주간표는 여러 타임에 걸친 촬영을 한 건으로 세고 빈 칸을 불가로 표시한다',
  {
    skip: !appUrl,
  },
  async () => {
    process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
      new URL('../.local/playwright', import.meta.url),
    );
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.route('**/api/session', (route) =>
        route.fulfill({
          json: { data: { actor: { kind: 'staff', role: 'staff', id: 's', name: '직원' } } },
        }),
      );
      const recentAssignments = ['서준', '지호'].map((name, index) => ({
        id: `recent-${index}`,
        customerName: name,
        packageName: '프로필',
        stage: 2,
        statusLabel: '촬영 준비',
      }));
      for (const shoot of recentAssignments) {
        await page.route(`**/api/shoots/${shoot.id}`, (route) =>
          route.fulfill({
            json: {
              data: {
                ...shoot,
                directorId: 'd',
                capabilities: [],
                assignmentCandidates: ['d', 'other'].map((directorId) => ({
                  directorId,
                  name: directorId === 'd' ? '디렉터' : '휴무자',
                  skillEligible: true,
                  available: directorId === 'd',
                  reason: '희망 일정에 가능한 시간이 없습니다.',
                })),
              },
            },
          }),
        );
      }
      const requestedWeeks = [];
      await page.route('**/api/schedule?*', (route) => {
        const week = new URL(route.request().url()).searchParams.get('week');
        requestedWeeks.push(week);
        const slot = { directorId: 'd', date: '2026-11-27', time: '11:00' };
        const dates = Array.from({ length: 7 }, (_, i) => {
          const day = new Date(week);
          day.setUTCDate(day.getUTCDate() + i);
          return day.toISOString().slice(0, 10);
        });
        return route.fulfill({
          json: {
            data: {
              directors: [
                { id: 'd', name: '디렉터' },
                { id: 'other', name: '휴무자' },
              ],
              recentAssignments,
              slots:
                requestedWeeks.length > 1
                  ? dates.map((date, index) => ({
                      ...slot,
                      date,
                      state: 'reserved',
                      shootId: `day-${index}`,
                    }))
                  : [
                      { ...slot, state: 'reserved', shootId: 'a/b' },
                      { ...slot, state: 'unavailable' },
                      { ...slot, time: '13:00', state: 'held', shootId: 'a/b' },
                      { ...slot, time: '15:00', state: 'unavailable' },
                      { ...slot, time: '17:00', state: 'available' },
                    ],
            },
          },
        });
      });
      await page.goto(new URL('/?view=calendar', appUrl).href);
      const customer = page.getByRole('link', { name: '지호', exact: true });
      assert.equal(await customer.getAttribute('href'), '/shoots/recent-1');
      await page.getByRole('button', { name: '지호 배정 결과 보기' }).click();
      await page.getByRole('heading', { name: '지호 · 자동 배정 결과' }).waitFor();
      const candidates = page.getByRole('table', { name: '자동 배정 후보' }).locator('tbody tr');
      const backgrounds = await candidates.evaluateAll((rows) =>
        rows.map((row) => getComputedStyle(row).backgroundColor),
      );
      assert.equal(backgrounds.length, 2);
      assert.notEqual(backgrounds[0], backgrounds[1]);
      const first = page.locator('a[data-state="reserved"]');
      assert.equal(await first.getAttribute('href'), '/shoots/a%2Fb');
      assert.match(await first.innerText(), /11:00\s*예약/);
      assert.match(await page.locator('a[data-state="held"]').innerText(), /13:00\s*잠금/);
      assert.equal(await page.getByText('이번 주 1건', { exact: true }).count(), 1);
      assert.equal(await page.getByText('이번 주 0건', { exact: true }).count(), 1);
      assert.equal(await page.locator('div[data-state="unavailable"]').count(), 5);
      assert.match(await page.locator('div[data-state="available"]').innerText(), /17:00\s*가능/);
      await page.setViewportSize({ width: 320, height: 800 });
      await page.getByRole('button', { name: '다음 주' }).click();
      const dayButtons = page.getByRole('group', { name: '조회 날짜' }).getByRole('button');
      await dayButtons.nth(6).waitFor();
      assert.notEqual(requestedWeeks[0], requestedWeeks.at(-1));
      await dayButtons.nth(1).click();
      assert.equal(await dayButtons.nth(1).getAttribute('aria-pressed'), 'true');
      const visibleSlot = page
        .getByRole('table', { name: '디렉터별 주간 시간표' })
        .getByRole('link');
      assert.equal(await visibleSlot.count(), 1);
      assert.equal(await visibleSlot.getAttribute('href'), '/shoots/day-1');
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        true,
      );
    } finally {
      await browser.close();
    }
  },
);
