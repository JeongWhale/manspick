// 모바일·데스크톱 홈에서 전송한 실제 비콘의 섹션, 클릭, 체류 및 이탈 수명을 검증합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  landingSectionLabels,
  landingTargetLabels,
} from '../packages/domain/src/landing-analytics.ts';

const appUrl = process.env.LANDING_APP_URL;

async function until(condition, label) {
  const deadline = Date.now() + 15_000;
  while (!condition() && Date.now() < deadline) await delay(25);
  assert.ok(condition(), label);
}

test(
  'landing analytics tracks each foreground visit and its named controls',
  {
    skip: !appUrl && 'Set LANDING_APP_URL to a running landing app',
    timeout: 90_000,
  },
  async () => {
    process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
      new URL('../.local/playwright', import.meta.url),
    );
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    try {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: 'reduce',
      });
      const events = [];
      await context.route('**/api/analytics/events', async (route) => {
        events.push(route.request().postDataJSON());
        await route.fulfill({ status: 204 });
      });
      const page = await context.newPage();
      await page.goto(appUrl);
      await until(
        () => events.some((e) => e.event === 'section_view' && e.section === 'hero'),
        'hero viewed',
      );

      const markup = await page.locator('[data-motion-ready]').evaluate((root) => ({
        sections: Array.from(root.querySelectorAll('main > section, #footer'), (el) => el.id),
        targets: [
          ...new Set(
            Array.from(
              root.querySelectorAll('a, button, summary'),
              (el) => el.dataset.analyticsTarget,
            ),
          ),
        ].sort(),
      }));
      assert.deepEqual(markup.sections, Object.keys(landingSectionLabels));
      // 비회원 홈에는 회원 전용 버튼이 없고, 없어진 모바일 메뉴는 지난 기록의 이름으로만 남습니다.
      const memberOnly = new Set(['menu', 'nav-my-shoots', 'nav-logout']);
      assert.deepEqual(
        markup.targets,
        Object.keys(landingTargetLabels)
          .filter((target) => !memberOnly.has(target))
          .sort(),
      );
      const pages = () => events.filter((e) => e.event === 'landing_visit');
      const exits = () => events.filter((e) => e.event === 'section_exit');
      const clicked = (section, target) =>
        events.some(
          (e) => e.event === 'section_click' && e.section === section && e.target === target,
        );
      const mobile = pages()[0];
      assert.equal(mobile.device, 'mobile');
      const lookup = page.locator('#main-nav [data-analytics-target="nav-lookup"]');
      await lookup.evaluate((element) =>
        element.addEventListener('click', (event) => event.preventDefault(), { once: true }),
      );
      await lookup.click();
      await page
        .locator('#faq')
        .evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
      await page.locator('[data-analytics-target="faq-first-shoot"]').click();
      await until(
        () => clicked('hero', 'nav-lookup') && clicked('faq', 'faq-first-shoot'),
        'mobile header and FAQ clicks',
      );
      await page
        .locator('#how')
        .evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
      const sticky = page.locator(
        '#sticky-cta[aria-hidden="false"] [data-analytics-target="sticky-kakao"]',
      );
      await sticky.evaluate((element) =>
        element.addEventListener('click', (event) => event.preventDefault(), { once: true }),
      );
      await sticky.click();
      await until(() => clicked('how', 'sticky-kakao'), 'fixed CTA uses the visible section');

      await page.setViewportSize({ width: 1280, height: 850 });
      // 5분간 다른 탭을 다녀와도 체류 시간을 더하지 않고 같은 세션을 이어야 합니다.
      await page.evaluate(() => {
        let hidden = false;
        let offset = 0;
        const now = Date.now;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        Date.now = () => now() + offset;
        hidden = true;
        document.dispatchEvent(new Event('visibilitychange'));
        offset += 300_000;
        hidden = false;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await until(
        () => events.some((e) => e.event === 'section_dwell' && e.durationMs > 0),
        'foreground dwell sent on background',
      );
      assert.equal(exits().length, 0);
      await page.locator('#open-leadmodal-cta').click();
      await page.locator('#lead-name').fill('private-fixture');
      await page.locator('#lead-modal-close').click();
      await until(
        () => clicked('cta', 'lead-open') && clicked('cta', 'lead-close'),
        'dialog clicks attributed to its opening section',
      );
      await page.evaluate(() => {
        window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
        window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      });
      await until(() => exits().length === 1, 'one exit on pagehide');
      assert.equal(pages().length, 1);
      assert.ok(
        events.every(
          (e) =>
            e.pageViewId === mobile.pageViewId &&
            e.device === 'mobile' &&
            e.sessionId === mobile.sessionId,
        ),
      );
      assert.ok(
        events.filter((e) => e.event === 'section_dwell').every((e) => e.durationMs < 300_000),
      );
      assert.ok(!JSON.stringify(events).includes('private-fixture'));

      await page.evaluate(() =>
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
      );
      await until(() => pages().length === 2, 'back-forward cache restores a fresh landing visit');
      const restoredPage = pages()[1];
      assert.equal(restoredPage.device, 'mobile');
      assert.equal(restoredPage.sessionId, mobile.sessionId);
      assert.notEqual(restoredPage.pageViewId, mobile.pageViewId);
      assert.equal(restoredPage.visitorId, mobile.visitorId);
      await page.locator('[data-analytics-target="package-one"]').click();
      await page.waitForURL('**/recommend?pkg=one');
      await page.getByRole('main').locator('[aria-busy="false"]').waitFor();
      await until(
        () => clicked('pricing', 'package-one') && exits().length === 2,
        'last section on client navigation',
      );
      assert.equal(exits()[1].section, 'pricing');
      assert.equal(exits()[1].pageViewId, restoredPage.pageViewId);
      const views = events.filter((e) => e.event === 'section_view');
      assert.equal(new Set(views.map((e) => e.pageViewId + e.section)).size, views.length);
      assert.equal(new Set(events.map((e) => e.id)).size, events.length);
      await page.reload();
      await page.getByRole('main').locator('[aria-busy="false"]').waitFor();
      assert.equal(pages().length, 2, 'recommendation route does not collect landing visits');
    } finally {
      await browser.close();
    }
  },
);

test(
  '동시 방문 탭은 세션을 공유하고 30분 후 같은 화면에서 다음 활동으로 새 세션을 연다',
  { skip: !appUrl, timeout: 90000 },
  async (t) => {
    process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
      new URL('../.local/playwright', import.meta.url),
    );
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const context = await browser.newContext({
      viewport: { width: 1200, height: 800 },
      reducedMotion: 'reduce',
    });
    await context.addInitScript(() => {
      const clock = Date.now;
      Date.now = () => clock() + Number(localStorage.getItem('test-elapsed') ?? 0);
      const setInterval = window.setInterval.bind(window);
      window.setInterval = (callback, delay, ...args) => {
        if (delay === 30_000 && typeof callback === 'function')
          window.addEventListener('test-heartbeat', () => callback(...args));
        return setInterval(callback, delay, ...args);
      };
    });
    const events = [];
    await context.route('**/api/analytics/events', async (route) => {
      events.push(route.request().postDataJSON());
      await route.fulfill({ status: 202 });
    });
    const [first, second] = await Promise.all([context.newPage(), context.newPage()]);
    await Promise.all([first.goto(appUrl), second.goto(appUrl)]);
    const pageViews = () => events.filter((event) => event.event === 'landing_visit');
    await until(() => pageViews().length === 2, 'two real page views');
    const firstSession = pageViews()[0].sessionId;
    assert.ok(firstSession);
    assert.equal(pageViews()[1].sessionId, firstSession);
    assert.notEqual(pageViews()[0].pageViewId, pageViews()[1].pageViewId);

    await second.evaluate(() => localStorage.setItem('test-elapsed', String(5 * 60_000)));
    await second.reload();
    await until(() => pageViews().length === 3, 'reload counted as a page view after 5 minutes');
    assert.equal(pageViews()[2].sessionId, firstSession);
    const previousView = pageViews()[2].pageViewId;
    await second.evaluate(() => {
      // 전경 체류 비콘은 보내되 마지막 활동은 5분 시점으로 유지합니다.
      localStorage.setItem('test-elapsed', String(15 * 60_000));
      window.dispatchEvent(new Event('test-heartbeat'));
    });
    await until(
      () =>
        events.some(
          (e) =>
            e.pageViewId === previousView && e.event === 'section_dwell' && e.durationMs >= 590_000,
        ),
      'foreground heartbeat emits dwell',
    );
    await second.evaluate(() => {
      localStorage.setItem('test-elapsed', String(36 * 60_000));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
    });
    await until(
      () =>
        events.some(
          (e) =>
            e.event === 'section_view' &&
            e.sessionId !== firstSession &&
            e.pageViewId === previousView,
        ),
      'new reach under a new session in the same physical view',
    );
    assert.equal(pageViews().length, 3);
    const nextSession = events.find(
      (e) => e.event === 'section_view' && e.sessionId !== firstSession,
    ).sessionId;
    assert.ok(
      events
        .filter((e) => e.sessionId === firstSession && e.event === 'section_dwell')
        .every((e) => e.durationMs <= 1_800_000),
    );
    await first.goto(new URL('/recommend', appUrl).href);
    await until(
      () => events.some((e) => e.event === 'design_start' && e.sessionId === nextSession),
      'other tab joins new session',
    );
    assert.ok(!events.some((e) => e.event === 'design_result'));
    await first.goto(new URL('/recommend?pkg=one', appUrl).href);
    await until(
      () => events.some((e) => e.event === 'design_result' && e.sessionId === nextSession),
      'package shortcut reveals real result',
    );
    const consult = first.getByRole('link', { name: '이 구성으로 상담하기' });
    await consult.evaluate((el) =>
      el.addEventListener('click', (event) => event.preventDefault(), { once: true }),
    );
    await consult.click();
    await until(
      () =>
        events.some(
          (e) =>
            e.event === 'consult_click' &&
            e.target === 'result-kakao' &&
            e.sessionId === nextSession,
        ),
      'consultation CTA attributed to the result',
    );
  },
);
