import { open, test } from 'nsh/test';

test('Windows renders rich paragraph conflicts on desktop and narrow windows', async () => {
  const app = await open('./ConflictPreview.tsx', { platform: 'windows', width: 980, height: 720 });
  await app.press('label:亮色对照');
  await app.waitFor('已处理 0 / 2');
  await app.screenshot('test-results/account-sync/conflict-windows-light.png');
  await app.press('label:取消');
  await app.setViewport(360, 680);
  await app.press('label:暗色对照');
  await app.waitFor('已处理 0 / 2');
  await app.press('label:使用本地');
  await app.press('label:全部保留');
  await app.waitFor('已处理 2 / 2');
  await app.screenshot('test-results/account-sync/conflict-windows-dark.png');
  await app.press('label:上传并完成同步');
  await app.waitFor('label:亮色对照');
});
