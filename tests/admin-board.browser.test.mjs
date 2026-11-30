// 고객 보드의 단계, 디렉터 배정 상태와 미발송 안내 필터를 검증합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const appUrl = process.env.ADMIN_APP_URL;
const labels = [
  '예약 및 결제 완료 (일정 대기)',
  '촬영 준비중 (일정 확정)',
  '촬영 당일',
  '촬영 완료',
  '보정 및 전달 완료 (촬영 후 14일내)',
  '후기 및 설문 완료 (촬영 후 14일내)',
];

test('고객 보드는 새 단계와 고객별 제출 결과를 표시한다', { skip: !appUrl }, async () => {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
    new URL('../.local/playwright', import.meta.url),
  );
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route('**/api/session', (route) =>
      route.fulfill({
        json: {
          data: {
            staffWorkspace: 'demo',
            actor: { kind: 'staff', role: 'staff', id: 'operator', name: '직원' },
          },
        },
      }),
    );
    await page.clock.setFixedTime(new Date('2026-01-14T15:30:00Z'));
    const startTimes = [
      '2026-01-14T15:00:00Z',
      null,
      '2026-01-16T04:00:00Z',
      '2026-01-16T05:00:00Z',
      '2026-01-14T16:30:00Z',
      '2026-01-14T14:59:00Z',
    ];
    const shoots = labels.map((_, index) => ({
      id: `sample-${index}`,
      customerName: index === 0 ? '긴이름테스트고객입니다' : `고객 ${index + 1}`,
      directorName: index < 2 ? null : '정디렉터',
      packageName: index % 2 === 0 ? '하이브리드' : '원',
      boardStage: index + 1,
      stage: 5,
      profileSubmitted: index % 2 === 0,
      statusLabel: '이전 상태 문구',
      nextAction: '이전 다음 동작',
      startsAt: startTimes[index] ?? null,
    }));
    await page.route('**/api/shoots/board?*', (route) => {
      const query = new URL(route.request().url()).searchParams;
      assert.equal(
        query.get('kanban'),
        String(query.get('pending') !== 'true' && query.get('requests') !== 'true'),
      );
      const pending = query.get('pending') === 'true';
      return route.fulfill({
        json: {
          data: {
            shoots: pending
              ? [
                  {
                    ...shoots[0],
                    customerName: '입금대기고객',
                    boardStage: null,
                    statusLabel: '입금 대기',
                    pendingNotifications: 1,
                  },
                ]
              : shoots,
            matchesByStage: pending ? [0, 0, 0, 0, 0, 0] : [2, 1, 1, 1, 1, 1],
            counts: { total: 7, today: 0, pendingTemplates: 0, depositRequests: 0, requests: 0 },
            facets: { directors: [], packages: [], addons: [] },
            totalMatches: pending ? 1 : 7,
            pageSize: 6,
            page: 1,
          },
        },
      });
    });
    await page.route('**/api/catalog', (route) =>
      route.fulfill({ json: { data: { packages: [], addons: [] } } }),
    );
    await page.route('**/api/availability?*', (route) =>
      route.fulfill({ json: { data: { days: [] } } }),
    );
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(new URL('/?view=board', appUrl).href);
    const board = page.getByRole('region', { name: '6단계 촬영 보드' });
    await board.waitFor();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const main = page.getByRole('main');
      const register = main.getByRole('button', { name: '+ 고객 수동 등록', exact: true });
      const registerBox = await register.boundingBox();
      assert.ok(registerBox && registerBox.width < 130, `${width}px 화면의 수동 등록 버튼 너비`);
      assert.equal(registerBox.height, 36);
      await register.click();
      const dialog = page.getByRole('dialog', { name: '고객 수동 등록', exact: true });
      await dialog.getByRole('textbox', { name: '고객 이름' }).waitFor();
      await dialog.getByRole('button', { name: '닫기', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      const disclosure = main.getByRole('button', { name: '검색 및 필터', exact: true });
      const search = main.getByRole('searchbox', { name: '고객 검색' });
      const week = main.getByRole('button', { name: '이번 주', exact: true });
      const chips = [
        main.getByRole('button', { name: '전체', exact: true }),
        main.getByRole('button', { name: '오늘 촬영', exact: true }),
        week,
        ...['디렉터', '패키지', '부가서비스'].map((name) => main.getByRole('combobox', { name })),
        main.getByRole('button', { name: '미발송 안내만' }),
        main.getByRole('button', { name: /요청 있음/ }),
      ];
      if (width === 390) {
        assert.equal(await disclosure.getAttribute('aria-expanded'), 'false');
        assert.equal(await search.isVisible(), false);
        for (const chip of chips) assert.equal(await chip.isVisible(), false);
        await disclosure.press('Enter');
        assert.equal(await disclosure.getAttribute('aria-expanded'), 'true');
        assert.ok(await search.isVisible());
        const boxes = await Promise.all(chips.map((chip) => chip.boundingBox()));
        assert.ok(boxes.every(Boolean));
        assert.equal(new Set(boxes.map((box) => Math.round(box.y + box.height / 2))).size, 2);
        const rightEdges = boxes.map((box) => box.x + box.width);
        const lastChip = chips[rightEdges.indexOf(Math.max(...rightEdges))];
        await lastChip.scrollIntoViewIfNeeded();
        assert.ok(
          await lastChip.evaluate((node) => {
            const { x, y, width, height } = node.getBoundingClientRect();
            return node.contains(document.elementFromPoint(x + width / 2, y + height / 2));
          }),
        );
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        );
        await search.fill('1003');
        await week.click();
        await disclosure.click();
        assert.equal(await disclosure.getAttribute('aria-expanded'), 'false');
        assert.equal(await week.isVisible(), false);
        assert.equal(await search.isVisible(), false);
        await disclosure.press('Space');
        assert.equal(await search.inputValue(), '1003');
        assert.equal(await week.getAttribute('aria-pressed'), 'true');
        await main.getByRole('button', { name: '초기화', exact: true }).click();
        assert.equal(await search.inputValue(), '');
        await disclosure.click();
        await board.waitFor();
      } else {
        assert.equal(await disclosure.isVisible(), false);
        assert.ok(await search.isVisible());
        for (const chip of chips) assert.ok(await chip.isVisible());
        assert.equal(await week.getAttribute('aria-pressed'), 'false');
      }
      const heading = main.getByRole('heading', { level: 1, name: '고객 보드' });
      assert.ok(await heading.isVisible());
      assert.equal(
        await main
          .locator('header')
          .first()
          .getByText(/전체 촬영/)
          .count(),
        0,
      );
      assert.equal(await main.locator('header').first().locator('h1:first-child').count(), 1);
      assert.equal(await main.getByText(/공개 체험 공간입니다|ADMIN · 2-1/).count(), 0);
      assert.equal(await main.locator('[aria-label="운영 현황"]').count(), 0);
      for (const [index, label] of labels.entries()) {
        const column = board.getByRole('region', {
          name: `${label} 검색 결과 ${index === 0 ? 2 : 1}건`,
        });
        const card = column.getByRole('link');
        const badge = column.locator('header [data-tone]');
        assert.equal(await badge.innerText(), `${index + 1} · ${label.split(' (')[0]}`);
        const packageLines = await card
          .getByText(shoots[index].packageName, { exact: true })
          .evaluate((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return range.getClientRects().length;
          });
        assert.equal(packageLines, 1);
        assert.equal(await card.getAttribute('href'), `/shoots/sample-${index}`);
        const icons = card.locator('svg[data-icon]');
        if (index >= 3) {
          assert.doesNotMatch(await card.innerText(), /설문(?:입력)? (?:완료|미완료)/);
          assert.equal(await icons.count(), 2);
          continue;
        }
        const state = shoots[index].profileSubmitted ? '완료' : '미완료';
        const surveyText = `설문 ${state}`;
        assert.ok(await column.getByRole('link', { name: new RegExp(surveyText) }).isVisible());
        const phrase = card.getByText(surveyText, { exact: true });
        const phraseColors = await phrase.evaluate((node) => [
          ...new Set(
            [node, ...node.querySelectorAll('*')].map((part) => getComputedStyle(part).color),
          ),
        ]);
        assert.equal(phraseColors.length, 1);
        const [tint, accent] = await phrase.evaluate((node, submitted) => {
          const style = getComputedStyle(node);
          const ctx = document.createElement('canvas').getContext('2d');
          return [
            style.color,
            style.getPropertyValue(
              submitted ? '--mp-color-status-success' : '--mp-color-status-danger',
            ),
          ].map((value) => {
            ctx.fillStyle = value;
            ctx.fillRect(0, 0, 1, 1);
            const [red, green] = ctx.getImageData(0, 0, 1, 1).data;
            return green - red;
          });
        }, shoots[index].profileSubmitted);
        assert.ok(shoots[index].profileSubmitted ? tint > 0 : tint < 0);
        assert.ok(Math.abs(tint) < Math.abs(accent));
        const rows = await icons.evaluateAll((nodes) =>
          nodes.map((icon) => {
            const row = icon.parentElement;
            const style = getComputedStyle(row);
            const svg = getComputedStyle(icon);
            return {
              name: icon.dataset.icon,
              text: row.textContent.trim(),
              layout: [style.fontSize, style.lineHeight, style.columnGap, style.alignItems],
              icon: [svg.width, svg.height, svg.color, icon.getAttribute('aria-hidden')],
            };
          }),
        );
        const [survey, ...details] = rows;
        assert.equal(survey.text, surveyText);
        assert.notEqual(phraseColors[0], survey.icon[2]);
        assert.deepEqual(
          rows.map((row) => row.name),
          shoots[index].startsAt
            ? ['solar/document-text-bold', 'calendar', 'people']
            : ['solar/document-text-bold', 'calendar'],
        );
        for (const other of details) {
          assert.deepEqual(survey.layout, other.layout);
          assert.deepEqual(survey.icon, other.icon);
        }
      }
      const textColor = (label) =>
        board
          .getByText(label, { exact: true })
          .first()
          .evaluate((node) => getComputedStyle(node).color);
      const incomplete = await textColor('설문 미완료');
      assert.equal(await textColor('일정 선택 전'), incomplete);
      const complete = await textColor('설문 완료');
      assert.equal(await textColor('1/15 (목) 00:00'), complete);
      assert.equal(await textColor('1/16 (금) 13:00'), complete);
      const neutral = await board
        .locator('svg[data-icon="calendar"]')
        .first()
        .evaluate((node) => getComputedStyle(node).color);
      for (const shoot of shoots) {
        const card = board.locator(`a[href="/shoots/${shoot.id}"]`);
        const director = card.getByText(shoot.directorName ?? '디렉터 미정', { exact: true });
        if (!shoot.startsAt) {
          assert.equal(await director.count(), 0);
          continue;
        }
        const color = await director.evaluate((node) => getComputedStyle(node).color);
        const assignedColor = shoot.boardStage >= 4 ? neutral : complete;
        assert.equal(color, shoot.directorName ? assignedColor : incomplete);
      }
      assert.equal(await textColor('1/16 (금) 14:00'), neutral);
      assert.equal(await textColor('1/15 (목) 01:30'), neutral);
      assert.equal(await textColor('1/14 (수) 23:59'), neutral);
      assert.doesNotMatch(
        await board.innerText(),
        /내정보 입력 (?:완료|미완료)|이전 상태 문구|다음:/,
      );
      const dotTokens = [
        '--mp-color-text-secondary',
        '--mp-color-text-accent',
        '--mp-color-status-warning',
        '--mp-color-status-purple-label',
        '--mp-color-status-pink',
        '--mp-color-status-success',
      ];
      const badges = board.locator('header [data-tone]');
      assert.equal(await badges.count(), dotTokens.length);
      for (const [index, dotToken] of dotTokens.entries()) {
        const tokens = {
          dot: dotToken,
          text: '--mp-color-text-primary',
        };
        const { actual, expected } = await badges.nth(index).evaluate((badge, tokens) => {
          const style = getComputedStyle(badge);
          const ctx = document.createElement('canvas').getContext('2d');
          const color = (value) => {
            ctx.fillStyle = value;
            return ctx.fillStyle;
          };
          const dot = badge.querySelector('[aria-hidden="true"]');
          const text = [badge, ...badge.querySelectorAll(':not([aria-hidden="true"])')];
          return {
            actual: {
              text: [...new Set(text.map((node) => color(getComputedStyle(node).color)))],
              opacity: [...new Set(text.map((node) => getComputedStyle(node).opacity))],
              fill: color(style.backgroundColor),
              dot: color(getComputedStyle(dot).backgroundColor),
            },
            expected: {
              text: [color(style.getPropertyValue(tokens.text))],
              opacity: ['1'],
              fill: color('transparent'),
              dot: color(style.getPropertyValue(tokens.dot)),
            },
          };
        }, tokens);
        assert.deepEqual(actual, expected, `${width}px 보드의 ${index + 1}단계 배지`);
      }
    }
    assert.equal(
      await page.getByRole('button', { name: /리스트로 보기|보드로 보기|필터 저장/ }).count(),
      0,
    );
    const search = page.getByRole('searchbox');
    const allDates = page.getByRole('button', { name: '전체', exact: true });
    await search.fill('고객');
    for (const [label, scope] of [
      ['오늘 촬영', 'today'],
      ['이번 주', 'week'],
    ]) {
      const chip = page.getByRole('button', { name: label, exact: true });
      for (const expected of [scope, 'all']) {
        const request = page.waitForRequest((req) => {
          const url = new URL(req.url());
          return url.pathname === '/api/shoots/board' && url.searchParams.get('scope') === expected;
        });
        await chip.click();
        const query = new URL((await request).url()).searchParams;
        assert.equal(query.get('search'), '고객');
        assert.equal(query.get('page'), '1');
        assert.equal(await chip.getAttribute('aria-pressed'), String(expected === scope));
        assert.equal(await allDates.getAttribute('aria-pressed'), String(expected === 'all'));
      }
    }
    await page.reload();
    await board.waitFor();
    assert.equal(await search.inputValue(), '');
    const pendingChip = page.getByRole('button', { name: '미발송 안내만' });
    await pendingChip.click();
    const pendingCard = page.getByRole('region', { name: '단계 외 촬영' }).getByRole('link');
    await pendingCard.waitFor();
    assert.match(await pendingCard.innerText(), /입금대기고객/);
    assert.match(await pendingCard.innerText(), /미발송 안내 1건/);
    assert.equal(await pendingChip.getAttribute('aria-pressed'), 'true');
  } finally {
    await browser.close();
  }
});
