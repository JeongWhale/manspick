// 운영 보드의 카드별 버튼, 단계 이동과 서울 기준 날짜를 가상 API에서 검증합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const appUrl = process.env.ADMIN_APP_URL;
const schedule = '일정 선택';
const remind = '설문 요청 알림';
const deliver = '보정 전달 완료';
const review = '후기 및 설문 완료';

function makeShoot(id, boardStage, overrides = {}) {
  return {
    id,
    customerName: id,
    boardStage,
    status: [
      'booking_confirmed',
      'preparing',
      'shoot_day',
      'shoot_complete',
      'delivered',
      'review_confirmed',
    ][boardStage - 1],
    packageName: '원',
    profileSubmitted: true,
    startsAt: '2026-12-07T04:00:00Z',
    directorName: '정디렉터',
    pendingNotifications: 0,
    ...overrides,
  };
}

async function checkSurface(card) {
  const colors = await card.evaluate((node) => {
    const ctx = document.createElement('canvas').getContext('2d');
    const color = (element) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = getComputedStyle(element).backgroundColor;
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    };
    let cardFill = color(node);
    if (!cardFill[3]) cardFill = color(node.querySelector('a'));
    return {
      column: color(node.closest('[data-stage]')),
      card: cardFill,
      buttons: Array.from(node.querySelectorAll('button'))
        .filter((button) => button.checkVisibility())
        .map(color),
    };
  });
  const brightness = ([r, g, b]) => r * 0.2126 + g * 0.7152 + b * 0.0722;
  assert.ok(colors.card[3] > 0 && brightness(colors.card) > brightness(colors.column));
  for (const [r, g, b, alpha] of colors.buttons) {
    assert.ok(((Math.max(r, g, b) - Math.min(r, g, b)) * alpha) / 255 < 48, '버튼 배경 채도');
  }
}

async function checkConfirmationLayout(page, dialog, question) {
  const close = dialog.getByRole('button', { name: '닫기', exact: true });
  const yes = dialog.getByRole('button', { name: '예', exact: true });
  const no = dialog.getByRole('button', { name: '아니오', exact: true });
  const closeIcon = close.locator('svg[data-icon="close"] use');
  await closeIcon.waitFor({ state: 'visible' });
  assert.ok(await closeIcon.evaluate((icon) => icon.getBBox().width > 0));
  const [closeBox, yesBox, noBox] = await Promise.all([
    close.boundingBox(),
    yes.boundingBox(),
    no.boundingBox(),
  ]);
  assert.ok(closeBox.width >= 44 && closeBox.height >= 44, '닫기 터치 영역은 최소 44px');
  assert.ok(
    yesBox.x + yesBox.width <= noBox.x && Math.abs(yesBox.y - noBox.y) < 1,
    '왼쪽 예, 오른쪽 아니오',
  );
  assert.deepEqual(
    (await dialog.innerText())
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean),
    [question, '예', '아니오'],
  );
  assert.equal(await dialog.getAttribute('aria-describedby'), null);
  assert.equal(await dialog.getByRole('separator').count(), 0);
  assert.ok(
    await yes.evaluate((button) => {
      for (
        let parent = button.parentElement;
        parent && parent !== button.closest('dialog');
        parent = parent.parentElement
      ) {
        if (parseFloat(getComputedStyle(parent).borderTopWidth) > 0) return false;
      }
      return true;
    }),
    '하단 버튼 영역에 디바이더가 없음',
  );
  await close.focus();
  for (const next of [yes, no]) {
    await page.keyboard.press('Tab');
    assert.ok(await next.evaluate((button) => document.activeElement === button));
  }
}

test('보드의 조건별 CTA, 단계 저장과 서울 자정을 검증한다', { skip: !appUrl }, async (t) => {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
    new URL('../.local/playwright', import.meta.url),
  );
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  t.after(() => browser.close());

  for (const width of [1440, 390]) {
    await t.test(`${width}px 운영 보드`, async (t) => {
      const page = await browser.newPage({
        viewport: { width, height: 900 },
        timezoneId: 'UTC',
        serviceWorkers: 'block',
      });
      t.after(() => page.close());
      await page.clock.install({ time: new Date('2026-12-06T14:55:00Z') });
      const shots = [
        makeShoot('복수', 1, { startsAt: null, directorName: null, profileSubmitted: false }),
        makeShoot('일정미정', 1, { startsAt: null }),
        makeShoot('담당미정', 2, { directorName: null }),
        makeShoot('입력대기', 2, { profileSubmitted: false }),
        makeShoot('준비완료', 2),
        makeShoot('지난촬영', 4, {
          startsAt: '2026-11-28T04:00:00Z',
          status: 'shooting',
          directorName: null,
          profileSubmitted: false,
        }),
        makeShoot('촬영당일', 3, {
          startsAt: '2026-12-05T15:00:00Z',
          directorName: null,
          profileSubmitted: false,
        }),
        makeShoot('전달대상', 4),
        makeShoot('후기대기', 5),
        makeShoot('설문완료', 6),
      ];
      const moving = shots.find((shot) => shot.id === '지난촬영');
      const requests = [];
      const writes = [];
      const firstSave = Promise.withResolvers();
      t.after(() => firstSave.resolve());
      await page.route('**/api/**', async (route) => {
        const request = route.request();
        const path = decodeURIComponent(new URL(request.url()).pathname);
        requests.push(`${request.method()} ${path}`);
        const respond = (data) => route.fulfill({ json: { data } });
        if (path === '/api/session' && request.method() === 'GET')
          return respond({
            actor: { kind: 'staff', role: 'staff', id: 'operator', name: '운영자' },
          });
        if (path === '/api/shoots/board' && request.method() === 'GET')
          return respond({
            shoots: shots,
            matchesByStage: Array.from(
              { length: 6 },
              (_, i) => shots.filter((shot) => shot.boardStage === i + 1).length,
            ),
            counts: {
              total: shots.length,
              today: 1,
              pendingTemplates: 0,
              pendingTemplateShoots: 0,
            },
            facets: { directors: [], packages: [], addons: [] },
            totalMatches: shots.length,
            pageSize: 20,
            page: 1,
          });
        if (path === '/api/shoots/지난촬영/actions' && request.method() === 'POST') {
          const body = request.postDataJSON();
          writes.push(body);
          if (writes.length === 1) {
            await firstSave.promise;
            return route.fulfill({
              status: 503,
              json: { error: { code: 'UNAVAILABLE', message: '저장 실패, 다시 시도해주세요.' } },
            });
          }
          if (body.type !== 'advance_board_stage' || body.fromStage !== moving.boardStage)
            return route.fulfill({
              status: 409,
              json: { error: { code: 'CONFLICT', message: '단계 불일치' } },
            });
          moving.boardStage++;
          moving.status = moving.boardStage === 5 ? 'delivered' : 'review_confirmed';
          return respond(moving);
        }
        return route.fulfill({
          status: 404,
          json: { error: { code: 'NOT_FOUND', message: '가상 경로 없음' } },
        });
      });

      await page.goto(new URL('/?view=board', appUrl).href);
      const board = page.getByRole('region', { name: '6단계 촬영 보드' });
      const card = (name) => board.getByRole('article', { name, exact: true });
      await card('복수').waitFor();
      for (const [name, labels] of [
        ['복수', [schedule, remind]],
        ['일정미정', [schedule]],
        ['담당미정', [schedule]],
        ['입력대기', [remind]],
        ['준비완료', []],
        ['지난촬영', [deliver]],
        ['촬영당일', []],
        ['전달대상', [deliver]],
        ['후기대기', [review]],
        ['설문완료', []],
      ]) {
        assert.equal(await card(name).getByRole('button').count(), labels.length, name);
        for (const label of labels)
          assert.equal(
            await card(name).getByRole('button', { name: label, exact: true }).count(),
            1,
            name,
          );
        assert.equal(await card(name).locator('a button').count(), 0);
      }
      assert.equal(await board.getByText('촬영 완료 확인 필요', { exact: true }).count(), 0);
      assert.ok(
        await board.locator('[data-stage="4"]').getByText('지난촬영', { exact: true }).isVisible(),
      );
      assert.ok(await board.locator('[data-stage="3"]').getByText('촬영당일').isVisible());
      await checkSurface(card('복수'));
      await card('복수')
        .getByRole('button', { name: schedule, exact: true })
        .locator('svg use')
        .waitFor({ state: 'visible' });
      const expectedIcons = {
        [schedule]: 'calendar',
        [remind]: 'bell',
        [deliver]: 'solar/arrow-right-linear',
        [review]: 'solar/arrow-right-linear',
      };
      const appearances = await board.getByRole('button').evaluateAll((buttons) =>
        buttons.map((button) => {
          const style = getComputedStyle(button);
          const icon = button.querySelector(':scope > svg:last-child');
          return {
            label: button.textContent.trim(),
            colors: [style.backgroundColor, style.borderColor, style.color],
            name: icon?.dataset.icon,
            drawn: icon?.querySelector('use')?.getBBox().width > 0,
            inset:
              icon && button.getBoundingClientRect().right - icon.getBoundingClientRect().right,
          };
        }),
      );
      for (const { label, colors, name, drawn, inset } of appearances) {
        assert.equal(name, expectedIcons[label], label);
        assert.ok(drawn, label);
        assert.deepEqual(colors, appearances[0].colors);
        assert.ok(inset !== null && inset > 0 && inset < 16, label);
      }
      const headers = await board.locator('[data-stage] > header').evaluateAll((nodes) =>
        nodes.map((node) => {
          const style = getComputedStyle(node);
          return (
            style.borderTopStyle === 'solid' &&
            parseFloat(style.borderRadius) > 0 &&
            node.scrollWidth <= node.clientWidth
          );
        }),
      );
      assert.deepEqual(headers, Array(6).fill(true));
      const top = await card('복수').getByRole('button', { name: schedule }).boundingBox();
      const bottom = await card('복수').getByRole('button', { name: remind }).boundingBox();
      assert.ok(top.y + top.height <= bottom.y && Math.abs(top.x - bottom.x) < 2);

      const url = page.url();
      const beforeModal = [...requests];
      for (const label of [schedule, remind]) {
        const trigger = card('복수').getByRole('button', { name: label, exact: true });
        await trigger.click();
        const dialog = page.getByRole('dialog');
        await dialog.waitFor();
        const heading = dialog.getByRole('heading', { name: label, exact: true });
        assert.equal(await heading.count(), 1, '누른 동작을 모달 제목에 표시');
        const description = page.locator('id=' + (await dialog.getAttribute('aria-describedby')));
        assert.ok((await description.innerText()).trim(), '안내 문구');
        const confirm = dialog.getByRole('button', {
          name: label === schedule ? '개발중입니다.' : '확인',
          exact: true,
        });
        const frame = await dialog.boundingBox();
        const viewport = page.viewportSize();
        assert.ok(frame.x > 0 && frame.y > 0, '뷰포트 안쪽 여백');
        assert.ok(Math.abs(frame.x * 2 + frame.width - viewport.width) <= 2, '가로 중앙 정렬');
        assert.ok(Math.abs(frame.y * 2 + frame.height - viewport.height) <= 2, '세로 중앙 정렬');
        assert.ok(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth));
        const bodyBox = await description.boundingBox();
        const actionBox = await confirm.boundingBox();
        assert.ok(bodyBox.y + bodyBox.height <= actionBox.y, '안내 문구 아래 확인 버튼');
        assert.ok(actionBox.y + actionBox.height <= frame.y + frame.height, '확인 버튼 하단 잘림');
        if (label === schedule) await confirm.click();
        else await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        assert.ok(await trigger.evaluate((button) => button === document.activeElement));
      }
      assert.equal(page.url(), url);
      assert.deepEqual(requests, beforeModal, '안내 모달은 API를 호출하지 않음');
      const inside = (stage) =>
        board
          .locator(`[data-stage="${stage}"]`)
          .getByRole('article', { name: '지난촬영', exact: true });
      const dialog = page.getByRole('dialog');
      const yes = dialog.getByRole('button', { name: '예', exact: true });
      const no = dialog.getByRole('button', { name: '아니오', exact: true });
      for (const [stage, label, question] of [
        [4, deliver, '지난촬영님께 보정본을 전달하셨나요?'],
        [5, review, '지난촬영님의 후기 작성과 설문 제출을 모두 확인하셨나요?'],
      ]) {
        const trigger = inside(stage).getByRole('button', { name: label, exact: true });
        const beforeConfirm = [...requests];
        for (const dismiss of ['아니오', 'Escape', '닫기']) {
          await trigger.click();
          await dialog.getByText(question, { exact: true }).waitFor();
          assert.ok((await yes.isVisible()) && (await no.isVisible()));
          assert.ok(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth));
          if (dismiss === '아니오') await checkConfirmationLayout(page, dialog, question);
          if (dismiss === 'Escape') await page.keyboard.press('Escape');
          else await dialog.getByRole('button', { name: dismiss, exact: true }).click();
          await dialog.waitFor({ state: 'hidden' });
          assert.ok(await trigger.evaluate((button) => button === document.activeElement));
          assert.deepEqual(requests, beforeConfirm, '닫거나 취소하면 요청 없이 같은 카드로 복귀');
        }
        if (stage === 4) {
          await trigger.click();
          const sent = page.waitForRequest(
            (request) =>
              request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/actions'),
          );
          await yes.dblclick();
          await sent;
          assert.ok(await yes.isDisabled(), '처리 중 중복 제출 방지');
          assert.equal(await yes.getAttribute('aria-busy'), 'true');
          assert.ok(await no.isDisabled());
          assert.equal(page.url(), url, '두 번째 클릭이 모달 뒤 고객 링크에 전달되지 않음');
          firstSave.resolve();
          await dialog.waitFor({ state: 'hidden' });
          await inside(stage)
            .getByRole('alert')
            .filter({ hasText: '저장 실패, 다시 시도해주세요.' })
            .waitFor();
          assert.ok(await inside(stage).getByRole('button', { name: '보드 새로고침' }).isVisible());
        }
        await trigger.click();
        await dialog.getByText(question, { exact: true }).waitFor();
        if (width === 390 && stage === 5) await yes.dblclick();
        else await yes.click();
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(page.url(), url);
        await inside(stage + 1).waitFor();
      }
      await inside(6).waitFor();
      assert.equal(await inside(6).getByRole('button').count(), 0);
      assert.deepEqual(
        writes,
        [4, 4, 5].map((fromStage) => ({ type: 'advance_board_stage', fromStage })),
      );
      const operations = requests.filter(
        (entry) => entry.startsWith('POST') || entry === 'GET /api/shoots/board',
      );
      assert.deepEqual(operations.slice(-4), [
        'POST /api/shoots/지난촬영/actions',
        'GET /api/shoots/board',
        'POST /api/shoots/지난촬영/actions',
        'GET /api/shoots/board',
      ]);
      assert.equal(page.url(), url);

      const time = board.locator('[data-stage="3"] header time');
      assert.equal(await time.getAttribute('datetime'), '2026-12-06');
      assert.equal(await time.innerText(), '12월 6일');
      shots.find((shot) => shot.id === '촬영당일').boardStage = 4;
      await page.clock.fastForward(6 * 60 * 1000);
      await board.locator('[data-stage="3"] header time[datetime="2026-12-07"]').waitFor();
      assert.equal(await time.innerText(), '12월 7일');
      await board
        .locator('[data-stage="4"]')
        .getByRole('article', { name: '촬영당일', exact: true })
        .getByRole('button', { name: deliver, exact: true })
        .waitFor();
      assert.equal(await board.locator('[data-stage="3"] article').count(), 0);
    });
  }
});
