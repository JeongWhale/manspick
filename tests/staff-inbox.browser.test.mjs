// 데스크톱·모바일의 알림종에서 내 알림을 읽고 해당 고객의 촬영 상세로 이동합니다.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const appUrl = process.env.ADMIN_APP_URL;

test('알림종에서 읽은 알림과 촬영 상세를 확인한다', { skip: !appUrl }, async (t) => {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
    new URL('../.local/playwright', import.meta.url),
  );
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  t.after(() => browser.close());

  for (const width of [320, 390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 840 } });
    const items = [
      {
        id: 'one',
        bookingId: 'shoot-one',
        kind: 'assignment',
        customerName: '문지훈과 함께하는 가족 프로필 촬영 고객',
        body: '새 촬영이 배정되었습니다.',
        status: 'failed',
        deliveryQueued: 0,
        startsAt: null,
        createdAt: '2026-12-05T01:00:00Z',
        readAt: null,
      },
      {
        id: 'two',
        bookingId: 'shoot-two',
        kind: 'schedule_confirmed',
        customerName: '백고객',
        body: '담당 촬영 일정이 확정되었습니다.',
        status: 'sent',
        deliveryQueued: 0,
        startsAt: '2026-12-07T06:00:00Z',
        createdAt: '2026-12-04T01:00:00Z',
        readAt: null,
      },
    ];
    const workflowAlerts = [
      [
        'staff_schedule_updated',
        '운영팀 일정 확정·변경',
        '변경 전 강남 스튜디오 → 변경 후 성수 스튜디오',
      ],
      ['survey_submitted', '설문 제출 완료', '제출된 설문과 희망 일정을 확인해주세요.'],
      [
        'time_options_resubmitted',
        '희망 일정 재제출',
        '고객이 다시 제출한 희망 일정을 확인해주세요.',
      ],
    ];
    for (const [kind, , body] of workflowAlerts) {
      items.push({
        ...items[0],
        id: kind,
        kind,
        body,
        customerName: '알림 확인 고객',
        status: 'pending',
        readAt: '2026-12-05T02:00:00Z',
      });
    }
    const unreadCount = () => items.filter((item) => !item.readAt).length;
    let extraUnread = 100;
    let failRead = true;
    await page.route('**/api/**', (route) => {
      const { pathname, searchParams } = new URL(route.request().url());
      const respond = (data) => route.fulfill({ json: { data } });
      if (pathname === '/api/session') {
        return respond({
          actor: { kind: 'staff', id: 'director', role: 'director', name: '직원' },
        });
      }
      if (pathname === '/api/staff/inbox/unread-count')
        return respond({ unreadCount: unreadCount() + extraUnread });
      if (pathname === '/api/staff/inbox') {
        const cursor = searchParams.get('cursor');
        const start = items.findIndex((item) => item.id === cursor) + 1;
        const matches = items
          .slice(start)
          .filter((item) => searchParams.get('unread') !== '1' || !item.readAt);
        return respond({
          items: matches.slice(0, 1),
          unreadCount: unreadCount(),
          externalMessages: false,
          ...(matches.length > 1 && { nextCursor: matches[0].id }),
        });
      }
      const read = pathname.match(/^\/api\/staff\/inbox\/(one|two)\/read$/);
      if (read && route.request().method() === 'POST') {
        if (failRead) {
          failRead = false;
          return route.fulfill({ status: 500, json: { error: { message: '읽음 저장 실패' } } });
        }
        const item = items.find((entry) => entry.id === read[1]);
        item.readAt ??= new Date().toISOString();
        return respond({ readAt: item.readAt, unreadCount: unreadCount() });
      }
      return route.fulfill({ status: 404 });
    });
    await page.route('**/shoots/shoot-two', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<main>shoot-two</main>' }),
    );
    const bell = (n) => page.getByRole('link', { name: `내 알림, 미확인 ${n}개`, exact: true });
    await page.goto(new URL('/?view=profile', appUrl).href);
    for (const [count, label] of [
      [102, '99+'],
      [2, '2'],
    ]) {
      const link = bell(count);
      const badge = link.getByText(label, { exact: true });
      await badge.waitFor();
      await page.evaluate(() => document.fonts.ready);
      const [target, icon, number] = await Promise.all([
        link.boundingBox(),
        link.locator('svg').boundingBox(),
        badge.boundingBox(),
      ]);
      assert.ok(target && icon && number);
      assert.ok(Math.abs(number.x + number.width / 2 - (icon.x + icon.width)) <= 1);
      assert.ok(Math.abs(number.y + number.height / 2 - icon.y) <= 1);
      assert.ok(number.x < icon.x + icon.width && number.x + number.width > icon.x + icon.width);
      assert.ok(number.y < icon.y && number.y + number.height > icon.y);
      assert.ok(target.width >= 44 && target.height >= 44);
      assert.ok(
        number.x >= target.x && number.x + number.width <= target.x + target.width,
        `${width}px: ${label} right ${number.x + number.width}, link right ${target.x + target.width}`,
      );
      assert.ok(number.y >= target.y && number.y + number.height <= target.y + target.height);
      if (extraUnread) {
        extraUnread = 0;
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      }
    }
    await bell(2).click();
    await page.getByRole('heading', { name: '내 알림' }).waitFor();
    const customer = page.getByRole('heading', { name: items[0].customerName, exact: true });
    const assigned = page.getByRole('listitem').filter({ has: customer });
    await assigned.getByText('촬영 배정', { exact: true }).waitFor();
    await assigned.getByText('촬영 일시 미정', { exact: true }).waitFor();
    await assigned.getByText('카카오 발송 확인 필요', { exact: true }).waitFor();
    await assigned.getByText('미확인', { exact: true }).waitFor();
    if (width < 400) {
      const nameFits = await customer.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      );
      assert.ok(nameFits, `${width}px에서 고객명이 제목 너비를 벗어남`);
      for (const name of ['촬영 상세 보기', '읽음으로 표시']) {
        const box = await assigned.getByRole('button', { name }).boundingBox();
        assert.ok(box && box.width >= 44 && box.height >= 44, `${width}px에서 ${name} 터치 영역`);
        assert.ok(box.x >= 0 && box.x + box.width <= width, `${width}px에서 ${name} 가로 배치`);
      }
    }
    await assigned.getByRole('button', { name: '읽음으로 표시' }).click();
    await assigned.getByRole('alert').filter({ hasText: '읽음 저장 실패' }).waitFor();
    await bell(2).waitFor();
    await assigned.getByRole('button', { name: '읽음으로 표시' }).click();
    await assigned.getByText('읽음', { exact: true }).waitFor();
    await bell(1).getByText('1', { exact: true }).waitFor();
    const schedule = page.getByRole('listitem').filter({
      has: page.getByRole('heading', { name: items[1].customerName, exact: true }),
    });
    const unreadOnly = page.getByRole('switch', { name: '미확인만 보기' });
    await Promise.all([
      page.waitForRequest((request) => {
        const url = new URL(request.url());
        return (
          request.method() === 'GET' &&
          url.pathname === '/api/staff/inbox' &&
          url.searchParams.get('unread') === '1'
        );
      }),
      unreadOnly.click(),
    ]);
    await schedule.waitFor();
    assert.equal(await assigned.count(), 0);
    await unreadOnly.click();
    await assigned.getByText('읽음', { exact: true }).waitFor();
    await page.getByRole('button', { name: '더 보기' }).click();
    await schedule.getByText('촬영 일정 확정', { exact: true }).waitFor();
    await schedule.locator(`time[datetime="${items[1].startsAt}"]`).waitFor();
    await schedule.getByText('카카오 발송 접수', { exact: true }).waitFor();
    for (const [, label, body] of workflowAlerts) {
      await page.getByRole('button', { name: '더 보기' }).click();
      const row = page
        .getByRole('listitem')
        .filter({ has: page.getByText(label, { exact: true }) });
      await row.getByText(body, { exact: true }).waitFor();
      assert.equal(await row.getByText(/카카오 발송/).count(), 0);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await schedule.getByRole('button', { name: '촬영 상세 보기' }).click();
    await page.waitForURL('**/shoots/shoot-two');
    assert.ok(items[1].readAt);
    await page.goto(new URL('/?view=my-schedule&section=inbox', appUrl).href);
    await bell(0).waitFor();
    assert.equal((await bell(0).innerText()).trim(), '');
    await assigned.getByText('읽음', { exact: true }).waitFor();
    assert.equal(await assigned.getByRole('button', { name: '읽음으로 표시' }).count(), 0);
    await page.close();
  }
});
