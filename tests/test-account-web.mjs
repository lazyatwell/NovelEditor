import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { fixture } from './sync-service.mjs';
import { randomId } from '../lib/sync-api.ts';

const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href : 'playwright'
);
const service = await fixture();
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_BROWSER_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_BROWSER_EXECUTABLE }
      : {}),
  });
  const context = await browser.newContext({ viewport: { width: 1200, height: 850 } });
  const page = await context.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text());
  });
  await page.goto(service.origin);
  await page.waitForFunction(
    () =>
      !document.getElementById('status') || document.getElementById('status')?.hidden ||
      document.getElementById('status')?.textContent.includes('无法启动'),
  );
  const state = await page.locator('body').innerText();
  assert.ok(!state.includes('无法启动'), state + ' ' + errors.join(' '));
  const account = page.getByText('账号', { exact: true });
  try {
    await account.waitFor({ timeout: 12000 });
  } catch (e) {
    console.error(
      'rendered',
      state.slice(0, 200),
      await page
        .locator('#app')
        .innerHTML()
        .then((s) => s.slice(0, 420)),
      errors,
    );
    throw e;
  }
  const cloudTitle = '云端同步样稿';
  await page.getByPlaceholder('作品名称').fill(cloudTitle);
  const themeButton = page.getByRole('combobox', { name: '主题', exact: true });
  await themeButton.click();
  await page.getByRole('option', { name: '专业效率', exact: true }).click();
  await account.click();
  assert.equal(await page.getByText('重设密码', { exact: true }).count(), 0);
  const loginPassword = page.getByPlaceholder('密码', { exact: true });
  await loginPassword.waitFor();
  assert.equal(await loginPassword.getAttribute('type'), 'password');
  assert.equal(await loginPassword.getAttribute('maxlength'), '50');
  await loginPassword.fill('a'.repeat(51));
  assert.equal((await loginPassword.inputValue()).length, 50);
  const toggle = (label) => page.locator('[aria-label="' + label + '"]').first();
  await toggle('显示密码').click();
  assert.equal(await loginPassword.getAttribute('type'), 'text');
  assert.equal((await loginPassword.inputValue()).length, 50);
  await toggle('隐藏密码').click();
  assert.equal(await loginPassword.getAttribute('type'), 'password');
  await page.getByText('邀请码开户', { exact: true }).click();
  for (const placeholder of ['用户名', '密码（至少 10 字节）', '一次性邀请码']) {
    assert.equal(await page.getByPlaceholder(placeholder).getAttribute('maxlength'), '50');
  }
  const user = '测试作者'.repeat(12) + '甲乙',
    password = 'fixture-' + randomId();
  await page.getByPlaceholder('用户名').fill(user);
  await page.getByPlaceholder('密码（至少 10 字节）').fill(password);
  await page.getByPlaceholder('一次性邀请码').fill(service.cli('invite'));
  await page.getByText('创建账号', { exact: true }).click();
  try {
    await page.getByText('选择本机作品', { exact: true }).waitFor({ timeout: 15000 });
  } catch (e) {
    console.error('registration result', await page.locator('body').innerText(), errors);
    throw e;
  }
  await page.getByText('选择本机作品', { exact: true }).click();
  await page.getByText(cloudTitle, { exact: true }).last().click();
  await page.getByText('加入所选内容', { exact: true }).click();
  await page.getByText('同步云端', { exact: true }).click();
  await page
    .getByText(/^已同步 ·/)
    .last()
    .waitFor();
  await page.getByText('查看登录设备', { exact: true }).click();
  await page.getByText('Web · 当前设备', { exact: true }).waitFor();
  const sync = page.getByRole('button', { name: '同步云端', exact: true });
  const progress = page.getByText('正在同步', { exact: true });
  const spinner = page.getByTestId('sync-spinner');
  const checkSync = async theme => {
    const url = '**/v1/sync/changes?*';
    const gate = Promise.withResolvers();
    await page.route(url, async route => { await gate.promise; await route.continue(); }, { times: 1 });
    try {
      await sync.hover();
      await Promise.all([page.waitForRequest(url), theme === 'light' ? sync.press('Enter') : sync.click()]);
      await progress.waitFor({ timeout: 3000 });
      assert.ok(await sync.isDisabled());
      assert.ok(await spinner.isVisible());
      const transform = await spinner.evaluate(el => getComputedStyle(el).transform);
      await page.waitForFunction(initial => {
        const el = document.querySelector('[data-testid="sync-spinner"]');
        return el && getComputedStyle(el).transform !== initial;
      }, transform, { timeout: 3000 });
      await page.screenshot({ path: 'test-results/account-sync/spinner-' + theme + '.png' });
    } finally {
      gate.resolve();
    }
    await page.getByText(/^已同步 ·/).last().waitFor();
    assert.equal(await progress.count(), 0);
    assert.equal(await spinner.count(), 0);
    assert.ok(await sync.isEnabled());
  };
  await checkSync('light');
  const otherContext = await browser.newContext({ viewport: { width: 1200, height: 850 }, reducedMotion: 'reduce' });
  const peer = await otherContext.newPage();
  await peer.goto(service.origin);
  await peer.getByText('账号', { exact: true }).click();
  await peer.getByPlaceholder('用户名').fill(user);
  await peer.getByPlaceholder('密码', { exact: true }).fill(password);
  const firstPull = '**/v1/sync/bootstrap?*';
  let continuePull;
  const held = new Promise(resolve => { continuePull = resolve; });
  await peer.route(firstPull, async route => { await held; await route.continue(); });
  try {
    await Promise.all([
      peer.waitForRequest(firstPull),
      peer.getByText('登录账号', { exact: true }).click(),
    ]);
    await peer.getByRole('button', { name: user, exact: true }).waitFor();
    await peer.getByText('书架还没有作品', { exact: true }).waitFor();
    await peer.getByRole('button', { name: user, exact: true }).click();
    const reducedSpinner = peer.getByTestId('sync-spinner');
    await reducedSpinner.waitFor();
    assert.ok(await peer.getByText('正在同步', { exact: true }).isVisible());
    const still = await reducedSpinner.evaluate(el => getComputedStyle(el).transform);
    await peer.waitForTimeout(250);
    assert.equal(await reducedSpinner.evaluate(el => getComputedStyle(el).transform), still);
    await peer.getByText('返回书架', { exact: true }).click();
  } finally {
    continuePull();
  }
  await peer.getByText(cloudTitle, { exact: true }).first().waitFor();
  await peer.getByText('专业效率', { exact: true }).waitFor();
  await peer.unroute(firstPull);
  await peer.reload();
  await peer.getByRole('button', { name: user, exact: true }).waitFor();
  const tabVault = await peer.evaluate(() => ({
    envelope: JSON.parse(sessionStorage.getItem('app.noveleditor.shimo.session.v1')),
    localCopy: localStorage.getItem('app.noveleditor.shimo.session.v1'),
  }));
  assert.deepEqual(Object.keys(tabVault.envelope).sort(), ['data', 'id', 'iv']);
  assert.equal(tabVault.localCopy, null);
  await otherContext.setOffline(true);
  await peer.getByPlaceholder('作品名称').fill('设备乙离线稿');
  await peer.getByRole('button', { name: user, exact: true }).click();
  await peer.getByText('同步云端', { exact: true }).click();
  await peer
    .getByText(/^待同步 ·/)
    .last()
    .waitFor();
  await page.getByText('返回书架', { exact: true }).click();
  const accountButton = page.getByRole('button', { name: user, exact: true });
  const visibleName = await accountButton.innerText();
  assert.ok(visibleName === user || (visibleName.length > 1 && visibleName.endsWith('…') && user.startsWith(visibleName.slice(0, -1))));
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByText('NOVEL EDITOR', { exact: true }).waitFor({ state: 'hidden' });
  await accountButton.hover();
  assert.ok((await accountButton.innerText()).startsWith(user.slice(0, 2)));
  const accountBox = await accountButton.boundingBox();
  const themeBox = await themeButton.boundingBox();
  const exportBox = await page.getByRole('button', { name: '导出', exact: true }).boundingBox();
  assert.ok(accountBox && themeBox && exportBox && accountBox.x >= 0 && accountBox.width >= 40 &&
    accountBox.x + accountBox.width <= themeBox.x + 1 && exportBox.x + exportBox.width <= 360);
  await page.screenshot({ path: 'test-results/account-sync/username-light.png' });
  await themeButton.click();
  await page.getByRole('option', { name: '暗色模式', exact: true }).click();
  await page.screenshot({ path: 'test-results/account-sync/username-dark.png' });
  await accountButton.click();
  await page.getByText(/^已同步 ·/).last().waitFor();
  await checkSync('dark');
  await page.getByText('返回书架', { exact: true }).click();
  await themeButton.click();
  await page.getByRole('option', { name: '东方国风', exact: true }).click();
  await page.setViewportSize({ width: 1200, height: 850 });
  await page.getByPlaceholder('作品名称').fill('设备甲云端稿');
  await accountButton.click();
  await page.getByText('同步云端', { exact: true }).click();
  await page
    .getByText(/^已同步 ·/)
    .last()
    .waitFor();
  await otherContext.setOffline(false);
  const button = name => peer.getByRole('button', { name, exact: true });
  await button('手动解决冲突').waitFor({ timeout: 12000 });
  await button('手动解决冲突').press('Enter');
  await peer.getByText('已处理 0 / 1', { exact: true }).waitFor();
  await peer.getByText('设备乙离线稿', { exact: true }).last().waitFor();
  await peer.getByText('设备甲云端稿', { exact: true }).last().waitFor();
  await button('全部保留').click();
  await peer.getByText('已处理 1 / 1', { exact: true }).waitFor();
  await button('取消').click();
  await button('采用云端版').click();
  await button('确认采用云端版').click();
  await peer
    .getByText(/^已同步 ·/)
    .last()
    .waitFor();
  await peer.getByText('返回书架', { exact: true }).click();
  await peer.getByText('设备甲云端稿', { exact: true }).first().waitFor();
  assert.equal(await peer.getByPlaceholder('作品名称').inputValue(), '设备甲云端稿');
  await peer.getByText('东方国风', { exact: true }).waitFor();
  const first = await context.newPage();
  await first.goto(service.origin);
  await first.getByText('账号', { exact: true }).click();
  await first.getByText('登录账号', { exact: true }).waitFor();
  const check = await page.evaluate(async () => {
    const { createHost } = await import('/host.js');
    const host = createHost('app.noveleditor.shimo.browser-qa');
    const scope = 'ab'.repeat(16),
      other = 'cd'.repeat(16);
    const call = (scope, operation, generation, text) =>
      host.call('workspace.profile', { scope, operation, generation, text });
    await call(scope, 'write', 0, '本页提交');
    let rejected = false;
    try {
      await call(scope, 'write', 0, '旧页面');
    } catch {
      rejected = true;
    }
    return { rejected, read: await call(scope, 'read'), separate: await call(other, 'read') };
  });
  assert.deepEqual(check, { rejected: true, read: { text: '本页提交', generation: 1 }, separate: null });
  await context.setOffline(true);
  await page.getByText('同步云端', { exact: true }).click();
  await page
    .getByText(/^待同步 ·/)
    .last()
    .waitFor();
  assert.equal(await spinner.count(), 0);
  assert.ok(await sync.isEnabled());
  await context.setOffline(false);
  await page.getByText('同步云端', { exact: true }).click();
  await page
    .getByText(/^已同步 ·/)
    .last()
    .waitFor();
  await page.getByText('重设密码', { exact: true }).click();
  const nextPassword = 'changed-' + randomId();
  const newPasswordField = page.getByPlaceholder('新密码（至少 10 字节）');
  const resetCodeField = page.getByPlaceholder('一次性重置码');
  assert.equal(await newPasswordField.getAttribute('maxlength'), '50');
  assert.equal(await resetCodeField.getAttribute('maxlength'), '50');
  await newPasswordField.fill(nextPassword);
  await resetCodeField.fill(service.cli('reset-code', '-user', user));
  await page.getByText('确认重设密码', { exact: true }).click();
  await loginPassword.waitFor();
  await page.getByText('返回书架', { exact: true }).click();
  await page.getByRole('button', { name: '账号', exact: true }).click();
  assert.equal(await page.getByText('重设密码', { exact: true }).count(), 0);
  await loginPassword.fill(nextPassword);
  await page.getByText('登录账号', { exact: true }).click();
  await accountButton.click();
  await page.getByText('重设密码', { exact: true }).waitFor();
  await page.getByText('退出账号', { exact: true }).click();
  await page.getByText('登录账号', { exact: true }).waitFor();
  await page.getByText('返回书架', { exact: true }).click();
  await page.getByText('账号', { exact: true }).waitFor();
  await page.reload();
  await page.getByRole('button', { name: '账号', exact: true }).waitFor();
  await page.getByText('专业效率', { exact: true }).waitFor();
  await writeFile(
    'test-results/account-sync/browser.json',
    JSON.stringify(
      {
        registered: true,
        boundGuest: true,
        synced: true,
        homeBeforeFirstPull: true,
        device: true,
        offlineRetry: true,
        cancelledMergeAndAdoptedCloud: true,
        logout: true,
        accountButtonShowsUsername: true,
        authenticatedReset: true,
        accountMaxLength: 50,
        passwordVisibility: true,
        multiTabCAS: check.rejected,
        webSession: 'tab',
      },
      null,
      2,
    ),
  );
  console.log(
    'Packaged Web runtime registered, bound the guest book, synced, listed sessions, retried offline, returned to guest and protected IndexedDB generations.',
  );
} finally {
  await browser?.close();
  await service.stop();
}
