import { expect, open, test } from 'nsh/test';
import { clientVersions } from '../lib/client-versions.ts';

test('Windows renders the bookshelf version and actionable badge in both themes', async () => {
  const { version, build, stamp } = clientVersions.windows;
  const app = await open('./TestApp.tsx', { platform: 'windows', width: 1100, height: 800,
    network: { 'https://sync.example.com:8443/v1/updates/windows': { body: { build: build + 1, stamp } } },
  });
  await app.waitFor('id:available-update', { timeout: 10000 });
  expect(app.texts()).toContain(`v${version} · ${stamp}`);
  expect(app.shows('id:update-dot')).toBe(true);
  await app.screenshot('test-results/updates/version-dot-windows-light.png');
  await app.press('id:theme');
  await app.waitFor('暗色模式');
  await app.press('暗色模式');
  await app.waitFor('当前', { state: 'gone' });
  await app.screenshot('test-results/updates/version-dot-windows-dark.png');
});
