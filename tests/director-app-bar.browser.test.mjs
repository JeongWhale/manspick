// 디렉터 촬영 화면에서 뒤로가기와 로고 순서, 제목·배지 표시와 키보드 이동을 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const appUrl = process.env.ADMIN_APP_URL;

test('디렉터 앱바는 뒤로가기 다음에 맨즈픽 로고를 표시한다', { skip: !appUrl }, async () => {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
    new URL('../.local/playwright', import.meta.url),
  );
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const shoot = {
      id: 'header-sample',
      customerName: '긴이름테스트고객입니다',
      startsAt: '2026-11-01T01:00:00Z',
      stage: 3,
      boardStage: 3,
      packageName: '원',
      package: { duration: 60, outfits: 1 },
      addons: [],
      notes: [
        {
          id: 'director-note',
          text: '촬영 전 안경 반사 확인',
          authorName: '운영자',
          createdAt: '2026-10-30T02:00:00Z',
        },
      ],
      fieldMemo: '',
      fieldChecklist: { checks: [] },
      capabilities: ['save_field_checklist'],
    };
    await page.route('**/api/session', (route) =>
      route.fulfill({
        json: { data: { actor: { kind: 'staff', role: 'director', id: 'd', name: '디렉터' } } },
      }),
    );
    await page.route(/\/api\/shoots\/header-sample(?:\?.*)?$/, (route) =>
      route.fulfill({ json: { data: shoot } }),
    );
    await page.route('**/api/shoots/header-sample/messages', (route) =>
      route.fulfill({ json: { data: { items: [], templates: [] } } }),
    );
    const path = '/shoots/header-sample';
    await page.goto(new URL(path + '?screen=field', appUrl).href, {
      waitUntil: 'commit',
      timeout: 120000,
    });
    const back = page.getByRole('link', { name: '이전 화면', exact: true });
    const header = page.locator('header').filter({ has: back });
    const logo = header.getByText('MANSPICK', { exact: true });
    for (const screen of ['field', 'manage']) {
      const title = header.getByText(screen === 'field' ? '촬영 당일' : shoot.customerName, {
        exact: true,
      });
      await title.waitFor({ timeout: 120000 });
      await page.evaluate(() => document.fonts.ready);
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 840 });
        const arrow = await back.boundingBox();
        const brand = await logo.boundingBox();
        const name = await title.boundingBox();
        assert.ok(arrow.x >= 0 && arrow.x + arrow.width <= brand.x);
        assert.ok(arrow.y < brand.y + brand.height && brand.y < arrow.y + arrow.height);
        assert.ok(brand.x + brand.width <= width && name.x + name.width <= width);
        if (screen === 'field') {
          const badge = await header.getByText('3 · 촬영 당일', { exact: true }).boundingBox();
          assert.ok(name.x + name.width <= badge.x && brand.x + brand.width <= badge.x);
          assert.ok(badge.x + badge.width <= width);
        }
      }
      assert.equal(
        await back.getAttribute('href'),
        screen === 'field' ? path + '?screen=manage' : '/?view=my-schedule',
      );
      if (screen === 'field') {
        await back.focus();
        await page.keyboard.press('Enter');
        await page.waitForURL(new URL(path + '?screen=manage', appUrl).href);
      }
    }
    const notes = page.getByRole('region', { name: '촬영 메모', exact: true });
    assert.ok(await notes.getByText('촬영 전 안경 반사 확인', { exact: true }).isVisible());
    assert.equal(await notes.getByRole('button', { name: '메모 작성' }).count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    const openChecklist = page.getByRole('link', { name: '촬영 당일 체크리스트 시작' });
    const field = page.getByRole('heading', { name: '현장 기록' });
    await openChecklist.click();
    await field.waitFor();
    assert.equal(new URL(page.url()).searchParams.get('screen'), 'field');
    await page.goBack();
    await openChecklist.waitFor();
    assert.equal(new URL(page.url()).searchParams.get('screen'), 'manage');
    await page.goForward();
    await field.waitFor();
    assert.equal(new URL(page.url()).searchParams.get('screen'), 'field');
  } finally {
    await browser.close();
  }
});
