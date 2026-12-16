// 추천에서 전달된 옵션, 결제창 반환, 키 미설정 시 모바일 상담 안내를 검증합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const site = process.env.LANDING_APP_URL;

test(
  '선택한 견적으로 결제하며 모바일 상담 대체와 데스크톱 결과 반환을 처리한다',
  { skip: !site, timeout: 90000 },
  async () => {
    process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
      new URL('../.local/playwright', import.meta.url),
    );
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    try {
      for (const width of [390, 1440]) {
        const page = await browser.newPage({
          viewport: { width, height: 900 },
          reducedMotion: 'reduce',
        });
        const request = page.context().request;
        const analytics = [];
        await page.route('**/api/pay/providers', (route) =>
          route.fulfill({ json: { data: { buttons: [], ready: [] } } }),
        );
        await page.route('**/api/pay/viewer', (route) =>
          route.fulfill({ json: { data: { signedIn: false, member: null } } }),
        );
        await page.route('**/api/analytics/events', async (route) => {
          analytics.push(route.request().postDataJSON());
          await route.fulfill({ status: 202 });
        });
        const initial = await request.get(site + '/checkout?pkg=one');
        assert.match(await initial.text(), /<form\b[^>]*\binert(?:=""|\s|>)/);
        const invalid = await request.get(site + '/checkout?pkg=unknown');
        assert.match(await invalid.text(), /선택된 구성이 없습니다/);
        const legacy = await request.get(site + '/checkout.html?pkg=hybrid', { maxRedirects: 0 });
        assert.equal(legacy.status(), 308);
        assert.equal(
          new URL(legacy.headers().location, site).pathname +
            new URL(legacy.headers().location, site).search,
          '/checkout?pkg=hybrid',
        );
        await page.goto(site + '/recommend?pkg=hybrid');
        await page.getByRole('button', { name: '인플루언서 의류 대여 수량 늘리기' }).click();
        const hair = page.getByRole('switch', { name: '헤어 스타일링 & 데일리 메이크업 추가' });
        await page.locator('label').filter({ has: hair }).click();
        assert.equal(await hair.isChecked(), true);
        // 로그인하지 않은 고객은 ⑤ 로그인 화면을 거쳐 돌아오고, 비회원 결제는 guest=1로 ⑦-g를 엽니다.
        const link = page.getByRole('link', { name: '바로 결제하기' });
        assert.equal(await link.isVisible(), true);
        const login = new URL(await link.getAttribute('href'), site);
        assert.equal(login.pathname, '/user/login');
        const checkoutPath = login.searchParams.get('next');
        assert.match(checkoutPath, /^\/checkout\?pkg=hybrid&/);
        await page.goto(
          site +
            checkoutPath +
            '&guest=1#name=' +
            encodeURIComponent('테스트') +
            '&tel=01000000000',
        );
        await page.getByRole('button', { name: '255,000원 결제하기' }).waitFor();
        await page.locator('form[aria-busy="false"]').waitFor();
        assert.equal(await page.getByRole('heading', { name: /^예약 정보/ }).isVisible(), true);
        assert.equal(await page.getByRole('textbox', { name: '이름' }).inputValue(), '테스트');
        assert.equal(new URL(page.url()).hash, '');
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
        );
        let submits = 0;
        const ref = 'MP20261130-TEST0001';
        await page.route('**/api/pay/checkout', async (route) => {
          submits++;
          const { sessionId, device, ...order } = route.request().postDataJSON();
          assert.match(sessionId, /^[\da-f-]{36}$/);
          assert.equal(device, width === 390 ? 'mobile' : 'desktop');
          for (const stage of ['design_start', 'design_result', 'reservation_start'])
            assert.ok(
              analytics.some(
                (event) =>
                  event.event === stage && event.sessionId === sessionId && event.device === device,
              ),
              stage,
            );
          assert.deepEqual(order, {
            pkg: 'hybrid',
            'clothes-rental': 1,
            'clothes-brand': 0,
            addons: ['hair'],
            name: '테스트',
            tel: '01000000000',
            mobile: width === 390,
            termsConsent: true,
            privacyConsent: true,
            serviceNotificationConsent: true,
          });
          const response =
            width === 390
              ? { error: { code: 'NOT_CONFIGURED', message: '준비 중' } }
              : {
                  data: {
                    orderNo: ref,
                    amount: 255000,
                    paymentUrl: site + '/pay-result?result=success&orderNo=' + ref,
                  },
                };
          await route.fulfill({ status: width === 390 ? 503 : 200, json: response });
        });
        const pay = page.getByRole('button', { name: '255,000원 결제하기' });
        await pay.click();
        assert.equal(submits, 0);
        for (const check of await page.getByRole('checkbox').all()) await check.check();
        if (width === 390) {
          await pay.click();
          await page.getByRole('heading', { name: '온라인 결제를 준비하고 있습니다' }).waitFor();
          assert.equal(
            await page.getByRole('link', { name: '카카오톡으로 예약하기' }).getAttribute('href'),
            'https://pf.kakao.com/_kNxoMn',
          );
          const consult = page.getByRole('link', { name: '카카오톡으로 예약하기' });
          await consult.evaluate((el) =>
            el.addEventListener('click', (event) => event.preventDefault(), { once: true }),
          );
          const sent = page.waitForRequest(
            (request) =>
              request.url().endsWith('/api/analytics/events') &&
              request.postDataJSON().event === 'consult_click',
          );
          await consult.click();
          assert.equal((await sent).postDataJSON().target, 'checkout-kakao');
        } else {
          const opened = page.waitForEvent('popup');
          await pay.click();
          const popup = await opened;
          const done = page.getByRole('status').filter({ hasText: '결제가 완료되었습니다' });
          await done.getByText('주문번호 ' + ref).waitFor();
          await popup.getByRole('button', { name: '창 닫기' }).click();
        }
        assert.equal(submits, 1);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
);

test(
  '준비 중인 결제사는 입력값 전송 없이 안내하고 코밴은 선택한 창에 폼을 전송한다',
  { skip: !site, timeout: 90000 },
  async () => {
    process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
      new URL('../.local/playwright', import.meta.url),
    );
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    try {
      for (const width of [390, 1440]) {
        const context = await browser.newContext({ viewport: { width, height: 900 } });
        const page = await context.newPage();
        const orderNo = 'MP20261205TEST01';
        const outcome = width === 390 ? 'success' : 'pending';
        const gateway = 'https://kovan.test/mainFrame.pay';
        const fields = { orderno: orderNo, buyernm: '테스트', buyReqamt: '95000' };
        const issued = [];
        const posted = [];
        await context.route('**/api/analytics/events', (route) => route.fulfill({ status: 202 }));
        await context.route('**/api/pay/providers', (route) =>
          route.fulfill({ json: { data: { buttons: ['lucy', 'kovan'], ready: ['kovan'] } } }),
        );
        await context.route('**/api/pay/viewer', (route) =>
          route.fulfill({ json: { data: { signedIn: false, member: null } } }),
        );
        await context.route('**/api/pay/checkout', (route) => {
          issued.push(route.request().postDataJSON());
          return route.fulfill({
            json: {
              data: {
                provider: 'kovan',
                orderNo,
                amount: 95000,
                form: { action: gateway, method: 'POST', fields },
              },
            },
          });
        });
        await context.route(gateway, (route) => {
          posted.push({
            method: route.request().method(),
            fields: Object.fromEntries(new URLSearchParams(route.request().postData())),
          });
          return route.fulfill({
            status: 303,
            headers: { Location: site + '/pay-result?result=' + outcome + '&orderNo=' + orderNo },
          });
        });
        const legacy = await context.request.get(site + '/pay-preparing.html?provider=lucy', {
          maxRedirects: 0,
        });
        assert.equal(legacy.status(), 308);
        const redirected = new URL(legacy.headers().location, site);
        assert.equal(redirected.pathname + redirected.search, '/pay-preparing?provider=lucy');
        await page.goto(site + '/checkout?pkg=one');
        // 회원 여부를 확인할 때까지 폼이 잠겨 있으므로 풀린 뒤 입력합니다.
        await page.locator('form[aria-busy="false"]').waitFor();
        await page.getByRole('textbox', { name: '이름' }).fill('테스트');
        await page.getByRole('textbox', { name: '연락처' }).fill('01000000000');
        for (const check of await page.getByRole('checkbox').all()) await check.check();
        const [preparing] = await Promise.all([
          page.waitForEvent('popup'),
          page.getByRole('button', { name: /루시페이먼츠로/ }).click(),
        ]);
        await preparing.getByRole('heading', { name: '루시페이먼츠 결제 준비 중' }).waitFor();
        await preparing.getByText('지금은 코밴(KOVAN) 결제 버튼을 이용해 주세요.').waitFor();
        await preparing.getByRole('button', { name: '창 닫기' }).click();
        await page
          .getByRole('alert')
          .filter({ hasText: '코밴(KOVAN) 결제 버튼을 이용해 주세요.' })
          .waitFor();
        assert.deepEqual(issued, []);
        const pay = page.getByRole('button', { name: /코밴\(KOVAN\)으로/ });
        const next = width === 390 ? Promise.resolve(page) : page.waitForEvent('popup');
        await pay.click();
        const resultPage = await next;
        await resultPage
          .getByRole('heading', {
            name: outcome === 'pending' ? '결제 확인 중입니다' : '결제가 완료되었습니다',
          })
          .waitFor();
        assert.equal(issued.length, 1);
        assert.equal(issued[0].provider, 'kovan');
        assert.equal(issued[0].mobile, width === 390);
        assert.deepEqual(posted, [{ method: 'POST', fields }]);
        if (outcome === 'pending') {
          await resultPage.getByRole('button', { name: '창 닫기' }).click();
          const pending = page.getByRole('status').filter({ hasText: '결제 확인 중입니다' });
          await pending.getByText('주문번호 ' + orderNo).waitFor();
          assert.equal(
            await pending.getByRole('link', { name: '카카오톡 문의' }).getAttribute('href'),
            'https://pf.kakao.com/_kNxoMn',
          );
          assert.equal(await page.getByRole('button', { name: /원 결제하기/ }).count(), 0);
        }
        await context.close();
      }
    } finally {
      await browser.close();
    }
  },
);
