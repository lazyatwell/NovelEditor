import { expect, open, test } from 'nsh/test';
import { clientVersions } from '../lib/client-versions.ts';

const origin = 'https://sync.example.com:8443';

test('Web keeps an unsaved manuscript on screen and allows updating after storage recovers', async () => {
  let fail = true, refreshes = 0, saved = '';
  const app = await open('./TestApp.tsx', {
    platform: 'web', width: 1050, height: 800, clock: {},
    host: { handlers: {
      'account.vault': () => null,
      'account.request': () => ({ status: 200, text: JSON.stringify({ build: clientVersions.web.build + 1, stamp: '261209_0001' }) }),
      'updates.reload': () => { refreshes++; return null; },
    } },
    modules: { nsh: { 'Storage.setItem': (_key: string, text: string) => {
      if (fail) throw new Error('storage full');
      saved = text;
    } } },
  });
  await app.waitFor('id:client-version');
  expect(app.texts()).toContain(`v${clientVersions.web.version} · ${clientVersions.web.stamp}`);
  await app.clock!.fastForward(3000);
  await app.waitFor('id:available-update');
  expect(app.shows('id:update-dot')).toBe(true);
  expect(app.texts().includes('发现新版本')).toBe(false);
  await app.type('id:book-title', '刷新前的稿件');
  await app.waitFor('id:save-error');
  await app.press('id:available-update');
  expect(refreshes).toBe(0);
  expect(app.shows('id:available-update')).toBe(true);
  fail = false;
  await app.press('id:available-update');
  await app.waitUntil(() => refreshes === 1);
  expect(saved.includes('刷新前的稿件')).toBe(true);
});

for (const target of ['windows', 'android'] as const) {
  test(target + ' checks once after launch and opens its own versioned download', async () => {
    const local = clientVersions[target];
    const newer = { build: local.build + 1, stamp: '261209_0001' };
    const url = origin + '/v1/updates/' + target;
    const app = await open('./TestApp.tsx', {
      platform: target, width: 1024, height: 800, clock: {},
      network: { [url]: { body: newer } },
    });
    await app.waitFor('id:client-version');
    expect(app.texts()).toContain(`v${local.version} · ${local.stamp}`);
    const requests = () => app.requests().filter(r => r.url === url);
    expect(requests().length).toBe(0);
    expect(app.shows('id:available-update')).toBe(false);
    await app.clock!.fastForward(3000);
    await app.waitFor('id:available-update');
    expect(app.shows('id:update-dot')).toBe(true);
    expect(app.texts().includes('发现新版本')).toBe(false);
    expect(requests().length).toBe(1);
    expect(app.openedUrls().length).toBe(0);
    await app.press('id:available-update');
    const file = target === 'android' ? 'NovelEditor.apk' : 'NovelEditor-Windows-x64.zip';
    expect(app.openedUrls()).toEqual([url + '/' + newer.build + '-' + newer.stamp + '/' + file]);
    await app.press('id:account'); await app.press('id:account-back');
    await app.setLifecycle('background'); await app.setLifecycle('active');
    await app.clock!.fastForward(60000);
    expect(requests().length).toBe(1);
  });
}

test('current, older, missing, malformed and unavailable releases leave the shelf usable', async () => {
  const url = origin + '/v1/updates/windows';
  const { build, stamp } = clientVersions.windows;
  for (const response of [{ body: { build, stamp } }, { body: { build: build - 1, stamp } }, { body: 'null' },
    { body: { build: build + 1, stamp: '../invalid' } }, { status: 503, body: '{}' }]) {
    const app = await open('./TestApp.tsx', {
      platform: 'windows', width: 1024, height: 800, clock: {}, network: { [url]: response },
    });
    await app.waitFor('id:client-version');
    await app.clock!.fastForward(3001);
    expect(app.requests().filter(r => r.url === url).length).toBe(1);
    expect(app.shows('id:available-update')).toBe(false);
    await app.press('id:account');
    await app.waitFor('id:account-submit');
  }
});
