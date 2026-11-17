import { expect, open, test } from 'nsh/test';

test('account form remains reachable on desktop and phone-sized native windows', async () => {
  const app = await open('../TestApp.tsx', {platform:'windows',width:1024,height:680});
  await app.waitFor('id:account');
  await app.press('id:account');
  await app.waitFor('id:account-submit');
  await app.screenshot('test-results/account-sync/account-desktop.png');
  await app.setViewport(390,740);
  await app.press('label:邀请码开户');
  expect(app.shows('id:account-code')).toBe(true);
  await app.screenshot('test-results/account-sync/account-narrow.png');
  await app.press('id:account-back');
  await app.waitFor('id:account');
});
