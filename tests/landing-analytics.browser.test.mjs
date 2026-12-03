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
      assert.deepEqual(markup.targets, Object.keys(landingTargetLabels).sort());
      const pages = () => events.filter((e) => e.event === 'landing_visit');
      const exits = () => events.filter((e) => e.event === 'section_exit');
      const clicked = (section, target) =>
        events.some(
          (e) => e.event === 'section_click' && e.section === section && e.target === target,
        );
      const mobile = pages()[0];
      assert.equal(mobile.device, 'mobile');
      await page.locator('#mobile-menu-toggle').click();
      await page.locator('#mobile-menu a[href="#faq"]').click();
      await page.locator('[data-analytics-target="faq-first-shoot"]').click();
      await until(
        () =>
          clicked('hero', 'menu') &&
          clicked('hero', 'nav-faq') &&
          clicked('faq', 'faq-first-shoot'),
        'mobile navigation and FAQ clicks',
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
      // 강제로 한 시간 동안 숨긴 탭을 재현합니다. 표시 상태 복귀는 기존 방문을 이어야 합니다.
      await page.evaluate(() => {
        let hidden = false;
        let offset = 0;
        const now = performance.now.bind(performance);
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        Object.defineProperty(performance, 'now', {
          configurable: true,
          value: () => now() + offset,
        });
        hidden = true;
        document.dispatchEvent(new Event('visibilitychange'));
        offset += 3_600_000;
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
      assert.ok(events.every((e) => e.pageViewId === mobile.pageViewId && e.device === 'mobile'));
      assert.ok(
        events.filter((e) => e.event === 'section_dwell').every((e) => e.durationMs < 3_600_000),
      );
      assert.ok(!JSON.stringify(events).includes('private-fixture'));

      await page.evaluate(() =>
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
      );
      await until(() => pages().length === 2, 'back-forward cache restores a fresh landing visit');
      const desktop = pages()[1];
      assert.equal(desktop.device, 'desktop');
      assert.notEqual(desktop.pageViewId, mobile.pageViewId);
      assert.equal(desktop.visitorId, mobile.visitorId);
      await page.locator('[data-analytics-target="package-one"]').click();
      await page.waitForURL('**/recommend?pkg=one');
      await page.getByRole('main').locator('[aria-busy="false"]').waitFor();
      await until(
        () => clicked('pricing', 'package-one') && exits().length === 2,
        'last section on client navigation',
      );
      assert.equal(exits()[1].section, 'pricing');
      assert.equal(exits()[1].pageViewId, desktop.pageViewId);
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
