// 통계 화면의 기기 필터, 섹션별 가중 평균, 클릭 항목과 빈 기록을 실제 브라우저에서 검증합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const appUrl = process.env.ADMIN_APP_URL;
const sample = {
  visits: [
    { device: 'mobile', visits: 144 },
    { device: 'desktop', visits: 96 },
  ],
  sections: [
    ['mobile', 'hero', 144, 36, 16, 4],
    ['desktop', 'hero', 96, 12, 12, 8],
    ['mobile', 'featured', 118, 2, 0, 3],
    ['desktop', 'featured', 88, 1, 0, 4],
    ['mobile', 'why', 113, 16, 9, 7],
    ['desktop', 'why', 85, 8, 6, 12],
    ['mobile', 'before-after', 97, 9, 0, 14],
    ['desktop', 'before-after', 79, 4, 0, 18],
    ['mobile', 'impact', 90, 3, 0, 3],
    ['desktop', 'impact', 76, 2, 0, 5],
    ['mobile', 'how', 86, 4, 0, 7],
    ['desktop', 'how', 72, 2, 0, 8],
    ['mobile', 'team', 82, 3, 0, 9],
    ['desktop', 'team', 71, 2, 0, 10],
    ['mobile', 'reviews', 81, 8, 0, 10],
    ['desktop', 'reviews', 69, 12, 0, 11],
    ['mobile', 'recommend', 76, 18, 29, 9],
    ['desktop', 'recommend', 57, 6, 13, 13],
    ['mobile', 'process', 63, 3, 0, 4],
    ['desktop', 'process', 53, 2, 0, 6],
    ['mobile', 'pricing', 54, 22, 18, 21],
    ['desktop', 'pricing', 49, 12, 15, 27],
    ['mobile', 'faq', 41, 3, 7, 6],
    ['desktop', 'faq', 36, 4, 11, 8],
    ['mobile', 'cta', 30, 13, 8, 5],
    ['desktop', 'cta', 28, 15, 10, 6],
  ].map(([device, section, views, exits, clicks, seconds]) => ({
    device,
    section,
    views,
    exits,
    clicks,
    durationMs: views * seconds * 1000,
  })),
  clickTargets: [
    ['mobile', 'hero', 'jump-pricing', 16],
    ['desktop', 'hero', 'jump-pricing', 12],
    ['mobile', 'why', 'selfcheck-photo', 9],
    ['desktop', 'why', null, 6],
    ['mobile', 'recommend', 'recommend', 29],
    ['desktop', 'recommend', 'recommend', 13],
    ['mobile', 'pricing', 'package-hybrid', 12],
    ['mobile', 'pricing', 'package-allday', 6],
    ['desktop', 'pricing', 'package-hybrid', 15],
    ['mobile', 'faq', 'faq-location', 7],
    ['desktop', 'faq', 'faq-location', 11],
    ['mobile', 'cta', 'kakao', 8],
    ['desktop', 'cta', 'kakao', 10],
  ].map(([device, section, target, clicks]) => ({ device, section, target, clicks })),
  orders: [],
  confirmedPayments: 0,
  postOrder: {
    signup: 0,
    login: 0,
    completed: 0,
    authenticated: 0,
    surveyStarted: 0,
    surveySubmitted: 0,
  },
};

test('전체와 기기별 섹션 지표 및 클릭한 항목을 확인한다', { skip: !appUrl }, async (t) => {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
    new URL('../.local/playwright', import.meta.url),
  );
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 1280, height: 1040 },
    serviceWorkers: 'block',
  });
  let data = sample;
  await page.route('**/api/session', (route) =>
    route.fulfill({
      json: {
        data: {
          actor: { kind: 'staff', role: 'manager', id: 'sample', name: '체험 직원' },
          staffWorkspace: 'demo',
        },
      },
    }),
  );
  await page.route('**/api/analytics/metrics', (route) => route.fulfill({ json: { data } }));
  await page.goto(new URL('/metrics', appUrl).href);
  const chart = page.getByRole('region', { name: '섹션별 행동' });
  const targets = page.getByRole('region', { name: '클릭한 항목' });
  const device = page.getByRole('combobox', { name: '접속 기기' });
  const section = page.getByRole('combobox', { name: '클릭 섹션' });
  const sectionValue = (name) =>
    chart
      .getByRole('tabpanel')
      .locator('dl > div')
      .filter({ has: page.getByText(name, { exact: true }) })
      .locator('dd');
  const heroValue = sectionValue('첫 화면');
  const footerValue = sectionValue('하단 안내');
  await chart.getByRole('tab', { name: '이탈률', selected: true }).waitFor();
  assert.match(await heroValue.innerText(), /20%/);
  assert.match(await heroValue.innerText(), /이탈 48 \/ 도달 240/);
  assert.match(await footerValue.innerText(), /—/);
  assert.match(await targets.locator('li').first().innerText(), /패키지 추천받기\s+42회/);

  if (process.env.METRICS_PREVIEW === '1') {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: fileURLToPath(
        new URL('../.local/landing-metrics-preview-desktop.png', import.meta.url),
      ),
      fullPage: true,
    });
  }

  await chart.getByRole('tab', { name: '평균 체류' }).click();
  assert.match(await heroValue.innerText(), /5\.6초/);
  await device.selectOption('mobile');
  assert.match(await heroValue.innerText(), /4초/);
  await chart.getByRole('tab', { name: '도달' }).click();
  assert.equal((await heroValue.innerText()).trim(), '144회');
  assert.equal((await footerValue.innerText()).trim(), '0회');
  await chart.getByRole('tab', { name: '클릭', exact: true }).click();
  assert.equal((await heroValue.innerText()).trim(), '16회');
  await section.selectOption('pricing');
  assert.equal(await targets.locator('li').count(), 2);
  assert.match(await targets.locator('li').first().innerText(), /HYBRID 패키지\s+12회/);
  await device.selectOption('desktop');
  assert.equal(await section.inputValue(), 'all');
  await section.selectOption('why');
  assert.match(await targets.locator('li').innerText(), /미분류\s+6회/);

  await page.setViewportSize({ width: 390, height: 844 });
  await device.selectOption('mobile');
  await chart.getByRole('tab', { name: '이탈률' }).click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (process.env.METRICS_PREVIEW === '1') {
    await page.screenshot({
      path: fileURLToPath(new URL('../.local/landing-metrics-preview-mobile.png', import.meta.url)),
      fullPage: true,
    });
  }
  await targets.getByRole('button', { name: /전체 .*개 보기/ }).click();
  assert.ok((await targets.locator('li').count()) > 6);
  await section.selectOption('before-after');
  await targets.getByText('기록된 클릭이 없습니다').waitFor();

  data = { ...sample, sections: [], visits: [], clickTargets: [] };
  await page.reload();
  await chart.getByText('기록된 섹션 방문이 없습니다').waitFor();
  await targets.getByText('기록된 클릭이 없습니다').waitFor();
  await page.getByRole('heading', { name: '주문 이후 전환' }).waitFor();
});
