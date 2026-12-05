// 진행 보드의 단계, 디렉터 배정 상태와 고객 안내 발송 확인 필터를 검증합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const appUrl = process.env.ADMIN_APP_URL;
const labels = [
  '예약 및 결제 완료 (일정 대기)',
  '촬영 준비중 (일정 확정)',
  '촬영 당일',
  '촬영 완료',
  '보정 및 전달 완료 (촬영 후 10일 이내)',
  '후기 및 설문 완료 (촬영 후 10일 이내)',
];

async function launchBrowser() {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
    new URL('../.local/playwright', import.meta.url),
  );
  const { chromium } = await import('playwright');
  return chromium.launch();
}

async function openStaffPage(browser) {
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
  return page;
}

async function surfaceColors(locator) {
  return locator.evaluate((node) => {
    for (const animation of node.getAnimations()) animation.finish();
    const style = getComputedStyle(node);
    const ctx = document.createElement('canvas').getContext('2d');
    const rgb = (color) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3);
    };
    return {
      border: rgb(style.borderTopColor),
      fill: rgb(style.backgroundColor),
      text: rgb(style.color),
    };
  });
}

async function assertSelection(button, selected) {
  assert.equal(await button.getAttribute('aria-pressed'), String(selected));
  assert.equal(await button.locator('svg[data-icon*="check"]:visible').count(), selected ? 1 : 0);
}

test(
  '가상 직원의 화면에서 배정한 뒤 디렉터가 확인하면 운영자가 결과를 다시 조회한다',
  { skip: !appUrl },
  async () => {
    const browser = await launchBrowser();
    let assignment = { directorId: null, confirmedAt: null, version: 0 };
    let managerPage;
    try {
      for (const role of ['admin', 'staff', 'director']) {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        const blocked = [];
        const actor = {
          kind: 'staff',
          role,
          isCeo: role === 'admin',
          id: 'fixture-' + role,
          name: '가상 직원',
        };
        const shoot = {
          id: 'fixture-shoot',
          customerName: '가상 고객',
          packageName: '프로필',
          stage: 3,
          boardStage: 1,
          statusLabel: '준비 중',
          startsAt: null,
        };
        await page.route('**/api/**', (route) => {
          const path = new URL(route.request().url()).pathname;
          const respond = (data) => route.fulfill({ json: { data } });
          if (path === '/api/session') return respond({ fixture: true, actor });
          if (
            path === '/api/fixture/assignments/fixture-shoot' &&
            route.request().method() === 'PUT'
          ) {
            const { directorId, version } = route.request().postDataJSON();
            assert.equal(version, assignment.version);
            assert.ok(directorId === null || directorId === 'fixture-director');
            assignment = { directorId, confirmedAt: null, version: version + 1 };
            return respond(assignment);
          }
          if (
            path === '/api/fixture/assignments/fixture-shoot/confirm' &&
            role === 'director' &&
            route.request().method() === 'POST'
          ) {
            const { version } = route.request().postDataJSON();
            assert.equal(version, assignment.version);
            assert.equal(assignment.directorId, actor.id);
            assignment = {
              ...assignment,
              confirmedAt: new Date().toISOString(),
              version: version + 1,
            };
            return respond(assignment);
          }
          if (path === '/api/shoots' && role === 'director')
            return respond({
              shoots:
                assignment.directorId === actor.id
                  ? [{ ...shoot, fixtureAssignment: assignment }]
                  : [],
              groupCounts: { today: 0, week: 0, preparation: 1, complete: 0 },
            });
          if (path === '/api/shoots/board')
            return respond({
              shoots: [{ ...shoot, fixtureAssignment: assignment }],
              matchesByStage: [1, 0, 0, 0, 0, 0],
              counts: { total: 1, today: 0, requests: 0, depositRequests: 0, pendingTemplates: 0 },
              facets: { directors: [], packages: [], addons: [] },
              totalMatches: 1,
              page: 1,
              pageSize: 20,
            });
          if (path === '/api/staff')
            return respond([
              {
                id: 'fixture-staff',
                role: 'staff',
                name: '가상 CS',
                username: 'staff',
                active: true,
              },
            ]);
          blocked.push(path);
          return route.fulfill({ status: 403, json: { error: { message: '허용되지 않은 API' } } });
        });
        await page.goto(new URL('/shoots/private-id', appUrl).href);
        await page.getByText('가상 고객', { exact: true }).waitFor();
        assert.equal(await page.locator('a[href^="/shoots/"], a[href^="/user/"]').count(), 0);
        assert.equal(await page.locator('a[href="/metrics"]').count(), 0);
        assert.equal(await page.getByRole('button', { name: '수동 등록' }).count(), 0);
        const action = page.getByRole('group', { name: '가상 고객 디렉터 배정' });
        if (role === 'admin') {
          await action.getByRole('button', { name: '체험 디렉터 배정' }).click();
          await action.getByText('디렉터 확인 대기').waitFor();
        }
        if (role === 'staff') {
          await action.getByText('디렉터 확인 대기').waitFor();
          await action.getByRole('button', { name: '배정 해제' }).click();
          await action.getByRole('button', { name: '체험 디렉터 배정' }).click();
          await action.getByText('디렉터 확인 대기').waitFor();
        }
        if (role === 'director') {
          await action.getByRole('button', { name: '배정 해제' }).waitFor();
          await page.getByRole('link', { name: '내 스케줄 (개발중)', exact: true }).click();
          assert.equal(await action.getByRole('button', { name: '배정 해제' }).count(), 0);
          await action.getByRole('button', { name: '배정 확인' }).click();
          await action.getByText('디렉터 확인 완료').waitFor();
        }
        await page.getByRole('link', { name: '직원 목록' }).click();
        await page.getByText('가상 CS', { exact: true }).waitFor();
        assert.equal(
          await page.getByRole('button', { name: /편집|세션 종료|직원 추가/ }).count(),
          0,
        );
        await page.getByRole('link', { name: '내 정보' }).click();
        await page.getByRole('button', { name: '로그아웃', exact: true }).last().waitFor();
        assert.equal(await page.getByText('비밀번호 변경', { exact: true }).count(), 0);
        await page.goto(new URL('/metrics', appUrl).href);
        await page.waitForURL((url) => url.pathname === '/');
        await page.getByText('가상 고객', { exact: true }).waitFor();
        assert.deepEqual(blocked, []);
        if (role === 'admin') managerPage = page;
        else await page.close();
      }
      await managerPage.getByRole('button', { name: '새로고침' }).click();
      await managerPage.getByText('디렉터 확인 완료', { exact: true }).waitFor();
    } finally {
      await browser.close();
    }
  },
);

test('진행 보드는 새 단계와 고객별 제출 결과를 표시한다', { skip: !appUrl }, async () => {
  const browser = await launchBrowser();
  try {
    const page = await openStaffPage(browser);
    await page.clock.setFixedTime(new Date('2026-01-14T15:30:00Z'));
    const startTimes = [
      null,
      '2026-01-16T04:00:00Z',
      '2026-01-14T15:00:00Z',
      '2026-01-16T05:00:00Z',
      '2026-01-14T16:30:00Z',
      '2026-01-14T14:59:00Z',
    ];
    const shoots = labels.map((_, index) => ({
      id: `sample-${index}`,
      customerId: `customer-${index}`,
      customerName: index === 0 ? '긴이름테스트고객입니다' : `고객 ${index + 1}`,
      directorName: index < 2 ? null : '정디렉터',
      packageName: index % 2 === 0 ? '하이브리드' : '원',
      boardStage: index + 1,
      pendingRequests: index === 4 ? 1 : 0,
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
      return route.fulfill({
        json: {
          data: {
            shoots,
            matchesByStage: [2, 1, 1, 1, 1, 1],
            counts: {
              total: 7,
              today: 0,
              pendingTemplates: 0,
              pendingTemplateShoots: 0,
              depositRequests: 0,
              requests: 1,
            },
            facets: { directors: [], packages: [], addons: [] },
            totalMatches: 7,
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
      if (width === 390) assert.ok(registerBox.height >= 40, '모바일 수동 등록 버튼 높이');
      else assert.equal(registerBox.height, 36);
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
        main.getByRole('button', { name: '고객 안내 발송 확인 필요' }),
        main.getByRole('button', { name: /요청 있음/ }),
      ];
      if (width === 390) {
        const menu = page.getByRole('navigation', { name: '운영 메뉴' });
        const navBox = await menu.boundingBox();
        const titleBox = await main.locator('header').first().boundingBox();
        const titleGap = titleBox.y - (navBox.y + navBox.height);
        assert.ok(titleGap >= 0 && titleGap <= 20, `메뉴와 보드 제목 사이 간격: ${titleGap}px`);
        const card = board.getByRole('article', { name: shoots[0].customerName, exact: true });
        const fontSize = (node) => parseFloat(getComputedStyle(node).fontSize);
        assert.ok((await menu.getByRole('link', { name: '진행 보드' }).evaluate(fontSize)) >= 15);
        assert.ok((await card.getByText(shoots[0].customerName).evaluate(fontSize)) >= 16);
        for (const label of ['일정 선택 전', '설문 완료']) {
          assert.ok((await card.getByText(label, { exact: true }).evaluate(fontSize)) >= 14, label);
        }
        const action = card.getByRole('button', { name: '일정 선택', exact: true });
        assert.ok((await action.evaluate(fontSize)) >= 14, '모바일 카드 버튼 글자 크기');
        assert.ok((await action.boundingBox()).height >= 44, '모바일 카드 버튼 높이');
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
      const heading = main.getByRole('heading', { level: 1, name: '진행 보드' });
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
        assert.equal(
          await card.getAttribute('href'),
          `/user/customer-${index}?shoot=sample-${index}`,
        );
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
            const { top, bottom } = row.getBoundingClientRect();
            return {
              name: icon.dataset.icon,
              text: row.textContent.trim(),
              top,
              bottom,
              layout: [style.fontSize, style.lineHeight, style.columnGap, style.alignItems],
              icon: [svg.width, svg.height, svg.color, icon.getAttribute('aria-hidden')],
            };
          }),
        );
        assert.deepEqual(
          rows.map((row) => row.name),
          shoots[index].startsAt
            ? ['calendar', 'people', 'solar/document-text-bold']
            : ['calendar', 'solar/document-text-bold'],
        );
        const survey = rows.at(-1);
        assert.equal(survey.text, surveyText);
        assert.notEqual(phraseColors[0], survey.icon[2]);
        for (const [rowIndex, other] of rows.slice(0, -1).entries()) {
          assert.ok(rows[rowIndex + 1].top >= other.bottom, '일정·디렉터·설문을 순서대로 줄바꿈');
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
      const confirmed = board.getByText('1/16 (금) 13:00', { exact: true });
      const [red, green, blue] = (await surfaceColors(confirmed)).text;
      assert.ok(red > green && green > blue && red - blue < 120, '확정 일정은 차분한 노란색');
      assert.equal(await textColor('1/15 (목) 00:00'), await textColor('1/16 (금) 13:00'));
      const neutral = await board
        .locator('svg[data-icon="calendar"]')
        .first()
        .evaluate((node) => getComputedStyle(node).color);
      for (const shoot of shoots) {
        const card = board.locator(`a[href="/user/${shoot.customerId}?shoot=${shoot.id}"]`);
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

    await page.setViewportSize({ width: 1440, height: 900 });
    const requestCard = board.getByRole('article', { name: '고객 5' });
    const requestFilter = page.getByRole('button', { name: /요청 있음 1/ });
    await assertSelection(requestFilter, false);
    const idleRequest = await surfaceColors(requestFilter);
    const idleCard = await surfaceColors(requestCard);
    await requestCard.hover();
    const hovering = await surfaceColors(requestCard);
    for (const [red, green, blue] of [idleCard.border, hovering.border]) {
      assert.ok(red > green + 25 && red > blue + 25, '요청 카드의 기본·호버 테두리는 빨간색');
    }
    await requestFilter.click();
    await board.waitFor();
    await page.mouse.move(0, 0);
    await assertSelection(requestFilter, true);
    const selectedRequest = await surfaceColors(requestFilter);
    const [red, green, blue] = selectedRequest.fill;
    assert.ok(red > green && red > blue, '요청 필터를 선택하면 빨간색 배경');
    assert.notDeepEqual(selectedRequest.fill, idleRequest.fill);
    await requestFilter.click();
    await assertSelection(requestFilter, false);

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
  } finally {
    await browser.close();
  }
});

test(
  '고객 안내 발송 확인 필터는 검색 조건을 유지하고 촬영별 대기 건수를 표시한다',
  { skip: !appUrl },
  async (t) => {
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const page = await openStaffPage(browser);
    const shoots = ['김test', '이test', '박test', '최test'].map((customerName, index) => ({
      id: `pending-sample-${index}`,
      customerId: `pending-customer-${index}`,
      customerName,
      packageName: '원',
      boardStage: index === 0 ? 1 : null,
      statusLabel: index === 0 ? '예약 및 결제 완료' : '결제 대기',
      pendingNotifications: [2, 1, 1, 0][index],
      startsAt: null,
    }));
    await page.route('**/api/shoots/board?*', (route) => {
      const query = new URL(route.request().url()).searchParams;
      const matches = shoots.filter(
        (shoot) =>
          (query.get('kanban') !== 'true' || shoot.boardStage !== null) &&
          (query.get('pending') !== 'true' || shoot.pendingNotifications > 0) &&
          shoot.customerName.includes(query.get('search') ?? ''),
      );
      return route.fulfill({
        json: {
          data: {
            shoots: matches,
            counts: {
              total: 4,
              today: 0,
              pendingTemplates: 4,
              pendingTemplateShoots: 3,
              depositRequests: 0,
              requests: 0,
            },
            matchesByStage: [1, 0, 0, 0, 0, 0],
            facets: { directors: [], packages: [], addons: [] },
            totalMatches: matches.length,
            page: Number(query.get('page')),
            pageSize: 20,
          },
        },
      });
    });

    await page.goto(new URL('/?view=board', appUrl).href);
    const board = page.getByRole('region', { name: '6단계 촬영 보드' });
    const search = page.getByRole('searchbox');
    const toggle = page.getByRole('button', { name: '고객 안내 발송 확인 필요', exact: true });
    await board.waitFor();
    assert.equal(await board.getByRole('link').count(), 1);

    await search.fill('김test');
    await toggle.click();
    await board
      .getByRole('link', { name: /김test/ })
      .getByText('고객 안내 발송 미확인 2건')
      .waitFor();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    assert.ok(await page.getByText(/예약 접수, 입금 확인 등 고객 안내/).isVisible());
    assert.equal(await search.inputValue(), '김test');
    assert.equal(await board.getByRole('link').count(), 1);
    await toggle.click();
    await board.getByText('고객 안내 발송 미확인 2건').waitFor({ state: 'detached' });
    assert.equal(await page.getByText(/예약 접수, 입금 확인 등 고객 안내/).count(), 0);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    await search.fill('');
    await toggle.click();
    await board
      .getByRole('link', { name: /이test/ })
      .getByText('고객 안내 발송 미확인 1건')
      .waitFor();
    await board
      .getByRole('link', { name: /박test/ })
      .getByText('고객 안내 발송 미확인 1건')
      .waitFor();
    assert.equal(await board.getByRole('link').count(), 3);
    assert.ok(await page.getByText('검색 결과 3건 · 페이지당 20건 · 1/1 페이지').isVisible());
  },
);
