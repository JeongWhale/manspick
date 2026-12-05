// 배정 대기 목록의 우선순위와 후보 비교, 주간표의 데스크톱·모바일 동작을 확인합니다.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const appUrl = process.env.ADMIN_APP_URL;
test(
  '확인 필요 예약에서 후보를 선택하고 주간표의 시간대와 휴무를 확인한다',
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
        customerId: `customer-${index}`,
        customerName: name,
        packageName: '프로필',
        stage: 2,
        statusLabel: '촬영 준비',
      }));
      const attentionAssignments = [
        {
          id: 'expired',
          customerName: '민재',
          packageName: '프로필',
          reason: 'options_expired',
          waitingSince: new Date(Date.now() - 50 * 3_600_000).toISOString(),
        },
        {
          id: 'pending',
          customerName: '지민',
          packageName: '스타일링',
          reason: 'awaiting_confirmation',
          waitingSince: new Date(Date.now() - 3 * 3_600_000).toISOString(),
        },
      ];
      const detailRequests = [];
      for (const shoot of [...recentAssignments, ...attentionAssignments]) {
        await page.route(`**/api/shoots/${shoot.id}`, (route) => {
          detailRequests.push(shoot.id);
          return route.fulfill({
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
          });
        });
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
              attentionAssignments: requestedWeeks.length === 1 ? attentionAssignments : [],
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
                      { ...slot, time: '13:00', state: 'reserved', shootId: 'a/b' },
                      { ...slot, time: '15:00', state: 'unavailable' },
                      { ...slot, time: '17:00', state: 'available' },
                    ],
            },
          },
        });
      });
      await page.goto(new URL('/?view=calendar', appUrl).href);
      const guideButton = page.getByRole('button', { name: '디렉터 배정 안내' });
      await guideButton.click();
      const guide = page.getByRole('dialog', { name: '디렉터 배정 안내' });
      await guide.getByText('담당 디렉터는 언제 정해지나요?').waitFor();
      assert.ok(await guide.getByText('담당자를 직접 바꾸려면?').isVisible());
      await page.keyboard.press('Escape');
      await guide.waitFor({ state: 'hidden' });
      assert.ok(await guideButton.evaluate((button) => document.activeElement === button));
      const attentionTab = page.getByRole('tab', { name: '일정 확인 필요 2건', selected: true });
      await attentionTab.waitFor();
      const panel = page.getByRole('tabpanel', { name: '일정 확인 필요 2건' });
      assert.deepEqual(await panel.getByRole('link').allTextContents(), ['민재', '지민']);
      assert.ok(await panel.getByText('희망 일정 만료').isVisible());
      assert.ok(await panel.getByText('2일 대기').isVisible());
      assert.ok(await panel.getByText('설문 제출 후 미확정').isVisible());
      assert.ok(await panel.getByText('3시간 대기').isVisible());
      const comparison = page.getByRole('table', { name: '자동 배정 후보' });
      assert.equal(await comparison.count(), 0);
      assert.deepEqual(detailRequests, []);
      await panel.getByRole('button', { name: '민재 배정 후보 비교' }).click();
      await comparison.waitFor();
      assert.deepEqual(detailRequests, ['expired']);
      await panel.getByRole('button', { name: '민재 배정 후보 접기' }).click();
      await comparison.waitFor({ state: 'detached' });
      await page.getByRole('tab', { name: '최근 배정' }).click();
      const customer = page.getByRole('link', { name: '지호', exact: true });
      assert.equal(await customer.getAttribute('href'), '/user/customer-1?shoot=recent-1');
      await page.getByRole('button', { name: '지호 배정 후보 비교' }).click();
      await page.getByRole('heading', { name: '지호 · 자동 배정 결과' }).waitFor();
      const candidates = page.getByRole('table', { name: '자동 배정 후보' }).locator('tbody tr');
      const backgrounds = await candidates.evaluateAll((rows) =>
        rows.map((row) => getComputedStyle(row).backgroundColor),
      );
      assert.equal(backgrounds.length, 2);
      assert.notEqual(backgrounds[0], backgrounds[1]);
      const reservations = page.locator('a[data-state="reserved"]');
      const first = reservations.first();
      assert.equal(await first.getAttribute('href'), '/shoots/a%2Fb');
      assert.match(await first.innerText(), /11:00\s*예약/);
      assert.match(await reservations.nth(1).innerText(), /13:00\s*예약/);
      assert.equal(await page.getByText('이번 주 1건', { exact: true }).count(), 1);
      assert.equal(await page.getByText('이번 주 0건', { exact: true }).count(), 1);
      assert.equal(await page.locator('div[data-state="unavailable"]').count(), 5);
      assert.match(await page.locator('div[data-state="available"]').innerText(), /17:00\s*가능/);
      await page.setViewportSize({ width: 320, height: 800 });
      await page
        .getByRole('region', { name: '주간 스케줄' })
        .getByRole('button', { name: '휴무 · 불가 등록' })
        .click();
      await page.getByRole('dialog', { name: '디렉터 휴무 · 불가 등록' }).waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: '다음 주' }).click();
      await page.getByRole('tab', { name: '일정 확인 필요 0건' }).click();
      await page.getByText('일정 확인이 필요한 예약이 없습니다').waitFor();
      assert.equal(await comparison.count(), 0);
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
