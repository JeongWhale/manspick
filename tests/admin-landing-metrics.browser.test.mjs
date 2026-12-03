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

function makePeriod(days, device, prior, source) {
  const offset = prior ? days : 0;
  const date = (index) => {
    const end = new Date('2026-12-04T12:00:00Z');
    end.setUTCDate(end.getUTCDate() - days + 1 + index - offset);
    return end.toISOString().slice(0, 10);
  };
  const matches = (row) => device === 'all' || row.device === device;
  const sections = source.sections.filter(matches);
  const clickTargets = source.clickTargets.filter(matches);
  const pageViews = source.visits.filter(matches).reduce((sum, row) => sum + row.visits, 0);
  const sessions = Math.floor((pageViews * (prior ? 0.6 : 0.8) * days) / 7);
  const clicks = sections.reduce((sum, row) => sum + row.clicks, 0);
  const funnel = {
    started: Math.floor(sessions / 3),
    results: Math.floor(sessions / 4),
    reservations: Math.floor(sessions / 8),
    paid: Math.floor(sessions / 32),
    resultConsultations: Math.floor(sessions / 12),
  };
  const consultation = Math.floor(sessions / 8);
  const reservation = Math.floor(sessions / 3);
  const ordinary = Math.floor(sessions / 4);
  const outcomes = {
    consultation,
    reservation,
    ordinary,
    pending: sessions - consultation - reservation - ordinary,
  };
  const totals = { sessions, clicks, pageViews, ...funnel, ...outcomes };
  const spread = (total, index) => {
    const weights = Array.from({ length: days }, (_, i) => 2 + ((i * (prior ? 5 : 3)) % 7));
    const all = weights.reduce((a, b) => a + b, 0);
    const before = weights.slice(0, index).reduce((a, b) => a + b, 0);
    return (
      Math.round((total * (before + weights[index])) / all) - Math.round((total * before) / all)
    );
  };
  return {
    startDate: date(0),
    endDate: date(days - 1),
    sessions,
    pageViews,
    clicks,
    legacyPageViews: Math.floor(pageViews / 8),
    sections,
    clickTargets,
    funnel,
    outcomes,
    exitSections: sessions
      ? [{ section: 'pricing', reservation: 3, consultation: 2, ordinary: 1 }]
      : [],
    daily: Array.from({ length: days }, (_, index) => ({
      date: date(index),
      ...Object.fromEntries(
        Object.entries(totals).map(([key, value]) => [key, spread(value, index)]),
      ),
    })),
  };
}

test(
  '최근 7일·30일의 방문, 전환, 섹션 행동을 직전 기간 및 기기별로 비교한다',
  { skip: !appUrl },
  async (t) => {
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
    let previousData;
    let legacyOnly = false;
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
    await page.route('**/api/analytics/metrics?**', (route) => {
      const params = new URL(route.request().url()).searchParams;
      const days = Number(params.get('days'));
      const device = params.get('device');
      assert.ok([7, 30].includes(days));
      assert.ok(['all', 'mobile', 'desktop'].includes(device));
      const previous = makePeriod(days, device, true, previousData ?? data);
      if (legacyOnly) {
        Object.assign(
          previous,
          makePeriod(days, device, true, { ...data, sections: [], visits: [], clickTargets: [] }),
          { legacyPageViews: previous.pageViews, pageViews: previous.pageViews },
        );
      }
      return route.fulfill({
        json: {
          data: {
            orders: data.orders,
            confirmedPayments: data.confirmedPayments,
            postOrder: data.postOrder,
            comparison: {
              days,
              current: makePeriod(days, device, false, data),
              previous,
            },
          },
        },
      });
    });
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
    const daily = page.getByRole('region', { name: '일별 추이' });
    const journey = page.getByRole('region', { name: '맞춤설계 주문 전환' });
    const outcome = page.getByRole('region', { name: '방문 세션의 결과' });
    await daily.getByText('날짜별 수치 보기').click();
    assert.equal(await daily.locator('tbody tr').count(), 7);
    assert.match(await daily.locator('tbody tr').first().innerText(), /11.28.*11.21/s);
    await daily.getByRole('combobox', { name: '일별 비교 지표' }).selectOption('paid');
    await daily.getByRole('table', { name: '결제 완료 날짜별 비교' }).waitFor();
    await page.getByText('최근 30일', { exact: true }).click();
    await daily.getByRole('table', { name: '결제 완료 날짜별 비교' }).waitFor();
    assert.equal(await daily.locator('tbody tr').count(), 30);
    assert.match(await daily.locator('tbody tr').first().innerText(), /11.05.*10.06/s);
    await page.getByText('최근 7일', { exact: true }).click();
    await daily.getByRole('table', { name: '결제 완료 날짜별 비교' }).waitFor();
    assert.equal(await daily.locator('tbody tr').count(), 7);
    await daily.getByRole('combobox', { name: '일별 비교 지표' }).selectOption('sessions');
    await daily.getByText('날짜별 수치 보기').click();
    assert.match(await journey.innerText(), /결제 완료율.*9.4%/s);
    await outcome.getByText('마지막 랜딩 섹션별 결과', { exact: true }).click();
    assert.match(await outcome.locator('tbody tr').innerText(), /상품 가격.*3.*2.*1/s);
    await outcome.getByText('마지막 랜딩 섹션별 결과', { exact: true }).click();
    await chart.getByRole('tab', { name: '이탈률', selected: true }).waitFor();
    assert.match(await heroValue.innerText(), /20%/);
    assert.match(await heroValue.innerText(), /이탈 48 \/ 도달 240/);
    assert.match(await footerValue.innerText(), /—/);
    assert.match(await targets.locator('li').first().innerText(), /패키지 추천받기\s+42회/);

    if (process.env.METRICS_PREVIEW === '1') {
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: fileURLToPath(
          new URL('../.local/landing-metrics-period-desktop.png', import.meta.url),
        ),
        fullPage: true,
      });
    }

    await chart.getByRole('tab', { name: '평균 체류' }).click();
    assert.match(await heroValue.innerText(), /5\.6초/);
    await device.selectOption('mobile');
    await chart.getByRole('tab', { name: '평균 체류', selected: true }).waitFor();
    assert.match(await heroValue.innerText(), /4초/);
    await chart.getByRole('tab', { name: '도달' }).click();
    assert.match(await heroValue.innerText(), /^144회/);
    assert.match(await footerValue.innerText(), /^0회/);
    await chart.getByRole('tab', { name: '클릭', exact: true }).click();
    assert.match(await heroValue.innerText(), /^16회/);
    await section.selectOption('pricing');
    assert.equal(await targets.locator('li').count(), 2);
    assert.match(await targets.locator('li').first().innerText(), /HYBRID 패키지\s+12회/);
    await device.selectOption('desktop');
    await section.waitFor();
    assert.equal(await section.inputValue(), 'all');
    await section.selectOption('why');
    assert.match(await targets.locator('li').innerText(), /미분류\s+6회/);

    await page.setViewportSize({ width: 390, height: 844 });
    await device.selectOption('mobile');
    await chart.getByRole('tab', { name: '이탈률' }).click();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    if (process.env.METRICS_PREVIEW === '1') {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: fileURLToPath(
          new URL('../.local/landing-metrics-period-mobile.png', import.meta.url),
        ),
        fullPage: true,
      });
    }
    await targets.getByRole('button', { name: /전체 .*개 보기/ }).click();
    assert.ok((await targets.locator('li').count()) > 6);
    await section.selectOption('before-after');
    await targets.getByText('기록된 클릭이 없습니다').waitFor();

    legacyOnly = true;
    await page.reload();
    await page.getByText('세션 비교 기준 없음').waitFor();
    await page.getByText('신규 집계', { exact: true }).waitFor();
    legacyOnly = false;
    data = { ...sample, sections: [], visits: [], clickTargets: [] };
    previousData = sample;
    await page.reload();
    await chart.getByRole('tab', { name: '도달' }).click();
    assert.match(await heroValue.innerText(), /0회\s+직전 240회/);
    assert.match(await targets.locator('li').first().innerText(), /0회\s+직전 42회/);
    previousData = undefined;
    await page.reload();
    await chart.getByText('기록된 섹션 방문이 없습니다').waitFor();
    await targets.getByText('기록된 클릭이 없습니다').waitFor();
    assert.equal(await page.getByText('변화 없음', { exact: true }).count(), 3);
    assert.match(await journey.innerText(), /결제 완료율\s*—/);
    await page.getByRole('heading', { name: '주문 이후 전환' }).waitFor();
  },
);
