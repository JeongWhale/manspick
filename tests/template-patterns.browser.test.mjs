// 템플릿의 조건 선택·제거·저장 재시도와 고객 선택이 공통 UI 교체 후에도 유지되는지 검사합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

test('template condition chips and customer selects preserve draft and save behavior', async () => {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
    new URL('../.local/playwright', import.meta.url),
  );
  const { chromium } = await import('playwright');
  const server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../', import.meta.url)),
    cacheDir: '.local/template-patterns-vite',
    plugins: [
      react(),
      {
        name: 'template-patterns-fixture',
        configureServer(vite) {
          vite.middlewares.use('/template-test', async (_request, response) => {
            response.setHeader('Content-Type', 'text/html');
            response.end(
              await vite.transformIndexHtml(
                '/template-test',
                '<div id="root"></div><script type="module" src="/template-fixture.js"></script>',
              ),
            );
          });
        },

        resolveId(id) {
          if (id === '/template-fixture.js') return '\0template-fixture';
        },

        load(id) {
          if (id === '\0template-fixture')
            return `import React from 'react';
          import { createRoot } from 'react-dom/client';
          import '@manspick/design-system/styles';
          import { Templates } from '/apps/frontend-admin-page/src/features/operations/templates.tsx';
          import { ShootMessages } from '/apps/frontend-admin-page/src/features/shoot-detail/messages.tsx';
          const role = new URLSearchParams(location.search).get('role') ?? 'admin';
          createRoot(document.getElementById('root')).render(location.search === '?messages'
            ? React.createElement(ShootMessages, { shoot: { id: 'demo', stage: 4 } })
            : React.createElement(Templates, { role }));`;
        },
      },
    ],
    resolve: { dedupe: ['react', 'react-dom'] },
    optimizeDeps: { include: ['react', 'react-dom/client'] },
    server: {
      host: '127.0.0.1',
      port: 0,
      hmr: false,
      watch: null,
    },
  });
  let browser;
  let releaseSave;
  try {
    await server.listen();
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    let template = {
      key: '06-preparation',
      title: '준비 안내',
      body: '안녕하세요 {고객명}',
      condition: '',
      active: true,
      auto: false,
      rules: { stages: [4], packageIds: ['legacy'], addonIds: [], roles: ['admin', 'staff'] },
    };
    const submissions = [];
    const details = [];
    let listRequests = 0;
    let failSave = true;
    await page.route('**/api/**', async (route) => {
      const { pathname: path, searchParams } = new URL(route.request().url());
      let data;
      if (path === '/api/templates/06-preparation') {
        const value = route.request().postDataJSON();
        submissions.push(value);
        await new Promise((resolve) => {
          releaseSave = resolve;
        });
        if (failSave) {
          await route.fulfill({
            status: 409,
            json: { error: { code: 'CONFLICT', message: '템플릿이 변경됐습니다.' } },
          });
          return;
        }
        template = value;
        data = {};
      } else if (path === '/api/templates') data = { items: [template] };
      else if (path === '/api/catalog')
        data = {
          packages: [
            { id: 'one', name: '원' },
            { id: 'hybrid', name: '하이브리드' },
          ],
          addons: [{ id: 'hair', name: '헤어' }],
        };
      else if (path === '/api/shoots') {
        listRequests++;
        const first = { id: 'first', customerName: '첫 고객', packageName: '원' };
        const second = { id: 'second', customerName: '둘째 고객', packageName: '하이브리드' };
        const third = { id: 'third', customerName: '셋째 고객', packageName: '원' };
        if (searchParams.has('q')) {
          assert.equal(searchParams.has('cursor'), false);
          data = {
            shoots: [first, second, third].filter((item) =>
              item.customerName.includes(searchParams.get('q')),
            ),
          };
        } else if (searchParams.get('cursor') === 'page-two') {
          data = { shoots: [third] };
        } else {
          data = { shoots: [first, second], nextCursor: 'page-two' };
        }
      } else if (path.startsWith('/api/shoots/')) {
        const id = path.split('/').at(-1);
        details.push(id);
        data = {
          id,
          customerName: id === 'first' ? '첫 고객' : '둘째 고객',
          packageName: '원',
          stage: 4,
          packageId: 'one',
          addons: [],
          startsAt: null,
          package: { outfits: 1 },
        };
      } else throw new Error(`Unexpected API: ${path}`);
      await route.fulfill({ json: { data } });
    });
    await page.goto(`${server.resolvedUrls.local[0]}template-test`, {
      waitUntil: 'commit',
      timeout: 120_000,
    });
    await page
      .getByRole('textbox', { name: '템플릿 제목', exact: true })
      .waitFor({ timeout: 120_000 });
    const picker = page.getByRole('button', { name: '패키지 조건 선택', exact: true });
    const dialog = page.getByRole('dialog', { name: '패키지 노출 조건', exact: true });
    const legacy = page.getByRole('button', { name: /패키지.*legacy.*제거/ });
    await legacy.waitFor();
    await picker.click();
    await dialog.getByRole('button', { name: '원', exact: true }).click();
    await dialog.getByRole('button', { name: '하이브리드', exact: true }).click();
    assert.equal(
      await dialog.getByRole('button', { name: '원', exact: true }).getAttribute('aria-pressed'),
      'true',
    );
    await dialog.getByRole('button', { name: '닫기', exact: true }).click();
    await legacy.click();
    assert.equal(await legacy.count(), 0);
    await page.getByRole('button', { name: /패키지.*원.*제거/ }).click();
    await picker.click();
    assert.equal(
      await dialog.getByRole('button', { name: '원', exact: true }).getAttribute('aria-pressed'),
      'false',
    );
    await dialog.getByRole('button', { name: '조건 없음으로 변경', exact: true }).click();
    assert.equal(
      await dialog
        .getByRole('button', { name: '하이브리드', exact: true })
        .getAttribute('aria-pressed'),
      'false',
    );
    await dialog.getByRole('button', { name: '원', exact: true }).click();
    await dialog.getByRole('button', { name: '닫기', exact: true }).click();
    const save = page.getByRole('button', { name: '변경 내용 저장', exact: true });
    const removal = page.getByRole('button', { name: /패키지.*원.*제거/ });
    await save.click();
    await page.waitForFunction(() => document.querySelector('[role="switch"]').disabled);
    assert.equal(await removal.isDisabled(), true);
    assert.deepEqual(submissions[0].rules, {
      stages: [4],
      packageIds: ['one'],
      addonIds: [],
      roles: ['admin', 'staff'],
    });
    releaseSave();
    await page.getByText('템플릿이 변경됐습니다.', { exact: false }).waitFor();
    assert.equal(await removal.isDisabled(), false);
    failSave = false;
    await save.click();
    await page.waitForFunction(() => document.querySelector('[role="switch"]').disabled);
    releaseSave();
    await page
      .getByText('템플릿을 저장했습니다. 외부 메시지는 발송하지 않았습니다.', { exact: true })
      .waitFor();
    assert.deepEqual(submissions[1].rules, submissions[0].rules);
    assert.equal(listRequests, 0);
    await page.getByRole('button', { name: '미리보기 고객 선택', exact: true }).click();
    const customerDialog = page.getByRole('dialog', { name: '미리보기 고객 선택', exact: true });
    await customerDialog.getByRole('combobox', { name: '고객', exact: true }).waitFor();
    await customerDialog.getByRole('button', { name: '닫기', exact: true }).click();
    assert.equal(listRequests, 1);
    const secondCustomer = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/shoots/second',
    );
    await page.locator('aside select').selectOption('second');
    await secondCustomer;
    await page.waitForFunction(() =>
      document.querySelector('aside').textContent.includes('둘째 고객'),
    );
    assert.equal(details.at(-1), 'second');
    await page.getByRole('button', { name: '미리보기 고객 선택', exact: true }).click();
    await customerDialog.getByRole('combobox', { name: '고객', exact: true }).selectOption('first');
    await customerDialog.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('aside select').inputValue(), 'first');
    await page.getByRole('button', { name: '미리보기 고객 선택', exact: true }).click();
    await customerDialog.getByRole('button', { name: '다음', exact: true }).click();
    await customerDialog.getByRole('option', { name: /셋째 고객/ }).waitFor({ state: 'attached' });
    assert.equal(await page.locator('aside select').inputValue(), 'first');
    await customerDialog.getByLabel('고객 이름 검색').fill('둘째');
    await customerDialog.getByRole('option', { name: /둘째 고객/ }).waitFor({ state: 'attached' });
    await customerDialog
      .getByRole('combobox', { name: '고객', exact: true })
      .selectOption('second');
    await customerDialog.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('aside select').inputValue(), 'second');
    assert.equal(listRequests, 3);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const layout = await page.evaluate(async () => {
        await document.fonts.ready;
        return { width: innerWidth, scrollWidth: document.documentElement.scrollWidth };
      });
      assert.equal(
        layout.scrollWidth <= layout.width,
        true,
        `template layout overflows at ${width}px`,
      );
      await picker.click();
      const bounds = await dialog.boundingBox();
      assert.equal(bounds.x >= 0 && bounds.x + bounds.width <= width, true);
      await dialog.getByRole('button', { name: '닫기', exact: true }).click();
    }
    for (const role of ['staff', 'director']) {
      await page.goto(`${server.resolvedUrls.local[0]}template-test?role=${role}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30_000,
      });
      const title = page.getByRole('textbox', { name: '템플릿 제목', exact: true });
      await title.waitFor();
      assert.ok(await title.isEditable());
      assert.ok(await page.getByRole('textbox', { name: '안내 본문' }).isEditable());
      await title.fill(role + ' 안내');
      assert.ok(await save.isEnabled());
      assert.ok(await picker.isEnabled());
      assert.ok(await page.getByRole('button', { name: '+ 템플릿 추가', exact: true }).isVisible());
    }
    let accepted = false;
    let manuallyConfirmed = false;
    const sendRequests = [];
    const body = '테스트 고객님, 촬영 장소를 확인해 주세요.';
    await page.route(/\/api\/shoots\/demo\/messages(?:\/|$)/, async (route) => {
      if (route.request().url().endsWith('/legacy/complete')) {
        manuallyConfirmed = true;
        return route.fulfill({
          json: { data: { id: 'demo-manual', state: 'manually_confirmed' } },
        });
      }
      if (route.request().url().endsWith('/manual-download/preview')) {
        const { variables } = route.request().postDataJSON();
        return route.fulfill({
          json: {
            data: {
              renderedBody: `고객님, 보정본을 확인해 주세요. ${variables.다운로드링크}`,
              previewToken: 'preview-of-download',
              sendUnavailableReason: null,
              missingVariables: [],
              recipient: { name: '테스트 고객', phoneMasked: '010-****-0000' },
            },
          },
        });
      }
      if (route.request().method() === 'POST') {
        assert.ok(route.request().url().endsWith('/approved/send'));
        sendRequests.push(route.request().postDataJSON());
        accepted = true;
        return route.fulfill({ json: { data: { id: 'demo-message', state: 'accepted' } } });
      }
      const available = {
        key: 'approved',
        title: '장소 안내',
        renderedBody: body,
        sent: accepted,
        condition: '촬영 전',
        deliveryState: accepted ? 'accepted' : null,
        sendUnavailableReason: null,
        previewToken: accepted ? null : 'preview-of-demo',
        manualVariables: [],
      };
      return route.fulfill({
        json: {
          data: {
            recipient: { name: '테스트 고객', phoneMasked: '010-****-0000' },
            templates: [
              available,
              {
                ...available,
                key: 'legacy',
                title: '기존 수동 안내',
                renderedBody: '설문 주소 {OS링크}',
                missingVariables: ['OS링크'],
                previewToken: null,
                sent: manuallyConfirmed,
                deliveryState: manuallyConfirmed ? 'manually_confirmed' : null,
              },
              {
                ...available,
                key: 'unapproved',
                title: '새 안내',
                sendUnavailableReason: '승인된 템플릿 ID를 연결해주세요.',
                previewToken: null,
              },
              {
                ...available,
                key: 'manual-download',
                title: '보정본 전달',
                manualVariables: ['다운로드링크'],
                previewToken: null,
              },
            ],
            items: accepted
              ? [
                  {
                    id: 'demo-message',
                    kind: 'kakao:approved',
                    body,
                    state: 'accepted',
                    sendAt: '2026-12-05T03:00:00Z',
                  },
                ]
              : [],
          },
        },
      });
    });
    await page.goto(`${server.resolvedUrls.local[0]}template-test?messages`);
    await page.getByRole('button', { name: '카카오톡 안내 보기' }).click();
    const messages = page.getByRole('dialog', { name: '고객 안내 메시지' });
    const selection = messages.getByLabel('보낼 안내');
    await selection.selectOption('legacy');
    await messages.getByText('설문 주소 {OS링크}').waitFor();
    await messages.getByRole('checkbox', { name: '카카오채널 발송 완료' }).click();
    await messages.getByText('카카오채널에서 직접 보낸 내역을 기록했습니다.').waitFor();
    assert.equal(manuallyConfirmed, true);
    await selection.selectOption('unapproved');
    const send = messages.getByRole('button', { name: '카카오 알림톡 발송' });
    assert.ok(await send.isDisabled());
    await messages.getByText('승인된 템플릿 ID를 연결해주세요.').waitFor();
    await selection.selectOption('manual-download');
    const field = messages.getByLabel('다운로드링크');
    const prepare = messages.getByRole('button', { name: '입력한 값으로 미리보기' });
    assert.ok(await prepare.isDisabled());
    await field.fill('https://example.com/customer-file');
    await prepare.click();
    await messages
      .getByText('고객님, 보정본을 확인해 주세요. https://example.com/customer-file')
      .waitFor();
    assert.ok(await send.isEnabled());
    await field.fill('https://example.com/next-file');
    assert.equal(await send.count(), 0);
    await selection.selectOption('approved');
    await messages.getByText('받는 고객 · 테스트 고객 · 010-****-0000').waitFor();
    await messages.getByText(body, { exact: true }).waitFor();
    assert.equal(sendRequests.length, 0);
    await send.click();
    await messages.getByText('솔라피가 알림톡 발송 요청을 접수했습니다.').waitFor();
    await messages.getByRole('heading', { name: '알림 기록' }).waitFor();
    assert.equal(await send.count(), 0);
    assert.equal(sendRequests.length, 1);
    assert.equal(sendRequests[0].previewToken, 'preview-of-demo');
  } finally {
    releaseSave?.();
    await browser?.close();
    await server.close();
  }
});
