import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const modulePath = process.env.PLAYWRIGHT_MODULE;
const { chromium } = await import(modulePath ? pathToFileURL(resolve(modulePath)).href : 'playwright');
const directory = resolve('test-results/storage-20261126');
await mkdir(directory, { recursive: true });
const host = await readFile('web/host.js', 'utf8');
const server = createServer((request, response) => {
  response.setHeader('Content-Type', request.url === '/host.js' ? 'text/javascript' : 'text/html');
  response.end(request.url === '/host.js' ? host : '<!doctype html><title>Workspace storage QA</title>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_BROWSER_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_BROWSER_EXECUTABLE } : {}) });
try {
  const context = await browser.newContext();
  const page = await context.newPage(); await page.goto(origin);
  const result = await page.evaluate(async () => {
    const { createWorkspaceDB, createHost } = await import('/host.js');
    const appId = 'app.noveleditor.browser-storage-qa';
    const db = createWorkspaceDB(appId), bridge = createHost(appId);
    const original = '甲𠀀'.repeat(1_300_000);
    const empty = await db.read();
    await bridge.call('workspace.write', { text: original });
    const roundTrip = await bridge.call('workspace.read') === original;
    const put = IDBObjectStore.prototype.put;
    let aborted = false, quotaFailed = false;
    try {
      IDBObjectStore.prototype.put = function (...args) { const request = put.apply(this, args); this.transaction.abort(); return request; };
      try { await db.write('incomplete'); } catch { aborted = true; }
    } finally { IDBObjectStore.prototype.put = put; }
    const afterAbort = await db.read() === original;
    try {
      IDBObjectStore.prototype.put = function () { throw new DOMException('quota exceeded', 'QuotaExceededError'); };
      try { await db.write('too big'); } catch { quotaFailed = true; }
    } finally { IDBObjectStore.prototype.put = put; }
    const afterQuota = await db.read() === original;
    const isolated = await createWorkspaceDB(`${appId}.other`).read() === null;
    await db.write('committed replacement');
    return { empty, roundTrip, aborted, afterAbort, quotaFailed, afterQuota, isolated, utf8Bytes: new TextEncoder().encode(original).length };
  });
  assert.equal(result.empty, null);
  for (const key of ['roundTrip', 'aborted', 'afterAbort', 'quotaFailed', 'afterQuota', 'isolated']) assert.equal(result[key], true, key);
  assert.ok(result.utf8Bytes > 8 * 1024 * 1024);
  await page.close();
  const reopened = await context.newPage(); await reopened.goto(origin);
  const persisted = await reopened.evaluate(async () => (await import('/host.js')).createWorkspaceDB('app.noveleditor.browser-storage-qa').read());
  assert.equal(persisted, 'committed replacement');
  await writeFile(resolve(directory, 'web-storage.json'), JSON.stringify({ ...result, reopened: true }, null, 2));
  console.log('IndexedDB >8 MiB, host bridge, atomic abort/quota failure, app isolation and reopened page: passed');
} finally { await browser.close(); server.close(); }
