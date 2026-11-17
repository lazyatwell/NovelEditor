import { test, expect, open } from 'nsh/test';

test('native HTTPS reaches the deployed health and authorization endpoints', async () => {
  const app = await open('./App.tsx', { network: 'live' });
  await app.waitFor('id:tls');
  await app.press('id:tls');
  await app.waitUntil(() => app.texts().some(s => s === 'TLS PASS' || s.startsWith('FAIL')), {timeout:45000});
  expect(app.texts()).toContain('TLS PASS');
}, 60000);
