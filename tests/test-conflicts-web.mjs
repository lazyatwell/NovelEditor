import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fixture } from './sync-service.mjs';
import { initialWorkspace } from '../lib/model.ts';
import { flatten, guards, hydrate, objectKey, pending } from '../lib/sync-model.ts';
import { pullVersions, randomId, sendOperation } from '../lib/sync-api.ts';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href : 'playwright');
const service = await fixture();
let browser, page;
try {
  const device = randomId(), username = '双端改稿', password = 'fixture-' + randomId();
  const session = JSON.parse(await service.api()('/v1/auth/register', 'POST',
    JSON.stringify({ username, password, device, label: 'QA', code: service.cli('invite') })));
  const api = service.api(session.token);
  const read = async () => {
    const cloud = await pullVersions(api, {}, '', 0);
    return { ...cloud, ws: hydrate(cloud.base, device) };
  };
  const edit = async update => {
    const { base, epoch, ws } = await read();
    update(ws);
    const changes = pending(flatten(ws, base, device, 'QA'), base, device);
    return sendOperation(api, { opId: randomId(), epoch, books: guards(changes, base), changes });
  };
  const note = side => [side + '来信', '第一场', side + '回信', '第二场', side + '落款'].join('\n');
  await edit(ws => {
    Object.assign(ws, initialWorkspace(), { theme: 'light' });
    ws.books[0].title = '雨夜来信';
    ws.books[0].chapters[0].note = note('原始');
  });
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_BROWSER_EXECUTABLE });
  const desktop = { width: 1280, height: 850 };
  page = await browser.newPage({ viewport: desktop, hasTouch: true });
  page.setDefaultTimeout(12000);
  const button = name => page.getByRole('button', { name, exact: true });
  const click = name => button(name).click();
  const wait = name => page.getByText(name, { exact: true }).last().waitFor();
  const synced = () => page.getByText(/^已同步 ·/).last().waitFor();
  const capture = name => page.screenshot({ path: 'test-results/account-sync/conflict-' + name + '.png' });
  const pushes = [];
  page.on('request', req => {
    if (req.url().endsWith('/v1/sync/push')) pushes.push(req.postDataJSON().opId);
  });
  await page.goto(service.origin);
  await click('账号');
  await page.getByPlaceholder('用户名').fill(username);
  await page.getByPlaceholder('密码', { exact: true }).fill(password);
  await click('登录账号');
  await click(username);
  await synced();
  await click('返回书架');

  const conflict = async (field, value, update) => {
    await page.context().setOffline(true);
    await page.getByPlaceholder(field).fill(value);
    await click(username);
    await click('同步云端');
    await page.getByText(/^待同步 ·/).last().waitFor();
    await edit(update);
    await page.context().setOffline(false);
    await button('手动解决冲突').waitFor();
    assert.ok(await button('同步云端').isDisabled());
  };
  await conflict('伏笔、情节进展', note('本地'), ws => { ws.books[0].chapters[0].note = note('云端'); });
  const before = pushes.length;
  await capture('choices-light');
  await button('手动解决冲突').press('Enter');
  await wait('已处理 0 / 3');
  await wait('本地来信');
  await wait('云端来信');
  await button('使用本地').hover();
  await capture('light');
  await click('使用本地');
  await wait('已处理 1 / 3');
  assert.ok(await button('上传并完成同步').isDisabled());
  await click('取消');
  await page.getByTestId('conflict-progress').waitFor({ state: 'detached' });
  await button('采用云端版').waitFor();
  assert.equal((await read()).ws.books[0].chapters[0].note, note('云端'));
  await page.reload();
  await click(username);
  await click('手动解决冲突');
  await wait('已处理 0 / 3');
  await click('使用云端');
  await click('上一块');
  await click('使用本地');
  await click('下一块');
  await click('全部保留');
  assert.ok(await button('上传并完成同步').isDisabled());
  await click('使用云端');
  await wait('已处理 3 / 3');
  assert.equal(pushes.length, before);
  const pushURL = '**/v1/sync/push';
  const gate = Promise.withResolvers();
  await page.route(pushURL, async route => {
    await gate.promise;
    await route.fulfill({ status: 503, json: { error: '测试中断' } });
  }, { times: 1 });
  try {
    await Promise.all([page.waitForRequest(pushURL), click('上传并完成同步')]);
    await button('正在上传').waitFor();
    assert.ok(await button('正在上传').isDisabled());
    assert.equal((await read()).ws.books[0].chapters[0].note, note('云端'));
  } finally {
    gate.resolve();
  }
  await page.getByText(/^冲突已处理，等待云端确认/).waitFor();
  await click('同步云端');
  await synced();
  assert.equal(pushes[before], pushes[before + 1]);
  assert.equal((await read()).ws.books[0].chapters[0].note, '本地来信\n第一场\n云端回信\n第二场\n本地落款\n云端落款');
  await click('返回书架');

  await page.getByRole('combobox', { name: '主题' }).click();
  await page.getByRole('option', { name: '暗色模式' }).click();
  await conflict('作品名称', '本地书名', ws => { ws.books[0].title = '云端书名'; });
  await page.setViewportSize({ width: 360, height: 740 });
  await capture('choices-dark');
  await button('手动解决冲突').tap();
  await wait('已处理 0 / 1');
  await button('使用本地').tap({ trial: true });
  await capture('dark');
  await button('使用本地').tap();
  await edit(ws => { ws.books[0].title = '核对期间的新书名'; });
  await click('上传并完成同步');
  await button('手动解决冲突').waitFor();
  assert.equal((await read()).ws.books[0].title, '核对期间的新书名');
  await click('手动解决冲突');
  await wait('核对期间的新书名');
  await click('取消');
  await click('采用本地版');
  await click('取消');
  await click('采用本地版');
  await click('确认采用本地版');
  await synced();
  assert.equal((await read()).ws.books[0].title, '本地书名');
  await page.setViewportSize(desktop);
  await click('返回书架');
  assert.equal(await page.getByPlaceholder('作品名称').inputValue(), '本地书名');
  await conflict('作品名称', '再次离线', ws => { ws.books[0].title = '最新书名'; });
  const latest = await read();
  await click('手动解决冲突');
  await click('使用云端');
  await click('上传并完成同步');
  await synced();
  const final = await read();
  assert.equal(final.ws.books[0].title, '最新书名');
  assert.ok(final.base[objectKey('book', latest.ws.books[0].id)].rev > latest.cursor);
  console.log('Manual cancellation, reload, mixed choices, failed upload, retry, concurrent edit and local overwrite passed.');
} catch (e) {
  if (page) {
    console.error((await page.locator('body').innerText()).slice(-550));
    await page.screenshot({ path: 'test-results/account-sync/conflict-failure.png' });
  }
  throw e;
} finally {
  await browser?.close();
  await service.stop();
}
