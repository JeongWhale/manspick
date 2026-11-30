// 최근 고객 목록과 더 보기, 검색 조건 조합·초기화, 개별 예약 상세 진입을 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const appUrl = process.env.ADMIN_APP_URL;

test(
  '고객 검색에서 예약을 더 보거나 이름·연락처·패키지·촬영 날짜로 찾아 상세를 연다',
  { skip: !appUrl },
  async () => {
    process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
      new URL('../.local/playwright', import.meta.url),
    );
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const packages = [
        { id: 'profile', name: '프로필' },
        { id: 'hybrid', name: '하이브리드' },
      ];
      const shoots = Array.from({ length: 22 }, (_, index) => ({
        id: `booking-${index}`,
        customerName: index >= 20 ? '김민준' : `예약 고객 ${index + 1}`,
        phoneMasked: `010-****-${1000 + index}`,
        packageId: packages[index % 2].id,
        packageName: packages[index % 2].name,
        startsAt: index === 20 ? '2026-12-07T13:00:00+09:00' : '2026-12-06T13:00:00+09:00',
      }));
      const selected = shoots.at(-1);
      let detailRequests = 0;
      await page.route('**/api/session', (route) =>
        route.fulfill({
          json: { data: { actor: { kind: 'staff', role: 'staff', id: 'staff', name: '운영자' } } },
        }),
      );
      await page.route('**/api/shoots?*', (route) => {
        const params = new URL(route.request().url()).searchParams;
        const query = params.get('q') ?? '';
        const matches = shoots.filter(
          (shoot) =>
            (!params.get('packageId') || shoot.packageId === params.get('packageId')) &&
            (!params.has('shootDate') || shoot.startsAt.slice(0, 10) === params.get('shootDate')) &&
            (shoot.customerName.includes(query) || shoot.phoneMasked.endsWith(query)),
        );
        const start = Number(params.get('cursor'));
        const limit = Number(params.get('limit'));
        assert.equal(limit, 20);
        assert.equal(params.get('distinctCustomers'), 'true');
        return route.fulfill({
          json: {
            data: {
              shoots: matches.slice(start, start + limit),
              nextCursor: matches.length > start + limit ? String(start + limit) : undefined,
              packages: params.has('includePackages') ? packages : undefined,
            },
          },
        });
      });
      await page.route(/\/api\/shoots\/booking-\d+(?:\?.*)?$/, (route) => {
        detailRequests++;
        assert.equal(new URL(route.request().url()).pathname, `/api/shoots/${selected.id}`);
        return route.fulfill({
          json: {
            data: {
              ...selected,
              package: { outfits: 1 },
              addons: [],
              payments: [],
              timeline: [],
              notes: [],
              capabilities: [],
              stage: 1,
              statusLabel: '예약 접수',
              totalAmount: 100000,
              pendingRequests: 0,
            },
          },
        });
      });
      await page.route('**/api/shoots/*/messages', (route) =>
        route.fulfill({ json: { data: { items: [], templates: [] } } }),
      );
      await page.goto(new URL('/?view=profile', appUrl).href);
      await page.getByRole('link', { name: '고객 검색' }).click();
      await page.getByRole('heading', { name: '최근 예약 고객' }).waitFor();
      const rows = page.getByRole('main').locator('li a[href^="/shoots/"]');
      const more = page.getByRole('button', { name: '더 보기' });
      const search = page.getByRole('searchbox');
      const pack = page.getByRole('combobox', { name: '패키지' });
      const date = page.getByLabel('촬영 날짜', { exact: true });
      const reset = page.getByRole('button', { name: /초기화/ });
      await more.waitFor();
      assert.equal(await rows.count(), 20);
      assert.equal(await reset.isVisible(), false);
      const backgrounds = await Promise.all(
        [search, pack, date].map((field) =>
          field.evaluate((el) => getComputedStyle(el).backgroundColor),
        ),
      );
      assert.equal(new Set(backgrounds).size, 1);
      await more.click();
      await rows.nth(21).waitFor();
      assert.equal(await rows.first().getAttribute('href'), '/shoots/booking-0');
      assert.equal(await more.count(), 0);
      for (const width of [1440, 320, 390]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const [customer, pack, date, detail] = await rows.first().evaluate((row) => {
          const bounds = row.getBoundingClientRect();
          return Array.from(row.children, (cell) => {
            const rect = cell.getBoundingClientRect();
            return { left: (rect.left - bounds.left) / bounds.width, top: rect.top };
          });
        });
        assert.ok(customer.left < pack.left && detail.left > 0.85);
        if (width === 1440) {
          assert.ok(pack.left > 0.2 && pack.left < 0.42);
          assert.ok(date.left > 0.5 && date.left < detail.left);
          assert.equal(pack.top, date.top);
          assert.ok(await rows.first().getByText('상세', { exact: true }).isVisible());
        } else {
          assert.equal(pack.left, date.left);
          assert.ok(pack.top < date.top);
        }
      }
      await pack.selectOption('profile');
      await page.getByText('11명 표시', { exact: true }).waitFor();
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const filters = await page.getByRole('search', { name: '고객 검색 조건' }).boundingBox();
        const button = await reset.boundingBox();
        assert.ok(
          filters && button && Math.abs(filters.x + filters.width - button.x - button.width) < 1,
        );
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      await reset.click();
      await page.getByText('20명 표시', { exact: true }).waitFor();
      assert.equal(await pack.inputValue(), '');
      assert.equal(await reset.isVisible(), false);
      assert.ok(await search.evaluate((input) => input === document.activeElement));
      await date.fill('2026-12-06');
      await page.getByRole('heading', { name: '검색 결과', exact: true }).waitFor();
      assert.ok(await reset.isVisible());
      await more.click();
      await page.getByText('21명 표시').waitFor();
      await search.fill('김민준');
      await page.getByText('1명 표시', { exact: true }).waitFor();
      assert.equal(await rows.first().getAttribute('href'), `/shoots/${selected.id}`);
      await date.fill('');
      await page.getByText('2명 표시').waitFor();
      assert.equal(await rows.count(), 2);
      assert.ok(await reset.isVisible());
      await pack.selectOption('hybrid');
      await page.getByText('1명 표시').waitFor();
      assert.equal(await rows.first().getAttribute('href'), `/shoots/${selected.id}`);
      await date.fill('2026-12-07');
      await page.getByText('검색 결과가 없습니다').waitFor();
      await reset.click();
      await page.getByRole('heading', { name: '최근 예약 고객' }).waitFor();
      await more.waitFor();
      assert.deepEqual(await Promise.all([search, pack, date].map((field) => field.inputValue())), [
        '',
        '',
        '',
      ]);
      assert.equal(await reset.isVisible(), false);
      assert.equal(await rows.count(), 20);
      assert.equal(await rows.first().getAttribute('href'), '/shoots/booking-0');
      await date.fill('2026-12-06');
      await rows.first().waitFor();
      await search.fill('1020');
      await page.getByText('검색 결과가 없습니다').waitFor();
      await search.fill('1021');
      await rows.first().waitFor();
      assert.equal(detailRequests, 0);
      await rows.first().focus();
      await page.keyboard.press('Enter');
      await page.getByRole('heading', { name: selected.customerName, exact: true }).waitFor();
      const detailNotice = page
        .getByRole('main')
        .getByText('개발도중 임시 화면입니다.', { exact: true });
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const noticeBounds = await detailNotice.boundingBox();
        const titleBounds = await page
          .getByRole('heading', { name: selected.customerName, exact: true })
          .boundingBox();
        assert.ok(
          noticeBounds && titleBounds && noticeBounds.y + noticeBounds.height <= titleBounds.y,
        );
      }
      assert.equal(new URL(page.url()).pathname, `/shoots/${selected.id}`);
      assert.ok(detailRequests > 0);
      assert.equal(await page.getByRole('searchbox').count(), 0);
    } finally {
      await browser.close();
    }
  },
);
