import { test, expect, open } from 'nsh/test';

test('guest can navigate login and invite modes and toggle password visibility', async () => {
  const app = await open('./TestApp.tsx');
  await app.waitFor('id:account');
  await app.press('id:account');
  await app.waitFor('id:account-submit');
  expect(app.shows('id:account-code')).toBe(false);
  await app.press('label:邀请码开户');
  expect(app.shows('id:account-code')).toBe(true);
  await app.type('id:account-name', '测试作者');
  await app.type('id:account-password', '隔离测试密码');
  expect(app.shows('label:重设密码')).toBe(false);
  await app.press('label:显示密码');
  expect(app.shows('label:隐藏密码')).toBe(true);
  await app.press('label:登录');
  expect(app.shows('label:显示密码')).toBe(true);
  expect(app.shows('id:account-code')).toBe(false);
  await app.press('id:account-back');
  await app.waitFor('id:account');
});
