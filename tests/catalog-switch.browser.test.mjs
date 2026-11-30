// 상품·운영 설정과 직원 관리에서 저장·오류 복구·키보드 조작을 검사합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

test('catalog and settings patterns preserve save, busy, selection and keyboard behavior', async () => {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(
    new URL('../.local/playwright', import.meta.url),
  );
  const { chromium } = await import('playwright');
  const server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../', import.meta.url)),
    cacheDir: '.local/catalog-switch-vite',
    plugins: [
      react(),
      {
        name: 'catalog-switch-fixture',
        configureServer(vite) {
          vite.middlewares.use('/switch-test', async (_request, response) => {
            response.setHeader('Content-Type', 'text/html');
            response.end(
              await vite.transformIndexHtml(
                '/switch-test',
                '<div id="root"></div><script type="module" src="/switch-fixture.js"></script>',
              ),
            );
          });
        },

        resolveId(id) {
          if (id === '/switch-fixture.js') return '\0switch-fixture';
        },

        load(id) {
          if (id === '\0switch-fixture')
            return `import React from 'react';
              import { createRoot } from 'react-dom/client';
              import '@manspick/design-system/styles';
              import { Packages } from '/apps/frontend-admin-page/src/features/operations/packages.tsx';
              import { Settings } from '/apps/frontend-admin-page/src/features/operations/settings.tsx';
              function SettingsFixture() {
                const [view, onNavigate] = React.useState('settings');
                return React.createElement(Settings, { actorId: 'd1', role: 'director', view, onNavigate });
              }
              createRoot(document.getElementById('root')).render(
                new URLSearchParams(location.search).has('settings')
                  ? React.createElement(SettingsFixture)
                  : React.createElement(Packages));`;
        },
      },
    ],
    resolve: { dedupe: ['react', 'react-dom'] },
    optimizeDeps: {
      entries: [],
      include: [
        'react',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        '@manspick/design-system/components',
        '@manspick/design-system/icons',
        '@manspick/design-system/patterns',
      ],
    },
    server: {
      host: '127.0.0.1',
      port: 0,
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
    const data = {
      packages: [
        {
          id: 'one',
          name: '원',
          price: 95000,
          originalPrice: 120000,
          outfits: 1,
          duration: 60,
          description: '촬영',
          active: true,
        },
      ],
      addons: [
        { id: 'hair', name: '헤어', price: 70000, maxQuantity: 1, description: '', active: true },
      ],
      staff: [
        { id: 'd1', name: '디렉터 A', role: 'director', active: true },
        { id: 'd2', name: '디렉터 B', role: 'director', active: true },
        { id: 'r1', name: '운영 직원 A', role: 'staff', active: true },
      ],
      directorSkills: [],
      policy: {
        holdHours: 24,
        holdCutoffHours: 2,
        bookingHorizonWeeks: 8,
        slotTimes: ['11:00', '13:00', '15:00', '17:00'],
        surveyLeadDays: 3,
        outfitLeadDays: 2,
      },
      paymentInstructions: {
        bankName: '테스트은행',
        accountNumber: '123',
        accountHolder: '운영자',
        kakaoUrl: '',
      },
      neighborhoods: [],
      preparationGuides: [],
    };
    const submissions = [];
    let failSave = false;
    const staff = data.staff.map((account) => ({
      ...account,
      email: `${account.id}@example.test`,
      version: 0,
    }));
    const staffSubmissions = [];
    await page.route('**/api/staff', async (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { data: staff } });
      const body = route.request().postDataJSON();
      staffSubmissions.push(body);
      if (staffSubmissions.length === 1)
        return route.fulfill({
          status: 409,
          json: { error: { code: 'CONFLICT', message: '이미 등록된 이메일입니다.' } },
        });
      const { name, email, role, username } = body;
      const account = {
        name,
        email,
        role,
        username,
        isCeo: false,
        id: 'new-staff',
        active: true,
        version: 0,
      };
      staff.push(account);
      await route.fulfill({ status: 201, json: { data: account } });
    });
    await page.route('**/api/staff/r1**', async (route) => {
      const account = staff.find(({ id }) => id === 'r1');
      const body = route.request().postDataJSON();
      staffSubmissions.push(body);
      if (body.version !== account.version)
        return route.fulfill({
          status: 409,
          json: { error: { code: 'CONFLICT', message: '계정이 이미 변경됐습니다.' } },
        });
      Object.assign(account, body, { version: account.version + 1 });
      await route.fulfill({ json: { data: account } });
    });
    await page.route(/\/api\/settings\/(catalog|operations|staffing)$/, async (route) => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON();
        submissions.push(body);
        await new Promise((resolve) => {
          releaseSave = resolve;
        });
        if (failSave) {
          await route.fulfill({
            status: 409,
            json: { error: { code: 'CONFLICT', message: '설정이 변경됐습니다.' } },
          });
          return;
        }
        if (body.type === 'package_items')
          data.packageItems = body.items.map((item) => ({ ...item, packageId: body.packageId }));
        else if (body.type === 'director_skills') {
          data.directorPackageSkills = body.packageIds.map((packageId) => ({
            directorId: body.directorId,
            packageId,
          }));
          data.directorSkills = body.addonIds.map((addonId) => ({
            directorId: body.directorId,
            addonId,
          }));
        } else if (body.type === 'payment_instructions') data.paymentInstructions = body.value;
        else data[body.type === 'package' ? 'packages' : 'addons'][0] = body.value;
      }
      await route.fulfill({ json: { data } });
    });
    await page.goto(`${server.resolvedUrls.local[0]}switch-test`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    const pack = page.getByRole('switch', { name: '원 판매 노출', exact: true });
    const addon = page.getByRole('switch', { name: '헤어 판매 노출', exact: true });
    await pack.waitFor({ timeout: 60000 });
    assert.equal(await pack.isChecked(), true);
    await pack.click();
    await page.waitForFunction(() => document.querySelector('[role="switch"]').disabled);
    assert.equal(await addon.isDisabled(), true);
    assert.equal(submissions[0].type, 'package');
    assert.equal(submissions[0].value.active, false);
    releaseSave();
    await page.getByText('변경 내용을 저장했습니다.', { exact: true }).waitFor();
    assert.equal(await pack.isChecked(), false);
    assert.equal(await pack.isDisabled(), false);

    failSave = true;
    await addon.click();
    await page.waitForFunction(() => document.querySelector('[role="switch"]').disabled);
    assert.equal(submissions[1].type, 'addon');
    assert.equal(submissions[1].value.active, false);
    releaseSave();
    await page.getByText('설정이 변경됐습니다.', { exact: false }).waitFor();
    assert.equal(await addon.isChecked(), true);
    assert.equal(await addon.isDisabled(), false);
    failSave = false;
    await addon.click();
    await page.waitForFunction(() => document.querySelector('[role="switch"]').disabled);
    releaseSave();
    await page.getByText('변경 내용을 저장했습니다.', { exact: true }).waitFor();
    assert.equal(await addon.isChecked(), false);
    assert.equal(submissions.length, 3);
    await page.getByRole('button', { name: '포함 구성 · 설명 편집', exact: true }).click();
    const draftSwitch = page.getByRole('switch', { name: '고객에게 노출', exact: true });
    const dimensions = await draftSwitch.boundingBox();
    assert.equal(dimensions.width, 36);
    assert.equal(dimensions.height, 20);
    await draftSwitch.click();
    assert.equal(await draftSwitch.isChecked(), true);
    assert.equal(submissions.length, 3);
    await page.getByRole('button', { name: '닫기', exact: true }).click();
    await page.getByRole('tab', { name: '디렉터 배정 기준', exact: true }).click();
    const director = page.getByRole('combobox', { name: '디렉터', exact: true });
    await director.selectOption('d2');
    assert.equal(await director.inputValue(), 'd2');
    await page.getByRole('tab', { name: '패키지 구성', exact: true }).click();
    const itemType = page.getByRole('combobox', { name: '헤어', exact: true });
    await itemType.selectOption('included');
    const quantity = page.getByRole('spinbutton', { name: '헤어 포함 수량' });
    await quantity.fill('2');
    await page.getByRole('button', { name: '패키지 구성 저장' }).click();
    await page.waitForFunction(() => document.querySelector('select').disabled);
    assert.equal(await quantity.isDisabled(), true);
    assert.deepEqual(submissions[3], {
      type: 'package_items',
      packageId: 'one',
      items: [{ itemId: 'hair', inclusionType: 'included', quantity: 2 }],
    });
    releaseSave();
    await page.getByText('변경 내용을 저장했습니다.', { exact: true }).waitFor();
    assert.equal(await quantity.inputValue(), '2');
    await page.getByRole('tab', { name: '디렉터 배정 기준', exact: true }).click();
    const rulesTab = page.getByRole('tab', { name: '디렉터 배정 기준', exact: true });
    const normalizationTab = page.getByRole('tab', { name: '표기 정규화', exact: true });
    assert.equal(await page.getByRole('tabpanel').count(), 1);
    assert.equal(
      await page.getByRole('tabpanel').getAttribute('aria-labelledby'),
      await rulesTab.getAttribute('id'),
    );
    await rulesTab.focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(
      await normalizationTab.evaluate((element) => element === document.activeElement),
      true,
    );
    assert.equal(await rulesTab.getAttribute('aria-selected'), 'true');
    await page.keyboard.press('Enter');
    assert.equal(await normalizationTab.getAttribute('aria-selected'), 'true');
    await page.getByRole('button', { name: '원 표기 편집', exact: true }).click();
    const editor = page.getByRole('dialog', { name: '패키지 편집', exact: true });
    assert.equal(
      await editor.getByRole('textbox', { name: '상품 ID', exact: true }).inputValue(),
      'one',
    );
    await editor.getByRole('combobox', { name: '기본 난이도', exact: true }).selectOption('high');
    await editor.getByRole('button', { name: '닫기', exact: true }).click();
    assert.equal(submissions.length, 4);
    await rulesTab.click();
    await page.getByRole('tab', { name: '패키지 구성', exact: true }).click();
    assert.equal(await quantity.inputValue(), '2');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
    );

    await page.goto(`${server.resolvedUrls.local[0]}switch-test?settings`, {
      waitUntil: 'domcontentloaded',
    });
    const sections = page.getByRole('tablist', { name: '운영 설정 메뉴' });
    const section = (label) => sections.getByRole('tab', { name: label, exact: true });
    await section('기본 설정').waitFor();
    assert.equal(await section('기본 설정').getAttribute('aria-selected'), 'true');
    await section('상품 관리').click();
    await page.getByRole('heading', { name: '패키지 · 옵션 관리', exact: true }).waitFor();
    await page.route('**/api/templates', (route) =>
      route.fulfill({ json: { data: { items: [] } } }),
    );
    await page.route('**/api/catalog', (route) => route.fulfill({ json: { data } }));
    await section('안내 템플릿').click();
    await page.getByRole('heading', { name: '안내 템플릿', exact: true }).waitFor();
    await section('직원 관리').click();
    await page
      .getByRole('tabpanel', { name: '직원 관리' })
      .getByText('디렉터 A', { exact: true })
      .waitFor();
    assert.equal(await page.getByRole('button', { name: '디렉터 A 편집', exact: true }).count(), 0);
    await page.getByRole('button', { name: '직원 추가', exact: true }).click();
    const create = page.getByRole('dialog', { name: '직원 계정 등록', exact: true });
    assert.deepEqual(
      await create.getByRole('combobox', { name: '역할' }).locator('option').allTextContents(),
      ['운영 직원', '디렉터'],
    );
    await create.getByRole('textbox', { name: '이름', exact: true }).fill('신규 직원');
    await create.getByLabel('로그인 아이디').fill('new-staff');
    await create.getByLabel('초기 비밀번호').fill('test-password');
    const email = create.getByRole('textbox', { name: '회사 이메일', exact: true });
    await email.fill('duplicate@example.test');
    await create.getByRole('button', { name: '계정 저장', exact: true }).click();
    await create.getByRole('alert').getByText('이미 등록된 이메일입니다.').waitFor();
    assert.equal(await email.inputValue(), 'duplicate@example.test');
    await email.fill('new@example.test');
    await create.getByRole('button', { name: '계정 저장', exact: true }).click();
    await page.getByRole('listitem').getByText('신규 직원', { exact: true }).waitFor();
    assert.deepEqual(staffSubmissions[1], {
      name: '신규 직원',
      email: 'new@example.test',
      username: 'new-staff',
      password: 'test-password',
      role: 'staff',
    });

    const edit = page.getByRole('dialog', { name: '직원 계정 편집', exact: true });
    const editAccount = page.getByRole('button', { name: '운영 직원 A 편집', exact: true });
    await editAccount.click();
    staff.find(({ id }) => id === 'r1').version++;
    await edit.getByRole('switch', { name: '계정 활성', exact: true }).click();
    await edit.getByRole('button', { name: '계정 저장', exact: true }).click();
    await edit.getByRole('alert').getByText('계정이 이미 변경됐습니다.').waitFor();
    assert.equal(
      await edit.getByRole('switch', { name: '계정 활성', exact: true }).isChecked(),
      false,
    );
    await edit.getByRole('button', { name: '최신 상태 불러오기', exact: true }).click();
    await editAccount.click();
    await edit.getByRole('combobox', { name: '역할', exact: true }).selectOption('director');
    await edit.getByRole('switch', { name: '계정 활성', exact: true }).click();
    await edit.getByRole('button', { name: '계정 저장', exact: true }).click();
    const staffRow = page.getByRole('listitem').filter({ hasText: '운영 직원 A' });
    await staffRow.getByText('디렉터 · 비활성', { exact: true }).waitFor();
    assert.deepEqual(staffSubmissions[3], { role: 'director', active: false, version: 1 });

    await staffRow.getByRole('button', { name: '운영 직원 A 모든 세션 종료', exact: true }).click();
    assert.equal(staffSubmissions.length, 4);
    await page
      .getByRole('dialog', { name: '모든 세션 종료', exact: true })
      .getByRole('button', { name: '모든 세션 종료', exact: true })
      .click();
    await page.getByText('이 계정의 모든 로그인 세션을 종료했습니다.', { exact: true }).waitFor();
    assert.deepEqual(staffSubmissions[4], { version: 2 });
    await section('기본 설정').click();
    await page.getByRole('tab', { name: '계좌', exact: true }).click();
    const paymentCard = page
      .getByRole('tabpanel', { name: '계좌', exact: true })
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: '입금 · 결제', exact: true }) });
    await paymentCard.getByRole('button', { name: '편집', exact: true }).click();
    await page.getByRole('button', { name: '입금 계좌 편집', exact: true }).click();
    const bankDialog = page.getByRole('dialog', { name: '입금 계좌 편집', exact: true });
    await bankDialog.getByRole('textbox', { name: '은행', exact: true }).fill('변경은행');
    await bankDialog.getByRole('button', { name: '계좌 저장', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('button[aria-busy="true"]'));
    assert.equal(submissions[4].type, 'payment_instructions');
    assert.equal(submissions[4].value.bankName, '변경은행');
    releaseSave();
    await page.getByText('변경 내용을 저장했습니다.', { exact: true }).waitFor();
    assert.equal(
      await page.getByRole('dialog', { name: '입금 계좌 편집', exact: true }).count(),
      0,
    );
    assert.match(await paymentCard.innerText(), /변경은행/);
    data.packages[0].active = true;
    data.addons[0].active = true;
    await page.goto(`${server.resolvedUrls.local[0]}switch-test`, {
      waitUntil: 'domcontentloaded',
    });
    await page.getByRole('tab', { name: '디렉터 배정 기준' }).click();
    await director.selectOption('d2');
    const packageSkill = page.getByRole('button', { name: '원', exact: true });
    await packageSkill.click();
    await page.getByRole('button', { name: '헤어', exact: true }).click();
    await page.getByRole('button', { name: '담당 자격 저장' }).click();
    await page.waitForFunction(() => document.querySelector('button[aria-busy="true"]'));
    assert.deepEqual(submissions.at(-1), {
      type: 'director_skills',
      directorId: 'd2',
      packageIds: ['one'],
      addonIds: ['hair'],
    });
    releaseSave();
    await page.getByText('변경 내용을 저장했습니다.', { exact: true }).waitFor();
    await director.selectOption('d1');
    assert.equal(await packageSkill.getAttribute('aria-pressed'), 'false');
    await director.selectOption('d2');
    assert.equal(await packageSkill.getAttribute('aria-pressed'), 'true');
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
    );
  } finally {
    releaseSave?.();
    await browser?.close();
    await server.close();
  }
});
