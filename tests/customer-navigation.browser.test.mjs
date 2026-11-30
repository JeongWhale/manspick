// 실제 고객 앱의 URL·뒤로가기·입력 유지·인증 경계를 API 응답만 대체해 확인합니다.
// 실행: CUSTOMER_APP_URL=http://127.0.0.1:3001 node --test tests/customer-navigation.browser.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const appUrl = process.env.CUSTOMER_APP_URL;
const packageFixture = {
  id: 'hybrid',
  name: '하이브리드',
  price: 190000,
  originalPrice: 220000,
  outfits: 2,
  duration: 120,
  description: '두 가지 스타일 촬영',
  active: true,
};

function shootFixture() {
  return {
    id: 'navigation-shoot',
    revision: 0,
    customerName: '테스트 고객',
    packageId: 'hybrid',
    package: packageFixture,
    status: 'preparing',
    stage: 4,
    paymentState: 'confirmed',
    totalAmount: 190000,
    startsAt: '2099-12-20T04:00:00Z',
    addons: [],
    survey: {
      revision: 0,
      answers: {
        firstImpression: 5,
        age: 30,
        occupation: '개발자',
        style: '캐주얼',
        motivation: '프로필 사진을 바꾸고 싶어요',
        purposes: ['비즈니스'],
        referral: '네이버 검색',
        reviewParticipation: false,
        safetyRead: true,
      },
      pageDone: [],
      submittedAt: null,
      dueAt: '2099-12-17T04:00:00Z',
    },
    plan: {
      concept: '편안한 캐주얼',
      outfits: '셔츠와 청바지',
      note: '촬영 설계 테스트',
      sharedAt: '2026-11-10T04:00:00Z',
      referenceImages: [],
    },
    preparation: {
      location: { area: '서울', meetingPlace: '카페 앞', mapUrl: null },
      guides: [
        { id: 'confirmation', title: '촬영일 확정 안내', summary: '', readAt: null },
        { id: 'plan', title: '촬영 설계', summary: '설계 확인', readAt: null },
      ],
      confirmedAt: null,
    },
    directorName: '테스트 디렉터',
    uploads: [
      {
        id: 'survey-photo',
        kind: 'survey',
        name: '기존 얼굴 사진',
        url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
      },
    ],
    requests: [],
    payments: [],
    outfitPhotosRequired: 2,
    outfitDueAt: null,
    holdExpiresAt: null,
    paymentInstructions: null,
  };
}

async function mockApi(page) {
  const shoot = shootFixture();
  const requests = {
    authentication: [],
    demoSession: null,
    demoLoginFails: false,
    socialProviders: [],
    bookings: [],
    events: [],
    bookingResult: { accepted: true, message: '예약 확인을 기다려주세요.' },
    testCheckoutEnabled: true,
    firstSlotAvailable: true,
    addons: [],
    packageItems: [],
    catalogPrice: packageFixture.price,
    checkoutError: null,
    actions: [],
    shootReads: 0,
    overviewReads: 0,
    shoot,
    pendingSave: null,
  };
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data;
    if (path === '/api/auth/customer/social')
      data = { providers: requests.socialProviders, verified: false };
    else if (path === '/api/analytics/events') {
      requests.events.push(route.request().postDataJSON());
      data = { accepted: true };
    } else if (path === '/api/catalog') {
      data = {
        packages: [{ ...packageFixture, price: requests.catalogPrice }],
        addons: requests.addons,
        packageItems: requests.packageItems,
        testCheckoutEnabled: requests.testCheckoutEnabled,
      };
    } else if (path === '/api/availability') {
      data = {
        days: [
          {
            date: '2099-12-20',
            slots: [
              { time: '13:00', available: requests.firstSlotAvailable },
              { time: '15:00', available: true },
            ],
          },
          { date: '2099-12-21', slots: [{ time: '11:00', available: true }] },
          { date: '2100-01-02', slots: [{ time: '17:00', available: true }] },
        ],
      };
    } else if (path === '/api/bookings') {
      requests.bookings.push(route.request().postDataJSON());
      if (requests.checkoutError) {
        return route.fulfill({ status: 409, json: { error: requests.checkoutError } });
      }
      data = requests.bookingResult;
    } else if (path === '/api/auth/customer/demo') {
      const { last4 } = route.request().postDataJSON();
      assert.ok(['1001', '1002'].includes(last4));
      if (requests.demoLoginFails) {
        return route.fulfill({ status: 503, json: { error: { message: '다시 시도해주세요.' } } });
      }
      shoot.id = last4 === '1001' ? 'demo-page-survey' : 'demo-page-prep';
      shoot.customerName = last4 === '1001' ? '정test' : '강test';
      shoot.survey.submittedAt = last4 === '1002' ? '2026-11-16T03:00:00Z' : null;
      requests.demoSession = { shootId: shoot.id, actor: { kind: 'customer', shootId: shoot.id } };
      data = requests.demoSession;
    } else if (path === '/api/session') {
      if (!requests.demoSession) {
        return route.fulfill({ status: 401, json: { error: { message: '로그인이 필요합니다.' } } });
      }
      data = requests.demoSession;
    } else if (path === '/api/auth/logout') {
      requests.demoSession = null;
      data = { ok: true };
    } else if (path === '/api/auth/customer') {
      requests.authentication.push(route.request().postDataJSON());
      data = { shootId: shoot.id, actor: { kind: 'customer', shootId: shoot.id } };
    } else if (path === `/api/shoots/${shoot.id}`) {
      requests.shootReads += 1;
      data = shoot;
    } else if (path === `/api/bookings/${shoot.id}/overview`) {
      requests.overviewReads += 1;
      const { survey } = shoot;
      data = {
        id: shoot.id,
        revision: shoot.revision,
        customerName: shoot.customerName,
        status: shoot.status,
        startsAt: shoot.startsAt,
        directorName: shoot.directorName,
        paymentState: shoot.paymentState,
        totalAmount: shoot.totalAmount,
        packageId: shoot.packageId,
        package: { name: shoot.package.name, duration: shoot.package.duration },
        timeOptions: shoot.timeOptions ?? [],
        confirmedSchedule: shoot.confirmedSchedule ?? null,
        paymentInstructions: shoot.paymentInstructions,
        notices: shoot.notices ?? [],
        addons: shoot.addons.map(({ id, name, quantity }) => ({ id, name, quantity })),
        payments: shoot.payments.map(({ kind, channel }) => ({ kind, channel })),
        preparation: shoot.preparation?.location?.meetingPlace
          ? { location: { meetingPlace: shoot.preparation.location.meetingPlace } }
          : null,
        plan: shoot.plan?.sharedAt ? { sharedAt: shoot.plan.sharedAt } : null,
        survey: survey && {
          pageDone: survey.pageDone,
          submittedAt: survey.submittedAt,
          dueAt: survey.dueAt,
        },
      };
    } else if (path === '/api/uploads' && route.request().method() === 'GET') {
      assert.equal(new URL(route.request().url()).searchParams.get('shootId'), shoot.id);
      data = { items: shoot.uploads };
    } else if (path === `/api/bookings/${shoot.id}/survey` && route.request().method() === 'GET') {
      data = {
        survey: shoot.survey ?? {
          answers: {},
          pageDone: [],
          submittedAt: null,
          dueAt: null,
          revision: 0,
        },
        status: shoot.status,
        bookingRevision: shoot.revision,
      };
    } else if (
      path === `/api/bookings/${shoot.id}/survey` ||
      path === `/api/bookings/${shoot.id}/survey/submit`
    ) {
      const body = route.request().postDataJSON();
      const submit = path.endsWith('/submit');
      requests.actions.push({ ...body, type: 'save_survey', submit });
      if (requests.pendingSave) await requests.pendingSave;
      shoot.survey ??= { answers: {}, pageDone: [], submittedAt: null, dueAt: null, revision: 0 };
      assert.equal(body.revision, shoot.survey.revision);
      Object.assign(shoot.survey, {
        answers: body.answers,
        pageDone: body.pageDone,
        revision: body.revision + 1,
      });
      if (submit) shoot.survey.submittedAt = new Date().toISOString();
      shoot.revision++;
      data = { survey: shoot.survey, status: shoot.status, bookingRevision: shoot.revision };
    } else if (path === `/api/shoots/${shoot.id}/actions`) {
      const body = route.request().postDataJSON();
      requests.actions.push(body);
      if (body.type === 'save_survey') {
        if (requests.pendingSave) await requests.pendingSave;
        shoot.survey.answers = body.answers;
        shoot.survey.pageDone = body.pageDone;
        if (body.submit) shoot.survey.submittedAt = new Date().toISOString();
      } else if (body.type === 'mark_preparation_read') {
        shoot.preparation.guides.find((guide) => guide.id === body.guideId).readAt =
          new Date().toISOString();
      } else if (body.type === 'request_deposit') {
        shoot.requests.push({ id: 'deposit-request', type: 'deposit', state: 'new' });
      }
      data = shoot;
    } else {
      return route.fulfill({
        status: 404,
        json: { error: { code: 'NOT_FOUND', message: `Unexpected mock API: ${path}` } },
      });
    }
    await route.fulfill({ json: { data } });
  });
  return requests;
}

async function expectPath(page, path) {
  await page.waitForURL((url) => url.pathname === path);
  assert.equal(new URL(page.url()).pathname, path);
}

async function expectAppBarLayout(page, { hasBack }) {
  const logo = page.getByRole('link', { name: 'MANSPICK', exact: true });
  const appBar = page.getByRole('banner').filter({ has: logo });
  const back = appBar.getByRole('button', { name: '뒤로가기', exact: true });
  const help = appBar.getByRole('link', { name: '문의하기', exact: true });
  await help.waitFor();
  assert.equal(await back.count(), hasBack ? 1 : 0);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const [headerBox, logoBox, helpBox, backBox] = await Promise.all([
      appBar.boundingBox(),
      logo.boundingBox(),
      help.boundingBox(),
      hasBack ? back.boundingBox() : null,
    ]);
    const gutter = width <= 360 ? 16 : 24;
    const shellWidth = Math.min(width, 480);
    const shellLeft = (width - shellWidth) / 2;
    assert.equal(headerBox.x, shellLeft);
    assert.equal(headerBox.width, shellWidth);
    assert.equal(helpBox.x + helpBox.width, shellLeft + shellWidth - gutter);
    if (hasBack) {
      const svg = await back.locator('svg[data-icon="solar/arrow-left-linear"]').boundingBox();
      // The 24-unit arrow reaches x=4, with a rounded 1.5-unit stroke.
      const inkLeft = svg.x + ((4 - 1.5 / 2) * svg.width) / 24;
      const contentLeft = await page
        .getByRole('main')
        .evaluate(
          (main) =>
            main.getBoundingClientRect().left +
            Number.parseFloat(getComputedStyle(main).paddingLeft),
        );
      assert.equal(contentLeft - headerBox.x, gutter);
      assert.equal(inkLeft, contentLeft);
      assert.ok(backBox.width >= 48 && backBox.height >= 48);
      assert.ok(backBox.x + backBox.width <= logoBox.x, 'Back must precede the logo');
    } else {
      assert.equal(logoBox.x, shellLeft + gutter);
    }
    assert.ok(logoBox.x + logoBox.width <= helpBox.x, 'Header controls must fit on one row');
    assert.ok(logoBox.y < helpBox.y + helpBox.height && helpBox.y < logoBox.y + logoBox.height);
  }
}

async function expectBottomFooter(page) {
  const footer = page.locator('footer:visible');
  await footer.waitFor();
  const box = await footer.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(box);
  assert.ok(Math.abs(box.y + box.height - viewport.height) <= 1, 'footer meets viewport bottom');
  assert.equal(box.width, Math.min(viewport.width, 480));
}

async function signIn(page) {
  const { expect } = await import('playwright/test');
  const digits = page.getByRole('textbox', { name: '휴대전화 뒤 4자리' });
  const submit = page.getByRole('button', { name: '나의 촬영 확인', exact: true });
  // SSR 입력란에 값을 채운 뒤 React가 본인 확인 버튼을 활성화한 시점에 제출합니다.
  await expect(async () => {
    await digits.fill('');
    await digits.fill('1234');
    assert.equal(await submit.isEnabled(), true);
  }).toPass({ timeout: 15000 });
  await submit.click();
}

async function fillBookingDetails(page) {
  await page.getByRole('textbox', { name: '이름', exact: true }).fill('예약 테스트');
  await page.getByRole('textbox', { name: '휴대폰 번호' }).fill('01012345678');
  await page.getByRole('checkbox', { name: /개인정보 수집·이용 동의/ }).check();
  await page.getByRole('checkbox', { name: /촬영 안내 알림 수신 동의/ }).check();
}

test(
  'customer app preserves route history, forms and authenticated deep links',
  { skip: !appUrl && 'Set CUSTOMER_APP_URL to a running customer app', timeout: 600000 },
  async (suite) => {
    process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
      new URL('../.local/playwright', import.meta.url),
    );
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ headless: true });
    const screenshots = fileURLToPath(new URL('../.local/customer-navigation/', import.meta.url));
    await mkdir(screenshots, { recursive: true });

    async function scenario(name, run, viewport = { width: 390, height: 844 }) {
      await suite.test(name, async () => {
        const context = await browser.newContext({ viewport });
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        page.setDefaultNavigationTimeout(30000);
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        const requests = await mockApi(page);
        try {
          await run(page, requests);
          assert.deepEqual(errors, [], 'Customer app must not throw browser errors');
        } catch (error) {
          console.error({
            scenario: name,
            url: page.url(),
            browserErrors: errors,
            message: error.message,
          });
          throw error;
        } finally {
          await context.close();
        }
      });
    }

    try {
      await scenario('customer app bar keeps back before the logo at every width', async (page) => {
        await page.goto(`${appUrl}/user/demo-token/payment`);
        await signIn(page);
        await page.getByRole('heading', { name: '결제가 확인됐어요' }).waitFor();
        const banner = page.getByRole('banner');
        const back = banner.getByRole('button', { name: '뒤로가기', exact: true });
        const logo = banner.getByRole('link', { name: 'MANSPICK', exact: true });
        const help = banner.getByRole('link', { name: '문의하기', exact: true });
        const logout = banner.getByRole('button', { name: '안전하게 로그아웃' });

        async function checkRow(controls) {
          for (const width of [320, 390, 1440]) {
            await page.setViewportSize({ width, height: 844 });
            const boxes = await Promise.all(controls.map((control) => control.boundingBox()));
            let left = 0;
            for (const box of boxes) {
              assert.ok(box && box.width > 0 && box.height > 0);
              assert.ok(box.x >= left && box.x + box.width <= width);
              assert.ok(box.y < boxes[0].y + boxes[0].height && boxes[0].y < box.y + box.height);
              left = box.x + box.width;
            }
          }
        }

        await checkRow([back, logo, help]);
        await back.focus();
        await page.keyboard.press('Tab');
        assert.ok(await logo.evaluate((link) => link === document.activeElement));
        await back.click();
        await expectPath(page, '/user/demo-token');
        await logout.waitFor();
        assert.equal(await back.count(), 0);
        await checkRow([logo, logout, help]);
      });

      await scenario('customer home opens orders and the shared login', async (page) => {
        await page.goto(appUrl);
        const links = page.getByRole('main').getByRole('link');
        assert.deepEqual(
          await links.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href'))),
          ['/order', '/user/login'],
        );
        await links.first().click();
        await expectPath(page, '/order');
        await page.getByRole('button', { name: '다음: 기본정보 입력' }).click();
        await expectPath(page, '/order/details');
        await page.getByRole('button', { name: '뒤로가기' }).click();
        await expectPath(page, '/order');
        await page.getByRole('button', { name: '뒤로가기' }).click();
        await expectPath(page, '/');
        await links.last().click();
        await expectPath(page, '/user/login');
        await page.getByRole('button', { name: '카카오톡 로그인' }).waitFor();
        await page.getByRole('button', { name: '구글 로그인' }).waitFor();
      });

      await scenario(
        'shared login restores the selected account and remembers only successful logins',
        async (page, requests) => {
          const { expect } = await import('playwright/test');
          await page.goto(appUrl + '/user/home');
          await expectPath(page, '/user/login');
          const recent = page.getByText('최근 로그인', { exact: true });
          await expect(recent).toHaveCount(0);
          const kakao = page.getByRole('button', { name: '카카오톡 로그인', exact: true });
          const google = page.getByRole('button', { name: '구글 로그인', exact: true });
          const googleLogo = google.locator('img');
          await expect(googleLogo).toBeVisible();
          await expect(googleLogo).toHaveAttribute(
            'src',
            /(?:\.svg(?:[?#]|$)|data:image\/svg\+xml)/,
          );
          await googleLogo.evaluate((image) => image.decode());
          const dialog = page.getByRole('dialog');
          await kakao.click();
          await expect(dialog).toContainText('테스트할 계정의 전화번호 뒤 4자리를 눌러주세요.');
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
          await expect(recent).toHaveCount(0);
          for (const [provider, digits, name, width] of [
            [kakao, '1001', '정test', 390],
            [google, '1002', '강test', 1440],
          ]) {
            await page.setViewportSize({ width, height: 844 });
            await provider.click();
            const account = dialog.getByRole('button', { name: new RegExp(digits) });
            await page.screenshot({ path: `${screenshots}/login-dialog-${width}.png` });
            if (digits === '1001') {
              requests.demoLoginFails = true;
              await account.click();
              await expect(dialog).toContainText('다시 시도해주세요.');
              await expect(recent).toHaveCount(0);
              requests.demoLoginFails = false;
            }
            await account.click();
            await expectPath(page, '/user/home');
            const heading = page.getByRole('heading', { name: name + '님의 촬영' });
            await expect(heading).toBeVisible();
            const activeStage = page
              .getByRole('list', { name: '진행 단계' })
              .locator('[aria-current="step"]');
            await expect(activeStage).toContainText(
              digits === '1001' ? '내 정보 입력' : '촬영 준비',
            );
            await page.reload();
            await expect(heading).toBeVisible();
            await page.getByRole('button', { name: '안전하게 로그아웃' }).click();
            await expectPath(page, '/user/login');
            await expect(provider).toHaveAccessibleDescription('최근 로그인');
            await expect(provider.getByText('최근 로그인', { exact: true })).toBeVisible();
            await expect(recent).toHaveCount(1);
            await page.screenshot({ path: `${screenshots}/login-recent-${width}.png` });
          }
          await page.goto(appUrl + '/user/home/survey/1');
          await expectPath(page, '/user/login');
        },
      );

      await scenario(
        'order recovers failed catalog and calendar reads without losing the form',
        async (page, requests) => {
          const { expect } = await import('playwright/test');
          const unavailable = new Set(['/api/catalog', '/api/availability']);
          await page.route(/\/api\/(catalog|availability)(\?|$)/, (route) =>
            unavailable.has(new URL(route.request().url()).pathname)
              ? route.fulfill({ status: 200, contentType: 'application/json', body: '' })
              : route.fallback(),
          );
          await page.goto(appUrl + '/order');
          const retryCatalog = page.getByRole('button', { name: '상품 다시 불러오기' });
          await expect(retryCatalog).toBeVisible();
          await expect(page.getByText('불러오는 중입니다')).toHaveCount(0);
          unavailable.delete('/api/catalog');
          await retryCatalog.click();
          await page.getByRole('button', { name: '다음: 기본정보 입력' }).click();
          await fillBookingDetails(page);
          await page.getByRole('button', { name: '다음: 촬영 날짜 고르기' }).click();
          const retryCalendar = page.getByRole('button', { name: '일정 다시 불러오기' });
          await expect(retryCalendar).toBeVisible();
          unavailable.delete('/api/availability');
          await retryCalendar.click();
          await expect(
            page.getByRole('button', { name: /2099년 12월 20일 예약 가능/ }),
          ).toBeEnabled();
          await expect(retryCalendar).toHaveCount(0);
          await page.getByRole('button', { name: '뒤로가기' }).click();
          await expect(page.getByRole('textbox', { name: '이름', exact: true })).toHaveValue(
            '예약 테스트',
          );
          assert.equal(requests.bookings.length, 0);
        },
      );

      await scenario(
        'package labels, BEST and selection controls have separate space',
        async (page) => {
          await page.goto(`${appUrl}/start`);
          const packages = page.getByRole('group', { name: '패키지', exact: true });
          const radio = packages.getByRole('radio', { checked: true });
          await radio.waitFor({ timeout: 60000 });
          await page.evaluate(() => document.fonts.ready);
          for (const width of [320, 390, 1440]) {
            await page.setViewportSize({ width, height: 844 });
            if (width === 390) {
              const track = await page
                .getByRole('progressbar', { name: '촬영 옵션 선택' })
                .boundingBox();
              assert.deepEqual(track, { x: 24, y: 96, width: 342, height: 4 });
              const helpRowHeight = await page
                .getByRole('link', { name: '뭘 골라야 할지 모르겠다면 카카오톡으로 물어보세요' })
                .evaluate((link) => link.parentElement.getBoundingClientRect().height);
              assert.equal(helpRowHeight, 17);
            }
            const box = await radio.boundingBox();
            assert.ok(
              box && box.width <= 22 && box.height <= 22 && box.width === box.height,
              `Expected a round selection control at ${width}px; got ${JSON.stringify(box)}`,
            );
            const [title, badge] = await packages.evaluate((group) => {
              const nodes = document.createTreeWalker(group, NodeFilter.SHOW_TEXT);
              const texts = new Map();
              while (nodes.nextNode()) {
                const range = document.createRange();
                range.selectNodeContents(nodes.currentNode);
                texts.set(
                  nodes.currentNode.textContent.trim(),
                  range.getBoundingClientRect().toJSON(),
                );
              }
              return [texts.get('하이브리드'), texts.get('BEST')];
            });
            assert.ok(
              title &&
                badge &&
                title.right < badge.left &&
                title.top < badge.bottom &&
                badge.top < title.bottom,
              `Expected BEST beside the package title at ${width}px`,
            );
            assert.ok(box.x + box.width < title.left, 'The radio must clear the package name');
          }
        },
      );

      await scenario(
        'booking, verification, personal home and survey share aligned customer app bars',
        async (page) => {
          await page.goto(`${appUrl}/start`);
          await page.getByRole('button', { name: '다음: 기본정보 입력' }).click();
          await expectPath(page, '/start/details');
          await expectAppBarLayout(page, { hasBack: true });

          await page.goto(`${appUrl}/user/demo-token`);
          await page.getByRole('textbox', { name: '휴대전화 뒤 4자리' }).waitFor();
          await expectAppBarLayout(page, { hasBack: true });
          await signIn(page);
          const resume = page.getByRole('button', { name: /내 정보 (이어서 )?작성하기/ });
          await resume.waitFor();
          await expectAppBarLayout(page, { hasBack: false });

          await resume.click();
          await expectPath(page, '/user/demo-token/survey/1');
          await expectAppBarLayout(page, { hasBack: true });
        },
      );

      await scenario(
        'booking progress follows previous/next routes and retains entered details',
        async (page) => {
          const { expect } = await import('playwright/test');
          async function expectProgress(title, current) {
            const progress = page.getByRole('progressbar', { name: title, exact: true });
            await expect(progress).toHaveAttribute('aria-valuenow', String(current));
            await expect(progress).toHaveAttribute('aria-valuemax', '3');
            await expect(page.getByText(`${current} / 3`, { exact: true })).toBeVisible();
          }
          await page.goto(`${appUrl}/start`);
          await expectProgress('촬영 옵션 선택', 1);
          await page.getByRole('button', { name: '다음: 기본정보 입력' }).click();
          await expectPath(page, '/start/details');
          await expectProgress('기본정보 입력', 2);
          const direct = page.getByRole('radio', { name: '맨즈픽 직접결제', exact: true });
          assert.equal(await direct.isChecked(), true);
          await page.getByText('숨고', { exact: true }).click();
          assert.equal(await page.getByRole('radio', { name: '숨고' }).isChecked(), true);
          const selectedTextColor = await page
            .getByText('숨고', { exact: true })
            .evaluate((text) => getComputedStyle(text).color);
          assert.equal(selectedTextColor, 'rgb(87, 195, 250)');
          await page.getByText('맨즈픽 직접결제', { exact: true }).click();
          for (const [label, required] of [
            [/개인정보 수집·이용 동의.*필수/, true],
            [/촬영 안내 알림 수신 동의 \(카카오톡\).*필수/, true],
            [/마케팅 정보 수신 동의.*선택/, false],
          ]) {
            const checkbox = page.getByRole('checkbox', { name: label });
            await checkbox.waitFor();
            assert.equal(await checkbox.evaluate((input) => input.required), required);
          }
          const privacy = page.getByRole('checkbox', { name: /개인정보 수집·이용 동의/ });
          const guide = page.getByRole('link', { name: /안내 보기/ });
          const policyUrl = 'https://www.manspick.co.kr/privacy.html';
          assert.equal(await guide.getAttribute('href'), policyUrl);
          await page
            .context()
            .route(policyUrl, (route) => route.fulfill({ body: '개인정보처리방침' }));
          const opened = page.waitForEvent('popup');
          await guide.click();
          const policy = await opened;
          await policy.waitForURL(policyUrl);
          await policy.close();
          assert.equal(await privacy.isChecked(), false);
          await privacy.focus();
          await page.keyboard.press('Space');
          assert.equal(await privacy.isChecked(), true);
          assert.equal(
            await privacy.evaluate((input) => getComputedStyle(input).backgroundImage),
            'none',
          );
          await page.keyboard.press('Tab');
          assert.equal(await guide.evaluate((link) => link === document.activeElement), true);
          const consents = page.locator('section').filter({ has: guide }).last();
          await page.getByRole('textbox', { name: '이름', exact: true }).focus();
          await page.mouse.move(0, 0);
          await page.evaluate(() => document.fonts.ready);
          for (const width of [320, 390, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            const centers = await consents.getByRole('checkbox').evaluateAll((inputs) =>
              inputs.map((input) => {
                const box = input.getBoundingClientRect();
                return box.top + box.height / 2;
              }),
            );
            assert.equal(centers.length, 3);
            const firstGap = centers[1] - centers[0];
            const secondGap = centers[2] - centers[1];
            assert.ok(
              Math.abs(firstGap - secondGap) <= 1,
              `Expected evenly spaced checkboxes at ${width}px; got ${firstGap}px and ${secondGap}px`,
            );
            const labelEnd = await privacy.evaluate((input) => {
              const range = document.createRange();
              range.selectNodeContents(input.labels[0].lastElementChild);
              return range.getBoundingClientRect().toJSON();
            });
            const linkBox = await guide.boundingBox();
            assert.ok(linkBox);
            const linkGap = linkBox.x - labelEnd.right;
            assert.ok(
              linkGap >= 4 &&
                linkGap <= 12 &&
                linkBox.y < labelEnd.bottom &&
                labelEnd.top < linkBox.y + linkBox.height,
              `Expected the guide next to the privacy label at ${width}px; gap was ${linkGap}px`,
            );
            await page.screenshot({
              path: `${screenshots}/booking-details-${width}.png`,
              fullPage: true,
            });
            assert.equal(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
              true,
            );
          }
          await page.setViewportSize({ width: 390, height: 844 });
          await fillBookingDetails(page);
          await page.getByRole('button', { name: '다음: 촬영 날짜 고르기' }).click();
          await expectPath(page, '/start/schedule');
          await expectProgress('촬영 일정 선택', 3);
          await page.goBack();
          await expectPath(page, '/start/details');
          await expectProgress('기본정보 입력', 2);
          assert.equal(
            await page.getByRole('textbox', { name: '이름', exact: true }).inputValue(),
            '예약 테스트',
          );
          assert.equal(
            await page.getByRole('checkbox', { name: /개인정보 수집·이용 동의/ }).isChecked(),
            true,
          );
          await page.goForward();
          await expectPath(page, '/start/schedule');
          await expectProgress('촬영 일정 선택', 3);
          await page.getByRole('button', { name: '뒤로가기', exact: true }).click();
          await expectPath(page, '/start/details');
          assert.equal(
            await page.getByRole('textbox', { name: '휴대폰 번호' }).inputValue(),
            '01012345678',
          );
          await page.getByRole('button', { name: '뒤로가기', exact: true }).click();
          await expectPath(page, '/start');
          await page.goForward();
          await expectPath(page, '/start/details');
          assert.equal(
            await page.getByRole('textbox', { name: '이름', exact: true }).inputValue(),
            '예약 테스트',
          );
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            true,
          );
        },
      );

      await scenario(
        'completed bookings cannot be resubmitted through browser history',
        async (page, requests) => {
          requests.addons = [
            { id: 'outfit', name: '옷 세팅', price: 35000, maxQuantity: 1 },
            { id: 'rental', name: '의상 대여', price: 25000, maxQuantity: 1 },
          ];
          requests.packageItems = [
            { packageId: 'hybrid', itemId: 'outfit', inclusionType: 'included', quantity: 1 },
            { packageId: 'hybrid', itemId: 'rental', inclusionType: 'optional', quantity: 1 },
          ];
          await page.goto(`${appUrl}/start`);
          await page.getByText('옷 세팅 × 1 기본 포함').waitFor();
          assert.equal(await page.getByRole('checkbox', { name: /옷 세팅/ }).count(), 0);
          await page.getByRole('checkbox', { name: /의상 대여/ }).check();
          await page.getByRole('button', { name: '다음: 기본정보 입력' }).click();
          await fillBookingDetails(page);
          await page.getByRole('button', { name: '다음: 촬영 날짜 고르기' }).click();
          await page.getByRole('button', { name: /2099년 12월 20일 예약 가능/ }).click();
          await page.getByRole('button', { name: '13:00', exact: true }).click();
          await page.getByRole('button', { name: '15:00', exact: true }).click();
          await page.getByRole('button', { name: /2099년 12월 21일 예약 가능/ }).click();
          await page.getByRole('button', { name: '11:00', exact: true }).click();
          await page
            .getByRole('button', { name: /20일 예약 가능, 희망 시간 2개 선택됨/ })
            .waitFor();
          for (const width of [320, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            await page.screenshot({
              path: `${screenshots}/booking-time-options-${width}.png`,
              fullPage: true,
            });
            assert.equal(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
              true,
            );
          }
          await page.getByRole('button', { name: '다음 달' }).click();
          await page.getByRole('button', { name: /2100년 1월 2일 예약 가능/ }).click();
          await page.getByRole('button', { name: '17:00', exact: true }).click();
          await page.getByRole('button', { name: '뒤로가기', exact: true }).click();
          await page.getByRole('button', { name: '다음: 촬영 날짜 고르기' }).click();
          await page
            .getByRole('button', { name: /1월 2일 예약 가능, 희망 시간 1개 선택됨/ })
            .waitFor();
          assert.equal(await page.getByRole('button', { name: '17:00', pressed: true }).count(), 1);
          await page.getByRole('button', { name: '17:00', exact: true }).click();
          await page.getByRole('button', { name: '이전 달' }).click();
          await page
            .getByRole('button', { name: /21일 예약 가능, 희망 시간 1개 선택됨/ })
            .waitFor();
          await page.getByRole('button', { name: '2099-12-20 15:00 삭제' }).click();
          await page
            .getByRole('button', { name: /20일 예약 가능, 희망 시간 1개 선택됨/ })
            .waitFor();
          assert.equal(
            await page
              .getByRole('region', { name: '선택한 희망 일정' })
              .getByRole('button')
              .count(),
            2,
          );
          await page.getByRole('button', { name: '결제창 열기' }).click();
          const checkout = page.getByRole('dialog', { name: '테스트 결제' });
          await checkout.getByRole('button', { name: '결제 취소' }).click();
          assert.equal(requests.bookings.length, 0);
          await page.getByRole('button', { name: '결제창 열기' }).click();
          await checkout.getByRole('button', { name: '215,000원 테스트 결제 승인' }).click();
          await expectPath(page, '/start/complete');
          assert.deepEqual(requests.bookings[0].timeOptions, [
            { date: '2099-12-20', time: '13:00' },
            { date: '2099-12-21', time: '11:00' },
          ]);
          assert.ok(requests.bookings[0].visitorId);
          assert.equal(requests.bookings[0].paymentChannel, 'pg');
          assert.deepEqual(requests.bookings[0].addons, [{ id: 'rental', quantity: 1 }]);
          assert.equal(requests.bookings[0].testCheckoutApproved, true);
          assert.equal(requests.bookings[0].testCheckoutAmountKrw, 215000);
          assert.deepEqual(
            [...new Set(requests.events.map((entry) => entry.event))],
            ['order_options', 'order_details', 'order_schedule'],
          );
          await page.getByRole('heading', { name: '예약이 접수되었어요.' }).waitFor();
          assert.equal(
            await page.getByRole('link', { name: '고객 로그인' }).getAttribute('href'),
            '/user/login',
          );
          assert.equal(
            await page.getByRole('link', { name: '입금 안내 확인하고 계속하기' }).count(),
            0,
          );
          assert.equal(requests.bookings.length, 1);
          await page.goBack();
          await expectPath(page, '/start/complete');
          assert.equal(await page.getByRole('button', { name: '결제창 열기' }).count(), 0);
          assert.equal(requests.bookings.length, 1);
        },
        { width: 1280, height: 900 },
      );

      await scenario(
        'external payment amount supports direct entry, clearing and formatted paste',
        async (page) => {
          await page.goto(`${appUrl}/order`);
          await page.getByRole('button', { name: '다음: 기본정보 입력' }).click();
          await page.getByText('크몽', { exact: true }).click();
          await fillBookingDetails(page);
          await page.getByRole('textbox', { name: '결제한 플랫폼 닉네임' }).fill('플랫폼고객');
          const next = page.getByRole('button', { name: '다음: 촬영 날짜 고르기' });
          const amount = page.getByRole('textbox', { name: '결제 금액 (원)' });
          assert.equal(await amount.inputValue(), '190000');
          assert.equal(await amount.getAttribute('inputmode'), 'numeric');
          for (const width of [390, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            await amount.scrollIntoViewIfNeeded();
            assert.equal(
              await amount.evaluate((input) => input.scrollWidth <= input.clientWidth),
              true,
            );
            await page.screenshot({ path: `${screenshots}/booking-amount-${width}.png` });
          }
          await amount.fill('');
          await next.click();
          await expectPath(page, '/order/details');
          assert.equal(await amount.inputValue(), '');
          for (const invalid of ['100000001', '-1', '1.5', '2e4']) {
            await amount.fill(invalid);
            await next.click();
            await expectPath(page, '/order/details');
            assert.equal(await amount.getAttribute('aria-invalid'), 'true');
          }
          await amount.fill('0');
          await amount.press('Tab');
          assert.equal(await amount.inputValue(), '0');
          assert.equal(await amount.getAttribute('aria-invalid'), null);
          await amount.fill('100000000');
          await amount.press('Tab');
          assert.equal(await page.getByText('100,000,000', { exact: true }).isVisible(), true);
          await amount.fill('175,000');
          await amount.press('ArrowUp');
          assert.equal(await amount.inputValue(), '175000');
          await amount.press('ArrowDown');
          await amount.press('Tab');
          assert.equal(await page.getByText('175,000', { exact: true }).isVisible(), true);
          await next.click();
          await expectPath(page, '/order/schedule');
          await page.getByRole('button', { name: /2099년 12월 20일 예약 가능/ }).click();
          await page.getByRole('button', { name: '13:00', exact: true }).click();
          const booking = page.waitForRequest(
            (req) => req.url().endsWith('/api/bookings') && req.method() === 'POST',
          );
          await page.getByRole('button', { name: '예약 신청 완료하기' }).click();
          assert.equal((await booking).postDataJSON().paymentAmount, 175000);
        },
      );

      await scenario(
        'external payment requires the platform nickname and never requests another transfer',
        async (page, requests) => {
          requests.bookingResult = {
            accepted: true,
            message: '접수',
            bookingStatus: 'complete',
          };
          await page.goto(`${appUrl}/start`);
          await page.getByRole('button', { name: '다음: 기본정보 입력' }).click();
          await page.getByText('크몽', { exact: true }).click();
          await fillBookingDetails(page);
          const next = page.getByRole('button', { name: '다음: 촬영 날짜 고르기' });
          await next.click();
          await expectPath(page, '/start/details');
          await page.getByRole('textbox', { name: '결제한 플랫폼 닉네임' }).fill('플랫폼고객');
          await next.click();
          await expectPath(page, '/start/schedule');
          await page.getByRole('button', { name: /2099년 12월 20일 예약 가능/ }).click();
          await page.getByRole('button', { name: '13:00', exact: true }).click();
          await page.getByRole('button', { name: '예약 신청 완료하기' }).click();
          await expectPath(page, '/start/complete');
          assert.equal(requests.bookings[0].platformNickname, '플랫폼고객');
          assert.equal(requests.bookings[0].paymentChannel, 'kmong');
          assert.equal(requests.bookings[0].testCheckoutApproved, undefined);
          await page.getByRole('heading', { name: '예약이 접수되었어요.' }).waitFor();
          assert.equal(
            await page.getByRole('link', { name: '고객 로그인' }).getAttribute('href'),
            '/user/login',
          );
          assert.equal(await page.getByText('입금 안내 확인하고 계속하기').count(), 0);
        },
      );

      for (const bookingStatus of ['complete', undefined]) {
        await scenario(
          `${bookingStatus ?? 'repeated'} order leads to the shared login even after a reload`,
          async (page, requests) => {
            requests.bookingResult = {
              accepted: true,
              message: '예약 완료',
              bookingStatus,
            };
            await page.goto(`${appUrl}/order`);
            await page.getByRole('button', { name: '다음: 기본정보 입력' }).click();
            await fillBookingDetails(page);
            await page.getByRole('button', { name: '다음: 촬영 날짜 고르기' }).click();
            await page.getByRole('button', { name: /2099년 12월 20일 예약 가능/ }).click();
            await page.getByRole('button', { name: '13:00', exact: true }).click();
            await page.getByRole('button', { name: '결제창 열기' }).click();
            await page.getByRole('button', { name: '190,000원 테스트 결제 승인' }).click();
            await expectPath(page, '/order/complete');
            await page.getByRole('heading', { name: '예약이 접수되었어요.' }).waitFor();
            assert.equal(await page.evaluate(() => history.state.manspickReceipt), true);
            await page.reload();
            await page
              .getByText('내 페이지에 접속하여 정보를 마저 입력해주세요.', { exact: true })
              .waitFor();
            const continueLink = page.getByRole('link', { name: '고객 로그인' });
            assert.equal(await continueLink.getAttribute('href'), '/user/login');
            await page.screenshot({
              path: `${screenshots}/booking-complete-${bookingStatus ?? 'repeated'}.png`,
              fullPage: true,
            });
            await continueLink.click();
            await expectPath(page, '/user/login');
            assert.equal(requests.authentication.length, 0);
            assert.equal(requests.shootReads, 0);
            assert.equal(requests.bookings.length, 1);
          },
        );
      }

      await scenario(
        'an existing bank transfer still requires staff confirmation',
        async (page, requests) => {
          Object.assign(requests.shoot, {
            status: 'payment_pending',
            stage: 2,
            paymentState: 'pending',
            payments: [{ kind: 'base', channel: 'bank' }],
          });
          await page.goto(`${appUrl}/user/existing-bank/payment`);
          await signIn(page);
          await page.getByRole('button', { name: '입금했어요', exact: true }).click();
          await page.getByRole('heading', { name: '입금 확인을 기다리고 있어요' }).waitFor();
          assert.equal(requests.shoot.paymentState, 'pending');
          assert.equal(
            await page.getByRole('button', { name: '내 정보 작성하기', exact: true }).count(),
            0,
          );
          Object.assign(requests.shoot, {
            status: 'survey_pending',
            stage: 3,
            paymentState: 'confirmed',
            revision: requests.shoot.revision + 1,
          });
          await page.getByRole('button', { name: '입금 확인 상태 새로고침' }).click();
          await page.getByRole('heading', { name: '결제가 확인됐어요' }).waitFor();
          await page.getByRole('button', { name: '내 정보 작성하기', exact: true }).click();
          await expectPath(page, '/user/existing-bank/survey/1');
        },
      );

      await scenario(
        'direct checkout is unavailable outside payment test environments',
        async (page, requests) => {
          requests.testCheckoutEnabled = false;
          await page.goto(`${appUrl}/start`);
          await page.getByRole('button', { name: '다음: 기본정보 입력' }).click();
          await fillBookingDetails(page);
          await page.getByRole('button', { name: '다음: 촬영 날짜 고르기' }).click();
          await page.getByRole('button', { name: /2099년 12월 20일 예약 가능/ }).click();
          await page.getByRole('button', { name: '13:00', exact: true }).click();
          assert.equal(
            await page.getByRole('button', { name: '직접결제 준비 중' }).isDisabled(),
            true,
          );
          assert.equal(requests.bookings.length, 0);
        },
      );

      await scenario(
        'a newly unavailable time refreshes the calendar before a new checkout',
        async (page, requests) => {
          await page.goto(`${appUrl}/start`);
          await page.getByRole('button', { name: '다음: 기본정보 입력' }).click();
          await fillBookingDetails(page);
          await page.getByRole('button', { name: '다음: 촬영 날짜 고르기' }).click();
          await page.getByRole('button', { name: /2099년 12월 20일 예약 가능/ }).click();
          await page.getByRole('button', { name: '13:00', exact: true }).click();
          await page.getByRole('button', { name: '결제창 열기' }).click();
          requests.checkoutError = {
            code: 'SLOT_UNAVAILABLE',
            message: '선택한 시간이 방금 마감됐습니다.',
          };
          requests.firstSlotAvailable = false;
          await page.getByRole('button', { name: '190,000원 테스트 결제 승인' }).click();
          await page.getByText(requests.checkoutError.message).waitFor();
          await page.getByRole('button', { name: /13:00.*선택 불가/ }).waitFor();
          assert.equal(await page.getByRole('button', { name: '결제창 열기' }).isDisabled(), true);
          await page.getByRole('button', { name: '15:00', exact: true }).click();
          assert.equal(await page.getByRole('button', { name: '결제창 열기' }).isEnabled(), true);
        },
      );

      await scenario(
        'a changed price requires a fresh checkout approval',
        async (page, requests) => {
          await page.goto(`${appUrl}/start`);
          await page.getByRole('button', { name: '다음: 기본정보 입력' }).click();
          await fillBookingDetails(page);
          await page.getByRole('button', { name: '다음: 촬영 날짜 고르기' }).click();
          await page.getByRole('button', { name: /2099년 12월 20일 예약 가능/ }).click();
          await page.getByRole('button', { name: '13:00', exact: true }).click();
          await page.getByRole('button', { name: '결제창 열기' }).click();
          requests.checkoutError = {
            code: 'CHECKOUT_AMOUNT_CHANGED',
            message: '상품 가격이 변경됐습니다. 금액을 다시 확인해주세요.',
          };
          requests.catalogPrice = 200000;
          await page.getByRole('button', { name: '190,000원 테스트 결제 승인' }).click();
          await expectPath(page, '/start');
          await page.getByText(requests.checkoutError.message).waitFor();
          assert.equal(requests.bookings.length, 1);
          await page.getByRole('button', { name: '다음: 기본정보 입력' }).click();
          await page.getByRole('button', { name: '다음: 촬영 날짜 고르기' }).click();
          await page.getByRole('button', { name: /2099년 12월 20일 예약 가능/ }).click();
          await page.getByRole('button', { name: '13:00', exact: true }).click();
          await page.getByRole('button', { name: '결제창 열기' }).click();
          assert.equal(requests.bookings.length, 1);
          requests.checkoutError = null;
          await page.getByRole('button', { name: '200,000원 테스트 결제 승인' }).click();
          await expectPath(page, '/start/complete');
          assert.deepEqual(
            requests.bookings.map((item) => item.testCheckoutAmountKrw),
            [190000, 200000],
          );
        },
      );

      await scenario(
        'fresh booking deep links require details and a real completion result',
        async (page) => {
          await page.goto(`${appUrl}/start/schedule`);
          await expectPath(page, '/start/details');
          await page.getByRole('textbox', { name: '이름', exact: true }).waitFor();
          await page.goto(`${appUrl}/start/complete`);
          await expectPath(page, '/start');
          await page.getByRole('heading', { name: '촬영 옵션을 골라주세요' }).waitFor();
        },
      );

      await scenario(
        'preparation guide records a read after the customer opens it',
        async (page, requests) => {
          await page.goto(`${appUrl}/user/demo-token/preparation`);
          await signIn(page);
          await page.getByRole('heading', { name: '촬영 전 확인할 안내' }).waitFor();
          await page.getByRole('button', { name: /촬영일 확정 안내/ }).click();
          await page.getByRole('dialog').getByRole('button', { name: '확인', exact: true }).click();
          assert.ok(
            requests.actions.some(
              (action) =>
                action.type === 'mark_preparation_read' && action.guideId === 'confirmation',
            ),
          );
        },
      );

      await scenario(
        'customer payment and preparation paths support browser and app bar back',
        async (page, requests) => {
          requests.shoot.survey.submittedAt = '2026-11-16T03:00:00Z';
          await page.goto(`${appUrl}/user/demo-token`);
          await signIn(page);
          const journey = page.getByRole('navigation', { name: '나의 촬영 여정' });
          await journey.getByRole('button', { name: '결제 내역' }).click();
          await expectPath(page, '/user/demo-token/payment');
          await page.getByRole('heading', { name: '결제가 확인됐어요' }).waitFor();
          await page.getByRole('button', { name: '뒤로가기', exact: true }).click();
          await expectPath(page, '/user/demo-token');
          await page.goForward();
          await expectPath(page, '/user/demo-token/payment');
          await page.goBack();
          await expectPath(page, '/user/demo-token');
          await page.getByRole('button', { name: '촬영 준비 안내 보기' }).click();
          await expectPath(page, '/user/demo-token/preparation');
          await page.getByRole('button', { name: '촬영 설계 보기', exact: true }).click();
          await expectPath(page, '/user/demo-token/plan');
          await page.getByRole('heading', { name: '디렉터가 촬영을 설계했어요' }).waitFor();
          await page.getByRole('button', { name: '뒤로가기', exact: true }).click();
          await expectPath(page, '/user/demo-token/preparation');
          await page.goBack();
          await expectPath(page, '/user/demo-token');
        },
      );

      await scenario(
        'survey pages keep answers across back and forward navigation',
        async (page) => {
          await page.goto(`${appUrl}/user/demo-token`);
          await signIn(page);
          await page.getByRole('button', { name: /내 정보 (이어서 )?작성하기/ }).click();
          await expectPath(page, '/user/demo-token/survey/1');
          await page.getByRole('textbox', { name: '직업' }).fill('입력 유지 테스트');
          await page.getByRole('button', { name: '다음', exact: true }).click();
          await expectPath(page, '/user/demo-token/survey/2');
          const height = page.getByRole('textbox', { name: '키 (cm)' });
          assert.equal(await height.getAttribute('inputmode'), 'decimal');
          await height.fill('181.5');
          await height.press('ArrowUp');
          assert.equal(await height.inputValue(), '181.5');
          await page.getByRole('button', { name: '뒤로가기', exact: true }).click();
          await expectPath(page, '/user/demo-token/survey/1');
          assert.equal(
            await page.getByRole('textbox', { name: '직업' }).inputValue(),
            '입력 유지 테스트',
          );
          await page.goForward();
          await expectPath(page, '/user/demo-token/survey/2');
          assert.equal(await height.inputValue(), '181.5');
          await page.getByRole('button', { name: '다음', exact: true }).click();
          await expectPath(page, '/user/demo-token/survey/3');
          await page.getByRole('button', { name: '다음', exact: true }).click();
          await expectPath(page, '/user/demo-token/survey/4');
          await page.goBack();
          await expectPath(page, '/user/demo-token/survey/3');
          await page.getByRole('textbox', { name: '촬영하게 된 계기를 알려주세요' }).waitFor();
        },
      );

      await scenario(
        'legacy survey deep links open the canonical page and authenticate before showing answers',
        async (page, requests) => {
          await page.goto(`${appUrl}/s/demo-token/survey/2`);
          await expectPath(page, '/user/demo-token/survey/2');
          await page.getByRole('heading', { name: '고객님이 맞으신가요?' }).waitFor();
          assert.equal(requests.shootReads, 0);
          assert.equal(
            await page.getByRole('heading', { name: '어떤 스타일을 좋아하세요?' }).count(),
            0,
          );
          await signIn(page);
          await page.getByRole('heading', { name: '어떤 스타일을 좋아하세요?' }).waitFor();
          await expectPath(page, '/user/demo-token/survey/2');
          assert.deepEqual(requests.authentication, [{ token: 'demo-token', last4: '1234' }]);
          await page.getByRole('button', { name: '뒤로가기', exact: true }).click();
          await expectPath(page, '/user/demo-token/survey/1');
          await page.getByRole('heading', { name: '먼저 고객님을 알려주세요' }).waitFor();
        },
      );

      await scenario(
        'loading payment details preserves a pending survey edit',
        async (page, requests) => {
          await page.goto(appUrl + '/user/demo-token');
          await signIn(page);
          await page.getByRole('button', { name: '내 정보 작성하기', exact: true }).click();
          const saved = page.waitForResponse(
            (response) =>
              response.url().endsWith('/survey') && response.request().method() === 'PUT',
          );
          await page.getByRole('textbox', { name: '직업' }).fill('결제 화면으로 이동 중인 초안');
          await page.getByRole('button', { name: '뒤로가기', exact: true }).click();
          await page.getByRole('button', { name: '결제 내역' }).click();
          await saved;
          assert.equal(requests.shoot.survey.answers.occupation, '결제 화면으로 이동 중인 초안');
          await expectPath(page, '/user/demo-token/payment');
        },
      );

      await scenario(
        'survey autosave refreshes photos added from another tab',
        async (page, { shoot }) => {
          await page.goto(`${appUrl}/user/demo-token/survey/1`);
          await signIn(page);
          await page.getByRole('link', { name: '기존 얼굴 사진' }).waitFor();
          shoot.uploads.push({ ...shoot.uploads[0], id: 'new-photo', name: '새 얼굴 사진' });
          shoot.revision++;
          await page.getByRole('textbox', { name: '직업' }).fill('자동 저장된 답변');
          await page.getByRole('link', { name: '새 얼굴 사진' }).waitFor();
          assert.equal(
            await page.getByRole('textbox', { name: '직업' }).inputValue(),
            '자동 저장된 답변',
          );
          assert.equal(shoot.survey.revision, 1);
        },
      );

      await scenario(
        'resumed survey previous button opens the previous question page',
        async (page, requests) => {
          requests.shoot.survey.pageDone = [1, 2];
          await page.goto(`${appUrl}/user/demo-token`);
          await signIn(page);
          await page.getByRole('button', { name: /내 정보 (이어서 )?작성하기/ }).click();
          await expectPath(page, '/user/demo-token/survey/3');
          await page.getByRole('button', { name: '이전', exact: true }).click();
          await expectPath(page, '/user/demo-token/survey/2');
          await page.getByRole('heading', { name: '어떤 스타일을 좋아하세요?' }).waitFor();
        },
      );

      await scenario(
        'leaving survey immediately keeps edits that have not autosaved yet',
        async (page) => {
          await page.goto(`${appUrl}/user/demo-token`);
          await signIn(page);
          const survey = page.getByRole('button', { name: /내 정보 (이어서 )?작성하기/ });
          await survey.click();
          await expectPath(page, '/user/demo-token/survey/1');
          await page.getByRole('textbox', { name: '직업' }).fill('아직 자동 저장 전인 입력');
          await page.getByRole('button', { name: '뒤로가기', exact: true }).click();
          await expectPath(page, '/user/demo-token');
          await survey.click();
          await expectPath(page, '/user/demo-token/survey/1');
          assert.equal(
            await page.getByRole('textbox', { name: '직업' }).inputValue(),
            '아직 자동 저장 전인 입력',
          );
        },
      );

      await scenario(
        'a delayed survey save cannot navigate forward after going back',
        async (page, requests) => {
          await page.goto(`${appUrl}/user/demo-token`);
          await signIn(page);
          await page.getByRole('button', { name: /내 정보 (이어서 )?작성하기/ }).click();
          await expectPath(page, '/user/demo-token/survey/1');
          let releaseSave;
          requests.pendingSave = new Promise((resolve) => {
            releaseSave = resolve;
          });
          try {
            const saving = page.waitForRequest(
              (request) => request.url().endsWith('/survey') && request.method() === 'PUT',
            );
            await page.getByRole('button', { name: '다음', exact: true }).click();
            await saving;
            await page.getByRole('button', { name: '뒤로가기', exact: true }).click();
            await expectPath(page, '/user/demo-token');
            const saved = page.waitForResponse(
              (response) =>
                response.url().endsWith('/survey') && response.request().method() === 'PUT',
            );
            releaseSave();
            await saved;
            await page.waitForLoadState('networkidle');
            await expectPath(page, '/user/demo-token');
            await page.getByRole('navigation', { name: '나의 촬영 여정' }).waitFor();
          } finally {
            releaseSave();
          }
        },
      );

      await scenario(
        'an unsubmitted survey cannot show a completion screen from a direct URL',
        async (page, requests) => {
          requests.shoot.survey.pageDone = [1, 2];
          await page.goto(`${appUrl}/user/demo-token/survey-complete`);
          await signIn(page);
          await expectPath(page, '/user/demo-token/survey/3');
          await page.getByRole('heading', { name: '어떤 사진이 필요하세요?' }).waitFor();
          assert.equal(await page.getByRole('heading', { name: '설문 제출 완료!' }).count(), 0);
        },
      );

      await scenario(
        'payment confirmation continues through all survey pages to the progress home',
        async (page, requests) => {
          Object.assign(requests.shoot, {
            status: 'payment_pending',
            stage: 2,
            paymentState: 'pending',
            holdExpiresAt: '2099-12-18T04:00:00Z',
          });
          await page.goto(`${appUrl}/user/demo-token/payment`);
          await signIn(page);
          await page.getByRole('button', { name: '입금했어요', exact: true }).click();
          await page.getByRole('heading', { name: '입금 확인을 기다리고 있어요' }).waitFor();
          assert.equal(requests.shoot.paymentState, 'pending');
          assert.equal(
            await page.getByRole('button', { name: '내 정보 작성하기', exact: true }).count(),
            0,
          );
          Object.assign(requests.shoot, {
            paymentState: 'confirmed',
            status: 'survey_pending',
            revision: 2,
            stage: 3,
          });
          await page.getByRole('button', { name: '입금 확인 상태 새로고침' }).click();
          await page.getByRole('heading', { name: '결제가 확인됐어요' }).waitFor();
          assert.equal(await page.getByRole('textbox', { name: '입금자명' }).count(), 0);
          assert.equal(await page.getByText(/남음|기한이 지나면/).count(), 0);
          await page.screenshot({ path: `${screenshots}/payment-confirmed.png`, fullPage: true });
          await page.getByRole('button', { name: '내 정보 작성하기', exact: true }).click();
          for (let number = 1; number <= 4; number += 1) {
            await expectPath(page, `/user/demo-token/survey/${number}`);
            if (number === 2) {
              const previous = await page
                .getByRole('button', { name: '이전', exact: true })
                .boundingBox();
              const next = await page
                .getByRole('button', { name: '다음', exact: true })
                .boundingBox();
              assert.ok(previous && next);
              assert.equal(previous.width, 100);
              assert.equal(next.x - previous.x - previous.width, 8);
            }
            if (number === 4) {
              await page.getByRole('checkbox', { name: '주의사항을 모두 확인했어요' }).uncheck();
              await page.getByRole('checkbox', { name: '주의사항을 모두 확인했어요' }).check();
              await page.screenshot({ path: `${screenshots}/survey-4-bottom-390.png` });
              await page.evaluate(() => window.scrollTo(0, 0));
            }
            for (const width of [390, 1440]) {
              await page.setViewportSize({ width, height: 900 });
              await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
              await expectBottomFooter(page);
              await page.evaluate(() =>
                window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }),
              );
              await expectBottomFooter(page);
              const fields = await page.locator('main fieldset:visible').first().boundingBox();
              const footer = await page.locator('footer:visible').boundingBox();
              assert.ok(
                fields && footer && fields.y + fields.height <= footer.y + 1,
                'last field clears the footer',
              );
              await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
              await page.screenshot({
                path: `${screenshots}/survey-${number}-${width}.png`,
                fullPage: true,
              });
              assert.equal(
                await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
                true,
              );
            }
            await page.setViewportSize({ width: 390, height: 844 });
            await page
              .getByRole('button', { name: number === 4 ? '설문 제출하기' : '다음', exact: true })
              .click();
          }
          await expectPath(page, '/user/demo-token/survey-complete');
          await expectBottomFooter(page);
          assert.equal(
            requests.actions.filter((action) => action.type === 'save_survey' && action.submit)
              .length,
            1,
          );
          assert.equal(requests.shoot.survey.answers.reviewParticipation, false);
          await page.getByRole('button', { name: '나의 촬영 홈으로', exact: true }).click();
          await expectPath(page, '/user/demo-token');
          await page.getByRole('button', { name: '촬영 준비 안내 보기' }).waitFor();
        },
      );

      await scenario(
        'payment screen receives staff confirmation without a page reload',
        async (page, requests) => {
          Object.assign(requests.shoot, {
            status: 'payment_pending',
            stage: 2,
            paymentState: 'pending',
          });
          await page.goto(`${appUrl}/user/demo-token/payment`);
          await signIn(page);
          await page.getByRole('textbox', { name: '입금자명' }).waitFor();
          Object.assign(requests.shoot, {
            paymentState: 'confirmed',
            status: 'survey_pending',
            revision: requests.shoot.revision + 1,
            stage: 3,
          });
          await page
            .getByRole('button', { name: '내 정보 작성하기', exact: true })
            .waitFor({ timeout: 22000 });
          assert.ok(requests.shootReads >= 2);
        },
      );

      await scenario(
        'final survey submission returns to an invalid earlier page',
        async (page, requests) => {
          requests.shoot.survey.pageDone = [1, 2, 3];
          requests.shoot.survey.answers.purposes = [];
          await page.goto(`${appUrl}/user/demo-token/survey/4`);
          await signIn(page);
          await page.getByRole('button', { name: '설문 제출하기' }).click();
          await expectPath(page, '/user/demo-token/survey/3');
          await page
            .getByRole('alert')
            .getByText('사진을 사용할 곳을 한 가지 이상 선택해주세요.')
            .waitFor();
          assert.equal(
            requests.actions.some((action) => action.submit),
            false,
          );
          await page.getByRole('checkbox', { name: '비즈니스 프로필' }).check();
          await page.getByRole('button', { name: '다음', exact: true }).click();
          await page.getByRole('button', { name: '설문 제출하기' }).click();
          await expectPath(page, '/user/demo-token/survey-complete');
        },
      );

      await scenario(
        'survey completion after shooting offers home instead of unavailable editing',
        async (page, requests) => {
          Object.assign(requests.shoot, { status: 'shoot_complete', stage: 5 });
          requests.shoot.survey.submittedAt = '2026-11-16T03:00:00Z';
          await page.goto(`${appUrl}/user/demo-token/survey-complete`);
          await signIn(page);
          await page.getByRole('heading', { name: '설문 제출 완료!' }).waitFor();
          assert.equal(await page.getByRole('button', { name: '제출한 내용 수정하기' }).count(), 0);
          await page.getByRole('button', { name: '나의 촬영 홈으로', exact: true }).click();
          await expectPath(page, '/user/demo-token');
        },
      );

      await scenario(
        'home refresh synchronizes an untouched survey before resuming',
        async (page, requests) => {
          await page.goto(`${appUrl}/user/demo-token`);
          await signIn(page);
          await page.getByRole('navigation', { name: '나의 촬영 여정' }).waitFor();
          requests.shoot.survey.answers.occupation = '다른 탭에서 저장한 직업';
          requests.shoot.survey.revision++;
          requests.shoot.revision++;
          const refreshed = page.waitForResponse((response) =>
            response.url().endsWith(`/bookings/${requests.shoot.id}/overview`),
          );
          await page.evaluate(() => window.dispatchEvent(new Event('focus')));
          await refreshed;
          await page.getByRole('button', { name: '내 정보 작성하기', exact: true }).click();
          await expectPath(page, '/user/demo-token/survey/1');
          assert.equal(
            await page.getByRole('textbox', { name: '직업' }).inputValue(),
            '다른 탭에서 저장한 직업',
          );
        },
      );

      await scenario(
        'bank transfer home shows the reserved time, account and deposit amount',
        async (page, requests) => {
          Object.assign(requests.shoot, {
            status: 'payment_pending',
            stage: 2,
            paymentState: 'pending',
            paymentInstructions: {
              bankName: '테스트은행',
              accountNumber: '000-123',
              accountHolder: '테스트',
            },
          });
          await page.goto(`${appUrl}/user/demo-token`);
          await signIn(page);
          await page.getByRole('heading', { name: '테스트 고객님의 촬영' }).waitFor();
          await page.getByText(/테스트은행 000-123 · 190,000원/).waitFor();
          await page.getByText(/13:00 – 15:00/).waitFor();
          await page.getByRole('button', { name: '입금 안내 보기' }).click();
          await expectPath(page, '/user/demo-token/payment');
          await page.getByRole('button', { name: '입금했어요' }).waitFor();
        },
      );

      await scenario(
        'prepaid platform customers see staff verification without a bank transfer request',
        async (page, requests) => {
          Object.assign(requests.shoot, {
            status: 'payment_pending',
            stage: 2,
            paymentState: 'pending',
            payments: [{ kind: 'base', channel: 'smartstore', state: 'pending' }],
          });
          await page.goto(`${appUrl}/user/demo-token`);
          await signIn(page);
          await page.getByText('스마트스토어에서 결제하신 내역을 확인하고 있어요.').waitFor();
          await page.getByRole('button', { name: '확인 상태 보기' }).click();
          await page.getByRole('heading', { name: '결제 확인을 기다리고 있어요' }).waitFor();
          assert.equal(await page.getByRole('textbox', { name: '입금자명' }).count(), 0);
          assert.equal(await page.getByRole('button', { name: '입금했어요' }).count(), 0);
        },
      );

      await scenario(
        'a shared plan displays the concept and confirmed meeting place',
        async (page, { shoot }) => {
          shoot.confirmedSchedule = {
            optionId: 'second',
            location: '테스트 스튜디오',
            confirmedAt: '2099-12-01T10:00:00Z',
          };
          await page.goto(`${appUrl}/user/demo-token/plan`);
          await signIn(page);
          await page.getByText(/편안한 캐주얼/).waitFor();
          await page.getByText('테스트 스튜디오', { exact: true }).waitFor();
          assert.equal(await page.locator('input[type=file]:visible').count(), 0);
        },
      );

      await scenario(
        'customer replaces exhausted times in the same booking',
        async (page, { shoot }) => {
          shoot.status = 'survey_pending';
          shoot.stage = 3;
          shoot.startsAt = null;
          shoot.timeOptions = [{ id: 'old', date: '2099-12-19', time: '11:00', available: false }];
          let changes = 0;
          const path = `**/api/bookings/${shoot.id}/time-options`;
          await page.route(`${path}/availability`, (route) =>
            route.fulfill({
              json: {
                data: {
                  horizonWeeks: 8,
                  days: [{ date: '2099-12-21', slots: [{ time: '13:00', available: true }] }],
                },
              },
            }),
          );
          await page.route(path, (route) => {
            assert.equal(route.request().method(), 'PUT');
            assert.deepEqual(route.request().postDataJSON(), {
              previousOptionIds: ['old'],
              timeOptions: [{ date: '2099-12-21', time: '13:00' }],
            });
            changes++;
            shoot.revision++;
            shoot.timeOptions = [{ id: 'new', date: '2099-12-21', time: '13:00', available: true }];
            return route.fulfill({ json: { data: { saved: true } } });
          });
          await page.goto(`${appUrl}/user/demo-token`);
          await signIn(page);
          await page.getByRole('button', { name: '희망 일정 다시 선택' }).click();
          const dialog = page.getByRole('dialog');
          await dialog.getByRole('button', { name: '13:00' }).click();
          await dialog.getByRole('button', { name: '선택한 일정 제출' }).click();
          await page
            .getByRole('button', { name: '희망 일정 다시 선택' })
            .waitFor({ state: 'detached' });
          await page.locator('time[datetime="2099-12-21T13:00+09:00"]').waitFor();
          assert.equal(changes, 1);
        },
      );

      for (const state of [
        'partial-survey',
        'prepared',
        'confirmed',
        'awaiting-results',
        'delivered',
      ]) {
        await scenario(`home shows the booking state: ${state}`, async (page, { shoot }) => {
          shoot.startsAt = null;
          shoot.timeOptions = [
            { id: 'morning', date: '2099-12-20', time: '11:00' },
            { id: 'one', date: '2099-12-20', time: '13:00' },
            { id: 'later', date: '2099-12-20', time: '15:00' },
            { id: 'two', date: '2099-12-21', time: '11:00' },
            { id: 'afternoon', date: '2099-12-21', time: '13:00' },
            { id: 'last', date: '2099-12-21', time: '15:00' },
          ];
          shoot.addons = [{ id: 'hair', name: '헤어&메이크업', quantity: 1, unitPrice: 30000 }];
          if (state === 'partial-survey') shoot.survey.pageDone = [1, 2];
          else shoot.survey.submittedAt = '2026-11-16T03:00:00Z';
          if (state === 'confirmed')
            shoot.confirmedSchedule = {
              optionId: 'two',
              location: '성수역 1번 출구',
              confirmedAt: '2099-12-01T10:00:00Z',
            };
          if (state === 'prepared') {
            shoot.directorName = null;
            shoot.preparation.location.meetingPlace = '';
          }
          if (state === 'awaiting-results') shoot.status = 'shoot_complete';
          if (state === 'delivered') shoot.status = 'originals_delivered';
          await page.goto(`${appUrl}/user/demo-token`);
          await signIn(page);
          const schedule = page
            .getByRole('heading', { name: '촬영 일정', exact: true })
            .locator('..');
          await schedule.getByText('하이브리드 + 헤어&메이크업', { exact: true }).waitFor();
          await schedule
            .getByText(state === 'prepared' ? '담당 디렉터 배정 중' : '담당 디렉터 테스트 디렉터', {
              exact: true,
            })
            .waitFor();
          if (state === 'confirmed') {
            await schedule.getByText('성수역 1번 출구', { exact: true }).waitFor();
            await schedule.getByText(/11:00 – 13:00/).waitFor();
            assert.equal(await schedule.getByText('제출한 희망 일정').count(), 0);
          } else await schedule.getByText('제출한 희망 일정', { exact: true }).waitFor();
          if (state === 'prepared') await schedule.getByText(/촬영 장소는 정해지면/).waitFor();
          await page.locator('time[datetime="2099-12-21T11:00+09:00"]').waitFor();
          const steps = page.getByRole('list', { name: '진행 단계' });
          assert.equal(
            await page.getByRole('heading', { name: '다음 할 일', exact: true }).count(),
            0,
          );
          const names = ['예약 및 결제', '내 정보 입력', '촬영 준비', '촬영', '결과물 수령'];
          assert.deepEqual(await steps.locator('strong').allTextContents(), names);
          const current = steps.locator('[aria-current="step"]');
          if (state === 'delivered') assert.equal(await current.count(), 0);
          else
            assert.equal(
              await current.locator('strong').textContent(),
              state === 'partial-survey'
                ? names[1]
                : state === 'awaiting-results'
                  ? names[4]
                  : names[2],
            );
          if (state === 'partial-survey') {
            const firstDay = page
              .getByRole('listitem')
              .filter({ has: page.locator('time[datetime="2099-12-20"]') });
            assert.equal(await firstDay.count(), 1);
            assert.equal(await firstDay.locator('time[datetime*="T"]').count(), 3);
            assert.equal(await page.getByRole('button', { name: /내 정보.*작성/ }).count(), 1);
          }
          for (const width of [320, 390, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            await expectBottomFooter(page);
            assert.ok(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            );
            const centers = await steps.locator('li > span').evaluateAll((markers) =>
              markers.map((marker) => {
                const { top, left, width, height } = marker.getBoundingClientRect();
                return { y: top + height / 2, x: left + width / 2 };
              }),
            );
            assert.ok(
              centers.every(
                (point, i) =>
                  Math.abs(point.y - centers[0].y) < 1 && (i === 0 || point.x > centers[i - 1].x),
              ),
            );
            await page.screenshot({
              path: `${screenshots}/home-${state}-${width}.png`,
              fullPage: true,
            });
          }
          if (state === 'delivered') {
            await page.getByRole('heading', { name: '결과물 전달 완료', exact: true }).waitFor();
          } else if (state === 'awaiting-results') {
            await page.getByText(/사진은 네이버 클라우드로 전달/).waitFor();
          } else {
            await page
              .getByRole('button', {
                name:
                  state === 'partial-survey' ? '내 정보 이어서 작성하기' : '촬영 준비 안내 보기',
                exact: true,
              })
              .click();
            await expectPath(
              page,
              state === 'partial-survey'
                ? '/user/demo-token/survey/3'
                : '/user/demo-token/preparation',
            );
          }
          if (state === 'delivered' || state === 'awaiting-results')
            assert.equal(
              await page.getByRole('button', { name: /보정|셀렉|사진 선택/ }).count(),
              0,
            );
        });
      }

      await scenario('unknown booking and customer subpaths return 404', async (page, requests) => {
        for (const path of [
          '/start/missing-step',
          '/user/demo-token/missing-scene',
          '/user/demo-token/selection',
          '/user/demo-token/review',
          '/user/demo-token/results',
          '/user/demo-token/survey/5',
        ]) {
          const response = await page.goto(`${appUrl}${path}`);
          assert.equal(response.status(), 404, path);
        }
        assert.equal(requests.shootReads, 0);
        assert.deepEqual(requests.authentication, []);
      });
    } finally {
      await browser.close();
    }
  },
);
