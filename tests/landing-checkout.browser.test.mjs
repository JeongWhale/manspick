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
        const link = page.locator('a[hidden]').filter({ hasText: '바로 결제하기' });
        assert.equal(await link.isVisible(), false);
        await page.goto(new URL(await link.getAttribute('href'), site).href);
        await page.getByRole('button', { name: '255,000원 결제하기' }).waitFor();
        assert.equal(await page.getByLabel('주문 내용').isVisible(), true);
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
        await page.getByRole('textbox', { name: '이름' }).fill('테스트');
        await page.getByRole('textbox', { name: '연락처' }).fill('01000000000');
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
          await page.getByRole('status').filter({ hasText: '결제가 접수되었습니다' }).waitFor();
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
