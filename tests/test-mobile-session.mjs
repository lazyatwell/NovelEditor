import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { fixture } from './sync-service.mjs';
import { randomId } from '../lib/sync-api.ts';

const { chromium, devices } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href : 'playwright');
const service = await fixture(), db = new DatabaseSync(service.db);
db.exec('PRAGMA busy_timeout=5000');
const username = 'mobile-reader', password = 'fixture-' + randomId();
const auth = (action, label, extra = {}) => service.api()('/v1/auth/' + action, 'POST',
  JSON.stringify({ username, password, device: randomId(), label, ...extra })).then(JSON.parse);
const status = (s) => fetch(service.origin + '/v1/me', { headers: { Authorization: 'Bearer ' + s.token } }).then(r => r.status);
const age = db.prepare('UPDATE sessions SET created=created-400*86400, seen=seen-180*86400 WHERE id=?');
const deviceProfile = join(service.directory, 'mobile-browser');
let context;
const launch = async () => {
  context = await chromium.launchPersistentContext(deviceProfile, {
    ...devices['Pixel 7'], executablePath: process.env.PLAYWRIGHT_BROWSER_EXECUTABLE, headless: true,
  });
  return context.pages()[0] ?? await context.newPage();
};
async function loginFromShelf(page) {
  await page.getByRole('button', { name: '账号', exact: true }).click();
  await page.getByPlaceholder('用户名').fill(username);
  await page.getByPlaceholder('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '登录账号', exact: true }).click();
  await page.getByRole('button', { name: username, exact: true }).waitFor();
}
try {
  const desktop = await auth('register', 'Windows', { code: service.cli('invite') });
  const legacy = await auth('login', 'Android'), expired = await auth('login', 'Android');
  await service.stop();
  db.exec('DROP TABLE mobile_sessions'); // A build-13 database with two Android credentials.
  age.run(expired.session);
  await service.start();
  assert.equal(await status(expired), 401);
  age.run(legacy.session);
  age.run(desktop.session);
  assert.equal(await status(legacy), 200);
  assert.equal(await status(desktop), 401);

  let page = await launch();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 44, bottom: 20 } });
  await page.goto(service.origin);
  for (const theme of ['light', 'dark']) {
    await page.getByRole('button', { name: '账号', exact: true }).click();
    const back = page.getByRole('button', { name: '返回书架', exact: true });
    const title = page.getByText('账号与同步', { exact: true });
    await title.waitFor();
    await back.click({ trial: true });
    const backBox = await back.boundingBox(), titleBox = await title.boundingBox();
    assert.ok(backBox?.y >= 44 && backBox.x < 32 && titleBox?.y >= 44 &&
      titleBox.x + titleBox.width <= page.viewportSize().width, JSON.stringify({ backBox, titleBox }));
    await page.screenshot({ path: join('test-results/account-sync', 'mobile-account-' + theme + '.png'), scale: 'css' });
    await back.press('Enter');
    await page.getByRole('combobox', { name: '主题', exact: true }).click();
    await page.getByRole('option', { name: theme === 'light' ? '暗色模式' : '专业效率', exact: true }).click();
  }
  await loginFromShelf(page);
  const mobile = db.prepare("SELECT id FROM sessions JOIN mobile_sessions ON session_id=id WHERE label='Web'").get();
  assert.ok(mobile);
  const disk = await page.evaluate(async () => {
    const id = 'app.noveleditor.shimo';
    const { createWorkspaceDB } = await import('/host.js');
    const records = createWorkspaceDB(id);
    const key = await records.vaultRecord('session-key-v1');
    const stored = await records.vaultRecord(id + '.session.v1');
    return { extractable: key.extractable, fields: Object.keys(stored).sort(), id: stored.id };
  });
  assert.deepEqual(disk, { extractable: false, fields: ['data', 'id', 'iv'], id: mobile.id });
  await context.close();
  age.run(mobile.id);
  page = await launch();
  // Let the shell load but keep the sync API offline during restoration.
  await context.route('**/v1/**', route => route.abort());
  await page.goto(service.origin);
  await page.getByRole('button', { name: username, exact: true }).click();
  await context.unroute('**/v1/**');
  await page.getByRole('button', { name: '查看登录设备', exact: true }).click();
  await page.getByText('Web · 当前设备', { exact: true }).waitFor();
  const devicesList = JSON.parse(await service.api(legacy.token)('/v1/sessions'));
  assert.ok(devicesList.some(s => s.id === mobile.id));
  assert.ok(!devicesList.some(s => s.id === desktop.session));

  await service.api(legacy.token)('/v1/sessions/' + mobile.id, 'DELETE');
  await page.getByRole('button', { name: '同步云端', exact: true }).click();
  await page.getByRole('button', { name: '登录账号', exact: true }).waitFor();
  await page.reload();
  await loginFromShelf(page);
  await page.getByRole('button', { name: username, exact: true }).click();
  await page.getByRole('button', { name: '退出账号', exact: true }).click();
  await page.getByRole('button', { name: '登录账号', exact: true }).waitFor();
  await context.close();
  page = await launch();
  await page.goto(service.origin);
  await page.getByRole('button', { name: '账号', exact: true }).waitFor();
  await service.api(legacy.token)('/v1/auth/reset', 'POST', JSON.stringify({
    password: 'new-' + randomId(), code: service.cli('reset-code', '-user', username),
  }));
  assert.equal(await status(legacy), 401);
  assert.equal(db.prepare('SELECT count(*) AS n FROM mobile_sessions').get().n, 0);
  console.log('Passed mobile browser restart, offline restoration, 400-day session, legacy migration, device revocation, explicit logout and password reset.');
} finally {
  await context?.close();
  db.close();
  await service.stop();
}
