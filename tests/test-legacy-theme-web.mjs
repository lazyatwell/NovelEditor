import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { initialWorkspace } from '../lib/model.ts';
import { pullVersions, randomId, sendOperation } from '../lib/sync-api.ts';
import { flatten, guards, hydrate, pending } from '../lib/sync-model.ts';
import { fixture } from './sync-service.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href : 'playwright');
const service = await fixture({ web: resolve(process.argv[2] || 'dist/updates/web/18-261208_1808') });
let browser;
try {
  const device = randomId(), username = '旧版配色测试', password = 'fixture-' + randomId();
  const session = JSON.parse(await service.api()('/v1/auth/register', 'POST',
    JSON.stringify({ username, password, device, label: 'Android QA', code: service.cli('invite') })));
  const api = service.api(session.token);
  const cloud = await pullVersions(api, {}, '', 0);
  const shelf = initialWorkspace();
  shelf.books[0].title = '国风书架测试稿';
  const changes = pending(flatten(shelf, cloud.base, device, 'Android QA'), cloud.base, device);
  await sendOperation(api, { opId: randomId(), epoch: cloud.epoch, books: guards(changes, cloud.base), changes });
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_BROWSER_EXECUTABLE });
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
  await page.goto(service.origin);
  await page.getByRole('button', { name: '账号', exact: true }).click();
  await page.getByPlaceholder('用户名').fill(username);
  await page.getByPlaceholder('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '登录账号', exact: true }).click();
  await page.getByText(shelf.books[0].title, { exact: true }).first().waitFor();
  await page.getByRole('button', { name: '☾ 暗色', exact: true }).waitFor();
  await page.getByPlaceholder('作品名称').fill('旧版续写');
  await page.getByRole('button', { name: username, exact: true }).click();
  await page.getByText('同步云端', { exact: true }).click();
  for (let attempt = 0; ; attempt++) {
    const current = hydrate((await pullVersions(api, {}, '', 0)).base, device);
    assert.equal(current.theme, 'oriental');
    if (current.books[0]?.title === '旧版续写') break;
    if (attempt === 80) throw new Error('旧版修改未同步');
    await delay(250);
  }
  console.log('Released two-theme Web client read and edited an Oriental shelf without overwriting its theme.');
} finally {
  await browser?.close();
  await service.stop();
}
