import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { connect } from 'node:tls';
import { pathToFileURL } from 'node:url';

import { syncConfig } from '../scripts/sync-config.mjs';
const { hostname: host, origin, port, originIP } = syncConfig();
const socket = connect({ host: originIP || host, port, servername: host, rejectUnauthorized: true });
socket.setTimeout(12000, () => socket.destroy(new Error(`${port} TLS timeout`)));
let peer, protocol;
try {
  await once(socket, 'secureConnect');
  assert.equal(socket.authorized, true);
  peer = socket.getPeerCertificate();
  protocol = socket.getProtocol();
} finally {
  socket.destroy();
}
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href : 'playwright'
);
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_BROWSER_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_BROWSER_EXECUTABLE }
    : {}),
});
try {
  const context = await browser.newContext();
  const health = await context.request.get(origin + '/v1/health');
  assert.equal(health.status(), 200);
  assert.deepEqual(await health.json(), { service: 'novel-editor', protocol: 1 });
  assert.equal((await context.request.get(origin + '/v1/me')).status(), 401);
  assert.equal((await context.request.post(origin + '/v1/auth/reset', { data: {} })).status(), 401);
  const page = await context.newPage();
  await page.goto(origin, { timeout: 45000 });
  await page.getByText('账号', { exact: true }).click({ timeout: 45000 });
  await page.getByText('登录账号', { exact: true }).waitFor();
  const password = page.getByPlaceholder('密码', { exact: true });
  assert.equal(await password.getAttribute('type'), 'password');
  assert.equal(await password.getAttribute('maxlength'), '50');
  assert.equal(await page.getByText('重设密码', { exact: true }).count(), 0);
  const report = {
    origin,
    tls: protocol,
    san: peer.subjectaltname,
    issuer: peer.issuer.CN,
    fingerprint: peer.fingerprint256,
    validUntil: peer.valid_to,
    health: 200,
    privateAPI: 401,
    loginPage: true,
    at: new Date().toISOString(),
  };
  await mkdir('test-results/account-sync', { recursive: true });
  await writeFile('test-results/account-sync/production.json', JSON.stringify(report, null, 2));
  console.log('Verified trusted HTTPS, health, anonymous access and the deployed login form.');
} finally {
  await browser.close();
}
