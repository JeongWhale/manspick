// 가입 회원과 임시 고객의 목록·검색·상세 이동, 가입일과 내부 ID 표시 여부를 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const appUrl = process.env.ADMIN_APP_URL;

async function checkStageProgress(region, activeStage) {
  assert.equal(await region.getByRole('listitem').count(), 6);
  const active = region.locator('li[aria-current="step"]');
  if (activeStage) {
    assert.match(await active.innerText(), activeStage);
  } else {
    assert.equal(await active.count(), 0);
    assert.ok(
      await region.getByText('1단계 예정 · 결제 완료 후 시작', { exact: true }).isVisible(),
    );
  }
}

test(
  '가입순으로 고객을 더 보고 이름·연락처·패키지·촬영 날짜로 찾아 예약 상세를 연다',
  { skip: !appUrl },
  async () => {
    process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
      new URL('../.local/playwright', import.meta.url),
    );
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const shootPreference =
        '안경에 조명이 반사되지 않으면 좋겠습니다. 오래 착용한 안경이라 촬영 중에도 그대로 쓰고 싶습니다.\n' +
        '사무실에서 사용할 프로필 사진이라 자연광이 드는 공간에서 차분한 표정으로 찍고 싶습니다.';
      const packages = [
        { id: 'profile', name: '프로필' },
        { id: 'hybrid', name: '하이브리드' },
      ];
      const booked = Array.from({ length: 22 }, (_, index) => ({
        id: `customer-${index}`,
        name: index >= 20 ? '김민준' : `예약 고객 ${index + 1}`,
        phoneMasked: `010-****-${1000 + index}`,
        phone: `010-1234-${1000 + index}`,
        joinedAt: index < 18 ? new Date(Date.UTC(2026, 10, 29 - index)).toISOString() : null,
        shoot: {
          id: `booking-${index}`,
          packageName: packages[index % 2].name,
          startsAt: index === 20 ? '2026-12-07T13:00:00+09:00' : '2026-12-06T13:00:00+09:00',
        },
      }));
      const newest = {
        id: 'customer-0c60488e-6eb9-45d4-b41c-f43c83d760dd',
        name: '신규 회원',
        phoneMasked: '010-****-9999',
        phone: '010-1234-9999',
        joinedAt: '2026-11-30T02:00:00.000Z',
        shoot: null,
      };
      const temporary = {
        id: 'customer-temp',
        name: '임시 고객',
        phoneMasked: '010-****-8888',
        phone: '010-1234-8888',
        joinedAt: null,
        shoot: null,
      };
      const customers = [
        newest,
        ...booked.filter((customer) => customer.joinedAt),
        temporary,
        ...booked.filter((customer) => !customer.joinedAt),
      ];
      const selected = booked.at(-1);
      const waitingOrder = {
        id: 'survey-pending-order',
        packageName: '원',
        startsAt: null,
        package: { duration: 90, outfits: 1 },
        totalAmount: 95000,
        boardStage: 1,
        status: 'survey_pending',
        statusLabel: '설문 작성 대기',
        createdAt: '2026-11-18T00:00:00Z',
        directorId: 'director-1',
        directorName: '디렉터1',
        survey: null,
        uploads: [],
        timeOptions: [{ id: 'first-choice', date: '2026-12-05', time: '13:00', available: false }],
        capabilities: ['assign_staff', 'note'],
      };
      let detailRequests = 0;
      await page.route('**/api/session', (route) =>
        route.fulfill({
          json: { data: { actor: { kind: 'staff', role: 'staff', id: 'staff', name: '운영자' } } },
        }),
      );
      await page.route('**/api/customers?*', (route) => {
        const params = new URL(route.request().url()).searchParams;
        const query = params.get('q') ?? '';
        const filterPackage = packages.find((item) => item.id === params.get('packageId'));
        const matches = customers.filter(
          (customer) =>
            (!filterPackage || customer.shoot?.packageName === filterPackage.name) &&
            (!params.has('shootDate') ||
              customer.shoot?.startsAt.slice(0, 10) === params.get('shootDate')) &&
            (customer.name.includes(query) || customer.phone.endsWith(query)),
        );
        const start = Number(params.get('cursor'));
        const limit = Number(params.get('limit'));
        assert.equal(limit, 20);
        return route.fulfill({
          json: {
            data: {
              customers: matches.slice(start, start + limit),
              nextCursor: matches.length > start + limit ? String(start + limit) : undefined,
              packages: params.has('includePackages') ? packages : undefined,
            },
          },
        });
      });
      const timelineEntry = (n) => ({
        id: String(n),
        reason: '촬영 변경 ' + n,
        actorName: '운영자',
        createdAt: '2026-12-01T03:00:00Z',
      });
      let bookingDetail;
      await page.route(/\/api\/customers\/[^/?]+(?:\?.*)?$/, (route) => {
        const url = new URL(route.request().url());
        const id = decodeURIComponent(url.pathname.split('/').at(-1));
        const customer = customers.find((row) => row.id === id);
        const shootId = url.searchParams.get('shoot');
        const isPast = id === selected.id && shootId === 'past-shoot';
        const isWaiting = id === selected.id && shootId === waitingOrder.id;
        if (!customer || (shootId && shootId !== customer.shoot?.id && !isPast && !isWaiting)) {
          return route.fulfill({
            status: 404,
            json: { error: { message: '고객을 찾을 수 없습니다.' } },
          });
        }
        return route.fulfill({
          json: {
            data: {
              ...customer,
              shoot: isPast
                ? { id: 'past-shoot', packageName: '이전 프로필', startsAt: null }
                : isWaiting
                  ? waitingOrder
                  : customer.shoot,
            },
          },
        });
      });
      await page.route('**/api/files/outfit-photo', (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
        }),
      );
      await page.route(
        /\/api\/shoots\/(?:booking-\d+|past-shoot|survey-pending-order)(?:\?.*)?$/,
        (route) => {
          detailRequests++;
          const path = new URL(route.request().url()).pathname;
          const past = path === '/api/shoots/past-shoot';
          const waiting = path === `/api/shoots/${waitingOrder.id}`;
          if (!past && !waiting) assert.equal(path, `/api/shoots/${selected.shoot.id}`);
          bookingDetail = {
            ...selected.shoot,
            customerId: selected.id,
            ...(past && { id: 'past-shoot', packageName: '이전 프로필', startsAt: null }),
            customerName: selected.name,
            phoneMasked: selected.phoneMasked,
            phone: '010-1234-1021',
            package: { outfits: 1 },
            addons: [],
            payments: past ? [] : [{ kind: 'base', channel: 'bank' }],
            paymentState: past ? 'pending' : 'confirmed',
            uploads: past
              ? []
              : [{ id: 'outfit-photo', kind: 'outfit', url: '/api/files/outfit-photo' }],
            survey: past
              ? { submittedAt: null, answers: { occupation: '초안 직업', motivation: '임시 답변' } }
              : {
                  submittedAt: '2026-12-01T03:00:00Z',
                  answers: {
                    occupation: '산업 디자이너',
                    style: '캐주얼',
                    budget: 500000,
                    additionalAddonInterest: [],
                    firstImpression: '삭제한 응답',
                    motivation: '이직용 프로필 사진이 필요합니다.',
                    concerns: shootPreference,
                    marketingConsent: false,
                    legacyNote: '이전 설문에 남긴 답변',
                  },
                },
            timeline: past ? [] : [6, 5, 4, 3, 2].map(timelineEntry),
            timelineNextCursor: past ? undefined : 'previous-event',
            notes: past
              ? []
              : [
                  {
                    id: 'note-1',
                    text: '예약 전용 메모',
                    authorName: '운영자',
                    createdAt: '2026-12-01T03:00:00Z',
                  },
                  {
                    id: 'previous-task',
                    text: '의상 최종 확인',
                    authorName: '운영자',
                    createdAt: '2026-11-30T02:00:00Z',
                    taskCompletedAt: '2026-11-30T05:00:00Z',
                  },
                ],
            capabilities: past
              ? ['note', 'add_task', 'enter_campaign']
              : ['assign_staff', 'note', 'set_staff_schedule', 'add_task', 'enter_campaign'],
            campaigns: [{ id: 'winter', name: '겨울 촬영 캠페인', entered: false }],
            stage: 1,
            boardStage: past ? null : 2,
            statusLabel: past ? '결제 확인 대기' : '설문 제출 완료',
            createdAt: '2026-11-30T02:00:00.000Z',
            totalAmount: 100000,
            ...(waiting && waitingOrder),
          };
          return route.fulfill({ json: { data: bookingDetail } });
        },
      );
      await page.route('**/api/shoots/*/actions?*', (route) => {
        assert.equal(
          new URL(route.request().url()).pathname,
          `/api/shoots/${selected.shoot.id}/actions`,
        );
        assert.deepEqual(route.request().postDataJSON(), {
          type: 'set_staff_schedule',
          date: '2099-11-03',
          time: '15:00',
          location: '스튜디오',
          revision: 5,
        });
        return route.fulfill({
          json: {
            data: {
              ...bookingDetail,
              startsAt: '2099-11-03T06:00:00Z',
              confirmedSchedule: {
                optionId: 'staff-chosen',
                location: '스튜디오',
                confirmedAt: '2026-12-01T04:00:00Z',
              },
            },
          },
        });
      });
      await page.route('**/api/shoots/*/timeline?*', (route) =>
        route.fulfill({ json: { data: { items: [timelineEntry(1)] } } }),
      );
      await page.route('**/api/shoots/*/messages', (route) =>
        route.fulfill({ json: { data: { items: [], templates: [] } } }),
      );
      await page.route('**/api/bookings/*/notes', (route) => {
        assert.equal(route.request().postDataJSON().text, '추가한 예약 메모');
        return route.fulfill({
          json: {
            data: {
              note: {
                id: 'note-2',
                text: '추가한 예약 메모',
                authorName: '운영자',
                createdAt: '2026-12-01T04:00:00Z',
              },
              event: timelineEntry(7),
            },
          },
        });
      });
      await page.route('**/api/shoots/*/schedule-calendar', (route) =>
        route.fulfill({
          json: {
            data: {
              revision: 5,
              horizonWeeks: 2,
              days: [
                { date: '2099-11-01', slots: [{ time: '11:00', available: false }] },
                {
                  date: '2099-11-02',
                  slots: [
                    { time: '11:00', available: true },
                    { time: '13:00', available: false },
                  ],
                },
                { date: '2099-11-03', slots: [{ time: '15:00', available: true }] },
              ],
            },
          },
        }),
      );
      await page.route('**/api/shoots/*/customer-bookings?*', (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === `/api/shoots/${waitingOrder.id}/customer-bookings`)
          return route.fulfill({ json: { data: { bookings: [waitingOrder], total: 1 } } });
        const past = url.searchParams.has('cursor');
        return route.fulfill({
          json: {
            data: {
              bookings: past
                ? [
                    {
                      id: 'past-shoot',
                      packageName: '이전 프로필',
                      startsAt: null,
                      createdAt: '2025-11-01T01:00:00Z',
                      status: 'payment_pending',
                      boardStage: null,
                    },
                  ]
                : [
                    {
                      ...selected.shoot,
                      createdAt: '2026-11-30T02:00:00Z',
                      status: 'survey_submitted',
                      boardStage: 2,
                    },
                  ],
              nextCursor: past ? undefined : 'older',
              total: 2,
            },
          },
        });
      });
      await page.goto(new URL('/?view=profile', appUrl).href, {
        waitUntil: 'domcontentloaded',
        timeout: 120000,
      });
      await page.getByRole('link', { name: '고객 검색' }).click();
      await page.getByRole('heading', { name: '최근 가입순' }).waitFor();
      const rows = page
        .getByRole('region', { name: /최근 가입순|검색 결과/ })
        .getByRole('listitem');
      const shootLinks = rows.getByRole('link');
      const more = page.getByRole('button', { name: '더 보기' });
      const search = page.getByRole('searchbox');
      const pack = page.getByRole('combobox', { name: '패키지' });
      const date = page.getByLabel('촬영 날짜', { exact: true });
      const reset = page.getByRole('button', { name: /초기화/ });
      await more.waitFor();
      assert.equal(await rows.count(), 20);
      assert.ok(await rows.first().getByText(newest.name, { exact: true }).isVisible());
      assert.ok(await rows.first().getByText('예약 내역 없음', { exact: true }).isVisible());
      assert.ok(await rows.first().locator(`time[datetime="${newest.joinedAt}"]`).isVisible());
      assert.equal(await rows.first().getByRole('link').getAttribute('href'), `/user/${newest.id}`);
      assert.ok(await rows.last().getByText(temporary.name, { exact: true }).isVisible());
      assert.equal(await reset.isVisible(), false);
      const backgrounds = await Promise.all(
        [search, pack, date].map((field) =>
          field.evaluate((el) => getComputedStyle(el).backgroundColor),
        ),
      );
      assert.equal(new Set(backgrounds).size, 1);
      await more.click();
      await rows.nth(customers.length - 1).waitFor();
      const displayed = await rows.allInnerTexts();
      for (const [index, customer] of customers.entries()) {
        assert.ok(displayed[index].includes(customer.phone));
        assert.ok(!displayed[index].includes(customer.phoneMasked));
        assert.ok(!displayed[index].includes(customer.id));
        assert.doesNotMatch(displayed[index], /회원\s*ID|고객\s*ID|미가입/);
        if (customer.joinedAt) {
          assert.match(displayed[index], /가입일/);
          assert.ok(
            await rows.nth(index).locator(`time[datetime="${customer.joinedAt}"]`).isVisible(),
          );
        } else {
          assert.doesNotMatch(displayed[index], /가입일/);
        }
      }
      assert.equal(await rows.last().getByRole('link').getAttribute('href'), '/user/customer-21');
      assert.equal(await shootLinks.nth(1).getAttribute('href'), '/user/customer-0');
      assert.equal(await more.count(), 0);
      for (const width of [1440, 320, 390]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const [customer, pack, date, detail] = await shootLinks.nth(1).evaluate((row) => {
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
          assert.ok(await shootLinks.nth(1).getByText('상세', { exact: true }).isVisible());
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
      assert.equal(
        await shootLinks.first().getAttribute('href'),
        `/user/${selected.id}?shoot=${selected.shoot.id}`,
      );
      await date.fill('');
      await page.getByText('2명 표시').waitFor();
      assert.equal(await rows.count(), 2);
      assert.ok(await reset.isVisible());
      await pack.selectOption('hybrid');
      await page.getByText('1명 표시').waitFor();
      assert.equal(
        await shootLinks.first().getAttribute('href'),
        `/user/${selected.id}?shoot=${selected.shoot.id}`,
      );
      await date.fill('2026-12-07');
      await page.getByText('검색 결과가 없습니다').waitFor();
      await reset.click();
      await page.getByRole('heading', { name: '최근 가입순' }).waitFor();
      await more.waitFor();
      assert.deepEqual(await Promise.all([search, pack, date].map((field) => field.inputValue())), [
        '',
        '',
        '',
      ]);
      assert.equal(await reset.isVisible(), false);
      assert.equal(await rows.count(), 20);
      assert.ok(await rows.first().getByText(newest.name, { exact: true }).isVisible());
      await search.fill('9999');
      await page.getByText('1명 표시', { exact: true }).waitFor();
      assert.ok(await rows.first().getByText(newest.name, { exact: true }).isVisible());
      assert.equal(await shootLinks.first().getAttribute('href'), `/user/${newest.id}`);
      await search.fill('8888');
      await rows.first().getByText(temporary.name, { exact: true }).waitFor();
      assert.equal(await shootLinks.first().getAttribute('href'), `/user/${temporary.id}`);
      assert.doesNotMatch(await rows.first().innerText(), /가입일|미가입|customer-temp/);
      await shootLinks.first().click();
      await page.getByRole('heading', { name: temporary.name, exact: true }).waitFor();
      assert.equal(new URL(page.url()).pathname, `/user/${temporary.id}`);
      await page.reload();
      await page.getByRole('heading', { name: temporary.name, exact: true }).waitFor();
      await page.getByRole('link', { name: '고객 검색', exact: true }).click();
      await date.fill('2026-12-06');
      await rows.first().waitFor();
      await search.fill('1020');
      await page.getByText('검색 결과가 없습니다').waitFor();
      await search.fill('1021');
      await rows.first().waitFor();
      assert.equal(detailRequests, 0);
      await shootLinks.first().focus();
      await page.keyboard.press('Enter');
      await page.getByRole('heading', { name: selected.name, exact: true }).waitFor();
      const detailNotice = page
        .getByRole('main')
        .getByText('개발도중 임시 화면입니다.', { exact: true });
      const info = page.getByRole('region', { name: '고객 정보', exact: true });
      const order = page.getByRole('region', { name: '주문 · 촬영', exact: true });
      await order.getByRole('heading', { name: '최근 주문 · 촬영' }).waitFor();
      assert.ok(await order.getByText('결제 완료', { exact: true }).isVisible());
      assert.equal(await page.getByRole('heading', { name: '고객 요청', exact: true }).count(), 0);
      assert.equal(await order.getByText('100,000원', { exact: true }).count(), 1);
      assert.ok(await info.getByRole('heading', { name: '고객 설문' }).isVisible());
      assert.equal(await info.getByRole('button', { name: '전체 보기' }).count(), 0);
      const survey = info.getByRole('region', { name: '고객 설문', exact: true });
      const preference = survey.getByText(shootPreference, { exact: true });
      assert.equal(await preference.textContent(), shootPreference);
      assert.equal(await survey.locator('time').getAttribute('datetime'), '2026-12-01T03:00:00Z');
      const notes = page.getByRole('region', { name: '촬영 메모', exact: true });
      assert.equal(await info.getByText('산업 디자이너', { exact: true }).count(), 1);
      assert.ok(await info.getByText('010-1234-1021', { exact: true }).isVisible());
      assert.ok(await info.getByText('이전 설문에 남긴 답변', { exact: true }).isVisible());
      assert.equal(await info.getByText(/첫인사 평가|firstImpression|삭제한 응답/).count(), 0);
      const group = (name) => info.getByRole('heading', { name, exact: true }).locator('..');
      const direction = group('촬영 방향');
      assert.deepEqual(await direction.locator('dt').allTextContents(), [
        '촬영 목적',
        '신청 계기',
        '촬영 고민',
        '원하는 스타일',
      ]);
      assert.deepEqual(await direction.locator('dd').allTextContents(), [
        '미입력',
        '이직용 프로필 사진이 필요합니다.',
        shootPreference,
        '캐주얼',
      ]);
      assert.ok(await group('옵션').getByText('10만~50만 원').isVisible());
      assert.ok(await group('옵션').getByText('없음', { exact: true }).isVisible());
      assert.ok(await group('동의').getByText('아니요').isVisible());
      const sizes = group('신체 및 사이즈');
      const sizeLabels = [
        '키 (cm)',
        '몸무게 (kg)',
        '상의 사이즈',
        '하의 사이즈',
        '신발 사이즈',
        '신체 특징',
      ];
      assert.deepEqual(await sizes.locator('dt').allTextContents(), sizeLabels);
      assert.deepEqual(
        await sizes.locator('dd').allTextContents(),
        sizeLabels.map(() => '미입력'),
      );
      assert.ok(!(await survey.locator('dt').allTextContents()).includes('미입력'));
      assert.equal(
        await info.getByRole('link', { name: /의상 사진/ }).getAttribute('href'),
        '/api/files/outfit-photo',
      );
      assert.ok(await order.getByRole('button', { name: '담당자 변경' }).isVisible());
      assert.ok(await order.getByRole('button', { name: '예약 내부 사진' }).isVisible());
      assert.ok(await order.getByText('예약일', { exact: true }).isVisible());
      assert.ok(await order.getByText('부가서비스', { exact: true }).isVisible());
      assert.ok(await order.getByText('안내 확인', { exact: true }).isVisible());
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.equal(await detailNotice.count(), 0);
        assert.ok(
          await survey.locator('dl').evaluateAll((rows) =>
            rows.every((row) => {
              const question = row.querySelector('dt').getBoundingClientRect();
              const response = row.querySelector('dd').getBoundingClientRect();
              return question.right <= response.left && response.top < question.bottom;
            }),
          ),
          `survey questions and answers share a row at ${width}px`,
        );
        const progress = order.getByRole('region', { name: '촬영 진행 단계' });
        assert.equal(await page.getByText(/6단계 중 \d단계/).count(), 0);
        await checkStageProgress(progress, /촬영 준비중/);
        assert.equal(await page.getByText('설문 제출 완료', { exact: true }).count(), 0);
        const profileBox = await info.boundingBox();
        const orderBox = await order.boundingBox();
        const memoBox = await notes.boundingBox();
        const surveyBox = await survey.boundingBox();
        const preferenceBox = await preference.boundingBox();
        assert.ok(preferenceBox.x >= surveyBox.x);
        assert.ok(preferenceBox.x + preferenceBox.width <= surveyBox.x + surveyBox.width + 1);
        assert.ok(
          await preference.evaluate((element) => element.scrollWidth <= element.clientWidth),
        );
        assert.ok(
          width <= 980
            ? orderBox.y + orderBox.height <= memoBox.y &&
                memoBox.y + memoBox.height <= profileBox.y
            : orderBox.y + orderBox.height <= memoBox.y && Math.abs(orderBox.x - memoBox.x) < 1,
        );
        assert.ok(
          width <= 980
            ? orderBox.y + orderBox.height <= profileBox.y
            : profileBox.x + profileBox.width <= orderBox.x,
        );
        assert.equal(
          await page
            .getByRole('button', { name: /상태 변경|카카오채널 열기|고객 접속 링크/ })
            .count(),
          0,
        );
      }
      assert.equal(await page.getByRole('heading', { name: '촬영 메모', exact: true }).count(), 1);
      assert.deepEqual(await info.getByRole('heading', { level: 2 }).allTextContents(), [
        '기본 정보',
        '고객 설문',
      ]);
      assert.equal(await notes.getByRole('heading').locator('svg[data-icon="list"]').count(), 1);
      assert.equal(
        await page.getByRole('heading', { name: /^(촬영 할 일|내부 메모)$/ }).count(),
        0,
      );
      assert.ok(await page.getByRole('heading', { name: '캠페인 참여' }).isVisible());
      await notes.getByText('예약 전용 메모', { exact: true }).waitFor();
      const previousTask = notes.getByRole('listitem').filter({ hasText: '의상 최종 확인' });
      assert.equal(await previousTask.count(), 0);
      await notes.getByRole('button', { name: '메모 작성' }).click();
      const memo = page.getByRole('dialog', { name: '메모 작성' });
      await memo.getByLabel('촬영 메모 내용').fill('추가한 예약 메모');
      await memo.getByRole('button', { name: '메모 남기기' }).click();
      await memo.waitFor({ state: 'hidden' });
      await notes.getByText('추가한 예약 메모', { exact: true }).waitFor();
      assert.equal(await notes.getByText('예약 전용 메모', { exact: true }).count(), 0);
      await notes.getByRole('button', { name: '촬영 메모 더보기' }).click();
      await notes.getByText('예약 전용 메모', { exact: true }).waitFor();
      assert.match(await previousTask.innerText(), /완료/);
      await order.getByRole('button', { name: '일정 변경' }).click();
      const dates = order.getByRole('combobox', { name: '촬영 가능 날짜' });
      await dates.waitFor();
      assert.deepEqual(await dates.locator('option').allTextContents(), [
        '2099-11-02',
        '2099-11-03',
      ]);
      assert.ok(await order.getByRole('button', { name: '11:00' }).isVisible());
      assert.equal(await order.getByRole('button', { name: '13:00' }).count(), 0);
      await dates.selectOption('2099-11-03');
      await order.getByRole('button', { name: '15:00' }).click();
      await order.getByLabel('확정 촬영 장소').fill('스튜디오');
      assert.ok(await order.getByRole('button', { name: '일정 저장' }).isEnabled());
      await order.getByRole('button', { name: '일정 저장' }).click();
      await order.getByText('스튜디오', { exact: true }).waitFor();
      assert.equal(await page.getByText('이전 프로필', { exact: true }).count(), 0);
      assert.equal(await page.getByText('촬영 변경 1', { exact: true }).count(), 0);
      const history = page
        .locator('header')
        .getByRole('button', { name: '변경 기록', exact: true });
      const preview = page.getByRole('link', { name: /고객 화면 미리보기/ });
      const buttonStyle = (el) => {
        const style = getComputedStyle(el);
        return [
          style.backgroundColor,
          style.border,
          style.borderRadius,
          style.height,
          style.font,
          style.padding,
        ];
      };
      assert.deepEqual(await preview.evaluate(buttonStyle), await history.evaluate(buttonStyle));
      assert.equal(await preview.getAttribute('target'), '_blank');
      assert.equal(await page.getByText('촬영 변경 6', { exact: true }).count(), 0);
      await history.click();
      const archive = page.getByRole('dialog', { name: '전체 변경 기록' });
      await archive.getByText('촬영 변경 1', { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await archive.waitFor({ state: 'hidden' });
      assert.equal(await history.evaluate((button) => button === document.activeElement), true);
      await page.getByRole('button', { name: '과거 촬영 1건 더보기' }).click();
      const pastBooking = order.getByRole('button', { name: /이전 프로필/ });
      await pastBooking.waitFor();
      const archivedProgress = pastBooking
        .locator('..')
        .getByRole('region', { name: '촬영 진행 단계' });
      await checkStageProgress(archivedProgress);
      assert.equal(await order.getByRole('region', { name: '촬영 진행 단계' }).count(), 2);
      await order.getByRole('button', { name: '과거 촬영 1건 접기' }).click();
      assert.equal(await pastBooking.isVisible(), false);
      await order.getByRole('button', { name: '과거 촬영 1건 더보기' }).press('Enter');
      await pastBooking.waitFor();
      const originalUrl = page.url();
      assert.equal(new URL(page.url()).pathname, `/user/${selected.id}`);
      assert.equal(new URL(page.url()).searchParams.get('shoot'), selected.shoot.id);
      assert.ok(detailRequests > 0);
      assert.equal(await page.getByRole('searchbox').count(), 0);
      await pastBooking.press('Enter');
      const pastDialog = page.getByRole('dialog', { name: '촬영 상세' });
      await pastDialog.getByRole('heading', { name: '이전 프로필', exact: true }).waitFor();
      assert.equal(
        await pastDialog
          .getByRole('link', { name: /고객 화면 미리보기/, includeHidden: true })
          .count(),
        0,
      );
      assert.equal(page.url(), originalUrl);
      const pageOnlyHeadings = [
        '기본 정보',
        '고객 설문',
        '촬영 메모',
        '고객 안내 메시지',
        '캠페인 참여',
      ];
      for (const name of pageOnlyHeadings) {
        assert.equal(
          await pastDialog.getByRole('heading', { name, exact: true, includeHidden: true }).count(),
          0,
          name,
        );
      }
      assert.equal(
        await pastDialog
          .getByRole('heading', { name: /^(촬영 할 일|내부 메모)$/, includeHidden: true })
          .count(),
        0,
      );
      assert.equal(
        await pastDialog
          .getByRole('button', { name: '변경 기록', exact: true, includeHidden: true })
          .count(),
        0,
      );
      await page.keyboard.press('Escape');
      await pastDialog.waitFor({ state: 'hidden' });
      assert.equal(await pastBooking.evaluate((el) => el === document.activeElement), true);
      assert.equal(page.url(), originalUrl);
      assert.ok(await order.getByRole('button', { name: '과거 촬영 1건 접기' }).isVisible());
      await page.goto(new URL(`/user/${selected.id}?shoot=past-shoot`, appUrl).href);
      await page.getByRole('heading', { name: '이전 프로필', exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('shoot'), 'past-shoot');
      for (const name of pageOnlyHeadings) {
        assert.ok(await page.getByRole('heading', { name, exact: true }).isVisible(), name);
      }
      await info.getByText('아직 설문을 제출하지 않았습니다.').waitFor();
      assert.equal(await survey.locator('time').count(), 0);
      assert.equal(await info.getByRole('heading', { name: '촬영 방향' }).count(), 0);
      assert.equal(await info.getByText(/초안 직업|임시 답변/).count(), 0);
      assert.equal(await order.getByRole('button', { name: '담당자 변경' }).count(), 0);
      assert.equal(await page.getByText('촬영준비중', { exact: true }).count(), 0);
      const upcoming = order.getByRole('region', { name: '촬영 진행 단계' });
      await checkStageProgress(upcoming);
      assert.equal(await page.getByText('결제 확인 대기', { exact: true }).count(), 0);
      await history.click();
      await archive.getByText('아직 변경 기록이 없습니다.').waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await order.getByRole('button', { name: /최근 예약/ }).count(), 0);
      await order.getByRole('button', { name: '다른 촬영 1건 더보기' }).click();
      await order.getByRole('button', { name: /최근 예약/ }).waitFor();
      assert.equal(
        await page.getByRole('link', { name: /고객 화면 미리보기/ }).getAttribute('href'),
        '/shoots/past-shoot/preview',
      );
      assert.equal(await page.getByText('촬영 변경 1', { exact: true }).count(), 0);

      await page.goto(new URL(`/shoots/${selected.shoot.id}`, appUrl).href);
      await page.waitForURL(
        (url) =>
          url.pathname === `/user/${selected.id}` &&
          url.searchParams.get('shoot') === selected.shoot.id,
      );
      await page.getByRole('heading', { name: selected.name, exact: true }).waitFor();

      await page.goto(new URL(`/user/${selected.id}?shoot=${waitingOrder.id}`, appUrl).href);
      await order.getByRole('heading', { name: '원', exact: true }).waitFor();
      assert.match(await order.innerText(), /촬영 90분/);
      assert.match(await order.innerText(), /의상 1벌/);
      await order.getByText('95,000원', { exact: true }).waitFor();
      await order.getByText('결제 완료', { exact: true }).waitFor();
      await order.getByText('디렉터1', { exact: true }).waitFor();
      await order.getByRole('heading', { name: '예약 일정', exact: true }).waitFor();
      const pending = order.getByText('일정 확정 전', { exact: true });
      const proposal = order
        .getByRole('listitem')
        .filter({ hasText: '2026-12-05 13:00 · 현재 선택 불가' });
      const guidance = order.getByText(
        '고객이 설문을 제출하면 담당 디렉터가 일정을 확정할 수 있습니다.',
        { exact: true },
      );
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const [statusBox, proposalBox, guidanceBox] = await Promise.all(
          [pending, proposal, guidance].map((item) => item.boundingBox()),
        );
        assert.ok(statusBox && guidanceBox && proposalBox);
        assert.ok(statusBox.y < proposalBox.y && proposalBox.y < guidanceBox.y);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      await checkStageProgress(
        order.getByRole('region', { name: '촬영 진행 단계' }),
        /예약 및 결제 완료/,
      );

      await page.route('**/api/customers?*', (route) =>
        route.fulfill({ json: { data: { customers: [], packages: [] } } }),
      );
      await page.goto(new URL('/?view=search', appUrl).href);
      await page.getByText('등록된 고객이 없습니다', { exact: true }).waitFor();
      assert.equal(await rows.count(), 0);
      assert.doesNotMatch(await page.getByRole('main').innerText(), /회원\s*ID|고객\s*ID|미가입/);
    } finally {
      await browser.close();
    }
  },
);
