// 원본 포팅의 실제 브라우저 동작을 로컬에서 확인합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const appUrl = process.env.LANDING_APP_URL;

test(
  '푸터 연락처와 사업자 정보 팝업을 모바일과 데스크톱에서 사용한다',
  { skip: !appUrl },
  async () => {
    process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
      new URL('../.local/playwright', import.meta.url),
    );
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ reducedMotion: 'reduce' });
      await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-motion-ready="true"]');
      const footer = page.getByRole('contentinfo');
      const trigger = footer.getByRole('button', { name: '사업자 정보' });
      const dialog = page.getByRole('dialog', { name: '사업자 정보' });
      const close = dialog.getByRole('button', { name: '닫기' });
      const phone = '010-4934-0093';
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        const phoneLink = footer.getByRole('link', { name: phone });
        assert.equal(await phoneLink.getAttribute('href'), 'tel:' + phone);
        for (const label of ['Service', 'Contact']) {
          const visibleLabel = footer.getByText(label, { exact: true }).filter({ visible: true });
          assert.equal(await visibleLabel.evaluate((el) => el.innerText), label.toUpperCase());
        }
        const initialOverflow = await page.evaluate(() => document.body.style.overflow);
        for (const dismissal of ['Escape', 'backdrop', 'button']) {
          await trigger.click();
          await dialog.waitFor();
          assert.equal(await dialog.locator('dt').count(), 7);
          assert.equal(await dialog.getByText('804-18-02180').isVisible(), true);
          assert.equal(
            await dialog.getByRole('link', { name: phone }).getAttribute('href'),
            'tel:' + phone,
          );
          assert.equal(await close.evaluate((el) => el === document.activeElement), true);
          assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden');
          await page.keyboard.press('Shift+Tab');
          assert.equal(
            await dialog.getByRole('link').evaluate((el) => el === document.activeElement),
            true,
          );
          if (dismissal === 'Escape') await page.keyboard.press('Escape');
          if (dismissal === 'backdrop') await page.mouse.click(5, 5);
          if (dismissal === 'button') await close.click();
          await dialog.waitFor({ state: 'hidden' });
          assert.equal(await page.evaluate(() => document.body.style.overflow), initialOverflow);
          assert.equal(await trigger.evaluate((el) => el === document.activeElement), true);
        }
      }
    } finally {
      await browser.close();
    }
  },
);

test('화면 높이에 맞춘 첫 화면과 모바일 보조 문구·섹션을 표시한다', { skip: !appUrl }, async () => {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
    new URL('../.local/playwright', import.meta.url),
  );
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ javaScriptEnabled: false, reducedMotion: 'reduce' });
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1440, height: 1000 },
      { width: 320, height: 568 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => document.fonts.ready);
      const hero = page.locator('#hero');
      const bounds = await hero.boundingBox();
      const content = await hero.locator(':scope > div').first().boundingBox();
      const cue = await hero.getByText('scroll', { exact: true }).locator('..').boundingBox();
      const [paddingTop, paddingBottom] = await hero.evaluate((element) => {
        const css = getComputedStyle(element);
        return [parseFloat(css.paddingTop), parseFloat(css.paddingBottom)];
      });
      const spaceAbove = content.y - bounds.y - paddingTop;
      const spaceBelow = bounds.y + bounds.height - paddingBottom - content.y - content.height;
      assert.ok(bounds.height >= viewport.height - 1, `${viewport.width}px hero height`);
      assert.ok(Math.abs(spaceAbove - spaceBelow) < 2, `${viewport.width}px centered content`);
      assert.ok(
        cue.y >= content.y + content.height,
        `${viewport.width}px scroll cue overlaps copy`,
      );
      assert.ok(
        Math.abs(cue.x + cue.width / 2 - viewport.width / 2) < 2,
        `${viewport.width}px scroll cue alignment`,
      );
      if (viewport.height >= 844) {
        assert.ok(
          cue.y + cue.height <= viewport.height,
          `${viewport.width}px scroll cue below fold`,
        );
      }
      if (viewport.width === 390) {
        for (const selector of ['#hero .truncate', '#hero .text-left p', '#hero + section p']) {
          const size = await page
            .locator(selector)
            .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
          assert.ok(size >= 12, `${selector} rendered at ${size}px`);
        }
        assert.equal(
          await hero.locator('.text-left p').evaluate((el) => getComputedStyle(el).color),
          'rgb(133, 133, 142)',
        );
        for (const id of ['before-after', 'how', 'reviews', 'pricing']) {
          const band = await page.locator('#' + id).evaluate((section) => {
            const css = getComputedStyle(section);
            return [
              css.backgroundColor,
              css.borderTopWidth,
              css.borderBottomWidth,
              css.paddingBlockStart,
            ];
          });
          assert.notEqual(band[0], 'rgba(0, 0, 0, 0)', id);
          assert.deepEqual(band.slice(1), ['1px', '1px', '64px'], id);
        }
      }
    }
  } finally {
    await browser.close();
  }
});

test('후기 두 줄의 원본과 애니메이션용 복사본을 구분한다', { skip: !appUrl }, async () => {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
    new URL('../.local/playwright', import.meta.url),
  );
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
    for (const track of ['.marquee-track', '.marquee-track-reverse']) {
      const cards = await page.locator(`#reviews ${track} > .glass`).evaluateAll((elements) =>
        elements.map((card) => {
          const image = card.querySelector('img');
          return {
            paragraphs: [...card.querySelectorAll('p')].map((p) => p.textContent.trim()),
            image: image.dataset.sourceImage,
            alt: image.alt,
            stars: card.querySelectorAll('[data-icon="solar/star-bold"]').length,
            hidden: card.getAttribute('aria-hidden'),
          };
        }),
      );
      assert.equal(cards.length, 10);
      assert.equal(new Set(cards.slice(0, 5).map((card) => card.paragraphs[1])).size, 5);
      for (const [index, original] of cards.slice(0, 5).entries()) {
        assert.equal(original.stars, 5);
        assert.equal(original.hidden, null);
        assert.equal(original.alt, track === '.marquee-track' ? original.paragraphs[1] : '');
        assert.deepEqual(cards[index + 5], { ...original, alt: '', hidden: 'true' });
      }
    }
  } finally {
    await browser.close();
  }
});

test('JavaScript 없이 FAQ 10개를 모두 펼쳐 읽을 수 있다', { skip: !appUrl }, async () => {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
    new URL('../.local/playwright', import.meta.url),
  );
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    assert.equal((await page.goto(appUrl)).status(), 200);
    assert.equal(await page.locator('#faq-toggle').isVisible(), false);
    const questions = page.locator('#faq details');
    assert.equal(await questions.count(), 10);
    for (const question of await questions.all()) {
      await question.locator('summary').click();
      assert.equal(await question.locator('p').isVisible(), true);
      assert.ok((await question.locator('p').innerText()).trim().length > 0);
    }
  } finally {
    await browser.close();
  }
});

test(
  '원본 홈페이지의 SSR·애니메이션·갤러리·상담·반응형 흐름',
  { skip: !appUrl, timeout: 240000 },
  async () => {
    process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
      new URL('../.local/playwright', import.meta.url),
    );
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    const results = [];
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-motion-ready="true"]');
      const glow = page.locator('#cursor-glow');
      assert.equal(await glow.evaluate((element) => getComputedStyle(element).opacity), '0');
      assert.equal(await glow.getAttribute('aria-hidden'), 'true');
      await page.mouse.move(420, 360);
      await page.waitForFunction(
        () => getComputedStyle(document.querySelector('#cursor-glow')).opacity === '1',
      );
      assert.deepEqual(
        await glow.evaluate((element) => {
          const css = getComputedStyle(element);
          return [css.backgroundImage, css.pointerEvents, css.transitionDuration];
        }),
        [
          'radial-gradient(350px at 420px 360px, rgba(45, 118, 246, 0.12), rgba(0, 0, 0, 0) 55%)',
          'none',
          '0.3s',
        ],
      );
      await page.mouse.move(720, 500);
      await page.waitForFunction(() => {
        const style = document.querySelector('#cursor-glow').style;
        return (
          style.getPropertyValue('--gx') === '720px' && style.getPropertyValue('--gy') === '500px'
        );
      });
      await page.mouse.move(-10, -10);
      await page.waitForFunction(
        () => getComputedStyle(document.querySelector('#cursor-glow')).opacity === '0',
      );
      results.push('source cursor gradient, movement, fade and click-through');
      for (const selector of ['#main-nav', '#sticky-cta > div', '#live-viewers-badge']) {
        assert.equal(
          await page
            .locator(selector)
            .evaluate((element) => getComputedStyle(element).backdropFilter),
          'blur(24px)',
          selector + ' must retain the source glass effect after CSS minification',
        );
      }
      await page.locator('#why').scrollIntoViewIfNeeded();
      await page.waitForSelector('#analysisChart[data-ready="true"]', { timeout: 20000 });
      assert.match(
        await page.evaluate(
          () =>
            window.Chart.getChart(document.querySelector('#analysisChart')).options.scales.r
              .pointLabels.font.family,
        ),
        /Manspick Landing Sans/,
      );
      await page.locator('.selfcheck-chip').nth(1).click();
      assert.match(
        await page.locator('#selfcheck-solution').innerText(),
        /의상 피드백부터 코디 제안/,
      );
      assert.equal(
        await page.locator('.selfcheck-chip').nth(1).getAttribute('aria-pressed'),
        'true',
      );
      assert.deepEqual(
        await page.evaluate(
          () =>
            window.Chart.getChart(document.querySelector('#analysisChart')).data.datasets[0].data,
        ),
        [60, 55, 62, 32, 48, 28],
      );
      results.push('radar + concern');
      assert.equal(await page.locator('#faq-more').isVisible(), false);
      assert.equal(await page.locator('#faq-toggle').getAttribute('aria-expanded'), 'false');
      await page.locator('#faq-toggle').click();
      assert.equal(await page.locator('#faq-more').isVisible(), true);
      assert.equal(await page.locator('#faq-toggle').getAttribute('aria-expanded'), 'true');
      assert.equal(await page.locator('#faq-toggle-text').innerText(), '접기');
      await page.locator('#faq-toggle').click();
      assert.equal(await page.locator('#faq-more').isVisible(), false);
      results.push('FAQ expand/collapse');
      await page.locator('.team-card[data-team="influencer"]').click();
      await page.locator('#team-modal-grid img').nth(8).waitFor({ state: 'attached' });
      assert.equal(await page.locator('#team-modal').isVisible(), true);
      assert.equal(await page.locator('#team-modal-grid img').count(), 9);
      await page
        .locator('#team-modal-grid img')
        .evaluateAll(async (images) => Promise.all(images.map((image) => image.decode())));
      assert.equal(
        await page.locator('#team-modal-grid img').nth(6).getAttribute('data-source-image'),
        'team-influencer-7.JPG',
      );
      assert.match(
        await page.locator('#team-modal-grid img').nth(6).getAttribute('src'),
        /\.webp$/,
      );
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#team-modal').isVisible(), false);
      assert.equal(await page.evaluate(() => document.body.style.overflow), '');
      results.push('team gallery, images, close, scroll restore');
      await page.locator('#open-leadmodal-cta').click();
      await page.waitForSelector('#lead-modal:not(.hidden)');
      assert.equal(await page.locator('#lead-submit-btn').isDisabled(), true);
      await page.locator('#lead-name').fill('테스트');
      await page.locator('#lead-phone').fill('01012345678');
      assert.equal(await page.locator('#lead-phone').inputValue(), '010-1234-5678');
      await page.locator('#privacy-agree').check();
      assert.equal(await page.locator('#lead-submit-btn').isEnabled(), true);
      let posted;
      await context.route('https://docs.google.com/forms/**', async (route) => {
        posted = { method: route.request().method(), data: route.request().postData() };
        await route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: '<title>Intercepted local test</title><p>Submission blocked by test.</p>',
        });
      });
      const popupPromise = context.waitForEvent('page');
      await page.locator('#lead-submit-btn').click();
      const popup = await popupPromise;
      await popup.waitForLoadState('domcontentloaded');
      assert.equal(posted.method, 'POST');
      assert.match(posted.data, /entry\.779413363=/);
      assert.equal(await page.locator('#lead-thankyou').isVisible(), true);
      assert.match(await page.locator('#lead-thankyou').innerText(), /접수 결과/);
      await popup.close();
      await page.keyboard.press('Escape');
      results.push('consent, phone, Google POST intercepted (never sent)');
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      const header = page.locator('#main-nav');
      assert.equal(await header.locator('nav[aria-label="페이지 안 이동"]').isVisible(), false);
      assert.equal(await header.getByRole('link', { name: '로그인' }).isVisible(), true);
      assert.equal(
        await header.getByRole('link', { name: '프로필 촬영' }).getAttribute('aria-current'),
        'page',
      );
      assert.equal(
        await header.getByRole('link', { name: '촬영 예약' }).getAttribute('href'),
        '/recommend',
      );
      results.push('mobile header account actions and tabs');
      await page.locator('#why').scrollIntoViewIfNeeded();
      await page.waitForTimeout(650);
      assert.equal(await page.locator('#sticky-cta').getAttribute('aria-hidden'), 'false');
      await page.locator('#cta').scrollIntoViewIfNeeded();
      await page.waitForTimeout(650);
      assert.equal(await page.locator('#sticky-cta').getAttribute('aria-hidden'), 'true');
      results.push('sticky visibility');
      assert.deepEqual(errors, []);
      const reduced = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: 'reduce',
      });
      const reducedPage = await reduced.newPage();
      await reducedPage.goto(appUrl, { waitUntil: 'domcontentloaded' });
      await reducedPage.waitForSelector('[data-motion-ready="true"]');
      await reducedPage.mouse.move(200, 300);
      assert.equal(
        await reducedPage
          .locator('#cursor-glow')
          .evaluate((element) => getComputedStyle(element).opacity),
        '0',
      );
      const touch = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      });
      const touchPage = await touch.newPage();
      await touchPage.goto(appUrl, { waitUntil: 'domcontentloaded' });
      await touchPage.waitForSelector('[data-motion-ready="true"]');
      await touchPage.touchscreen.tap(200, 300);
      assert.equal(
        await touchPage
          .locator('#cursor-glow')
          .evaluate((element) => getComputedStyle(element).opacity),
        '0',
      );
      await touch.close();
      results.push('cursor hidden for reduced motion and touch');
      const hiddenReveals = await reducedPage
        .locator('.reveal')
        .evaluateAll(
          (elements) =>
            elements.filter((element) => getComputedStyle(element).opacity === '0').length,
        );
      assert.equal(hiddenReveals, 0);
      const count = reducedPage.locator('.count-up').first();
      assert.equal(await count.textContent(), '1,127');
      await count.scrollIntoViewIfNeeded();
      await reducedPage.waitForFunction(
        () => document.querySelector('.count-up').innerText === '1,127',
      );
      assert.equal(await count.innerText(), '1,127');
      results.push('reduced motion retains readable content and final counts');
      for (const width of [320, 390, 768, 1440]) {
        await reducedPage.setViewportSize({ width, height: 900 });
        assert.equal(
          await reducedPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
          width + 'px overflow',
        );
      }
      assert.equal(
        (await reducedPage.locator('meta[name=robots]').getAttribute('content'))
          .split(/,\s*/)
          .includes('noindex'),
        process.env.LANDING_INDEXABLE !== 'true',
      );
      assert.equal(await reducedPage.locator('h1').count(), 1);
      assert.match(await reducedPage.title(), /맨즈픽 MANSPICK/);
      assert.equal(await reducedPage.locator('#before-after .ba-tag').count(), 6);
      assert.equal(await reducedPage.locator('#before-after img').count(), 12);
      assert.equal(await reducedPage.locator('#faq details').count(), 10);
      assert.match(await reducedPage.locator('#pricing').textContent(), /85,000/);
      await reducedPage.locator('img').evaluateAll(async (images) => {
        images.forEach((image) => {
          image.loading = 'eager';
        });
        await Promise.all(
          images.filter((image) => image.getAttribute('src')).map((image) => image.decode()),
        );
      });
      for (const [oldPath, newPath] of [
        ['index.html', '/'],
        ['recommend.html?pkg=hybrid', '/recommend?pkg=hybrid'],
        ['terms.html', '/terms'],
        ['privacy.html', '/privacy'],
      ]) {
        const response = await context.request.get(appUrl + '/' + oldPath, { maxRedirects: 0 });
        assert.equal(response.status(), 308);
        const location = new URL(response.headers().location, appUrl);
        assert.equal(location.pathname + location.search, newPath);
      }
      assert.match(await (await context.request.get(appUrl + '/robots.txt')).text(), /Allow: \/\s/);
      assert.equal((await context.request.get(appUrl + '/api/admin/shoots')).status(), 403);
      for (const path of [
        '/terms',
        '/privacy',
        '/legal',
        '/images/og-smartstore-11725751378-wide.jpg',
        '/favicon.ico',
      ]) {
        assert.equal((await context.request.get(appUrl + path)).status(), 200, path);
      }
      const noJs = await browser.newContext({ javaScriptEnabled: false });
      const staticPage = await noJs.newPage();
      assert.equal((await staticPage.goto(appUrl)).status(), 200);
      assert.ok(await staticPage.locator('h1').isVisible());
      assert.equal(await staticPage.locator('#pricing a[href^="/recommend?pkg="]').count(), 3);
      assert.equal(
        await staticPage
          .locator('#hero h1')
          .evaluate((element) => getComputedStyle(element).opacity),
        '1',
      );
      await noJs.close();
      await reduced.close();
      await context.close();
      console.log(JSON.stringify({ passed: results, pageErrors: errors }));
    } finally {
      await browser.close();
    }
  },
);
