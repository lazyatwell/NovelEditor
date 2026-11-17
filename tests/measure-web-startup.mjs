import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fixture } from './sync-service.mjs';
import { syncConfig } from '../scripts/sync-config.mjs';

const label = process.argv[2] || 'current';
assert.match(label, /^[a-zA-Z0-9-]+$/);
const live = process.argv.includes('--production');
const service = live ? null : await fixture();
const origin = live ? syncConfig().origin : service.origin;
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href : 'playwright');
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_BROWSER_EXECUTABLE });
  const samples = [];
  for (let run = 0; run < (live ? 1 : 3); run++) {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
    const page = await context.newPage();
    if (!live) {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false, latency: 50, downloadThroughput: 2500000, uploadThroughput: 1250000,
      });
    }
    await page.addInitScript(() => {
      if (window.top !== window) return;
      const observer = new MutationObserver(() => {
        const status = document.getElementById('status');
        if ((status && !status.hidden) || !document.querySelector('[aria-label="账号"]')) return;
        observer.disconnect();
        requestAnimationFrame(() => { window.shelfReadyMs = Math.round(performance.now()); });
      });
      observer.observe(document, { subtree: true, childList: true, attributes: true });
    });
    for (const visit of ['cold', 'reload']) {
      if (visit === 'cold') await page.goto(origin, { waitUntil: 'commit', timeout: 120000 });
      else await page.reload({ waitUntil: 'commit', timeout: 120000 });
      await page.waitForFunction(() => window.shelfReadyMs > 0, undefined, { timeout: 180000 });
      const metrics = await page.evaluate(() => {
        const wasm = performance.getEntriesByType('resource').find(e => /\/nsh(?:-browser|\.[0-9a-f]+)\.wasm(?:\?|$)/.test(e.name));
        return { shelfMs: window.shelfReadyMs, wasmStartMs: Math.round(wasm.startTime),
          wasmEndMs: Math.round(wasm.responseEnd), wasmBytes: wasm.encodedBodySize,
          wasmTransfer: wasm.transferSize, wasmDecoded: wasm.decodedBodySize };
      });
      samples.push({ visit, ...metrics });
      console.log(visit, metrics.shelfMs, 'ms, WASM transferred including headers', metrics.wasmTransfer, 'bytes');
    }
    await context.close();
  }
  await mkdir('test-results/account-sync', { recursive: true });
  await writeFile('test-results/account-sync/startup-' + label + '.json', JSON.stringify({
    network: live ? 'public HTTPS' : 'loopback, 20 Mbit/s down, 50 ms latency', samples,
  }, null, 2));
} finally {
  await browser?.close();
  await service?.stop();
}
