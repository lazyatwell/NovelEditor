import { test, expect, open } from 'nsh/test';
test('Windows DPAPI, SHA-256, device and profile isolation', async () => {
  const app = await open('./App.tsx');
  await app.waitFor('id:vault');
  await app.press('id:vault');
  await app.waitUntil(() => app.texts().some((x) => x === 'PASS' || x.startsWith('FAIL')), {
    timeout: 25000,
  });
  expect(app.texts()).toContain('PASS');
}, 40000);
