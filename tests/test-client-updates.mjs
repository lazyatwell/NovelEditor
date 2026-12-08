import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { clientVersions } from '../lib/client-versions.ts';
import { fixture } from './sync-service.mjs';

const output = resolve('test-results/updates');
const { version, build, stamp } = clientVersions.web;
const skipDownloads = process.argv.includes('--skip-downloads');
const web = resolve(process.env.NOVEL_SYNC_WEB || join('dist', 'updates', 'web', build + '-' + stamp));
assert.deepEqual(JSON.parse(await readFile(join(web, 'release.json'))), { version, build, stamp });
const service = await fixture({ output, web });
const uploads = join(service.directory, 'updates');
const request = (path, options) => fetch(service.origin + path, options);
const latest = async platform => {
  const res = await request('/v1/updates/' + platform);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  return res.json();
};

const newer = { version: version.replace(/\d+$/, patch => String(Number(patch) + 1)), build: build + 1, stamp: '261209_0001' };
const nextTag = newer.build + '-' + newer.stamp;

// Build a second real client in the isolated fixture. It retains the production app ID and storage.
async function prepareWebRelease() {
  const project = join(service.directory, 'next-client');
  await mkdir(project);
  for (const path of ['App.tsx', 'store.ts', 'lib', 'components', 'pages', 'web', 'nsh.json'])
    await cp(path, join(project, path), { recursive: true });
  const versions = { ...clientVersions, web: { ...clientVersions.web, ...newer } };
  await writeFile(join(project, 'lib/client-versions.ts'), 'export const clientVersions = ' + JSON.stringify(versions) + ';');
  const cli = process.env.NSH_BIN || resolve('.tools/nsh/bin', process.platform === 'win32' ? 'nsh.exe' : 'nsh');
  execFileSync(cli, ['package', project, '--target', 'web', '--name', 'UpdateQA', '--build', String(newer.build),
    '--out', join(project, 'out')], { windowsHide: true, stdio: 'inherit' });
  const stage = join(uploads, 'web', '.incoming-' + nextTag);
  await mkdir(stage, { recursive: true });
  await rename(join(project, 'out', 'UpdateQA'), join(stage, 'app'));
  const index = await readFile(join(stage, 'app', 'index.html'), 'utf8');
  assert.ok(index.includes('<head>'));
  await writeFile(join(stage, 'index.html'), index.replace('<head>', '<head><base href="./app/">'));
  await writeFile(join(stage, 'release.json'), JSON.stringify(newer));
  return stage;
}

let browser;
try {
  for (const [target, file] of [['windows', 'NovelEditor-Windows-x64.zip'], ['android', 'NovelEditor.apk']]) {
    assert.equal(await latest(target), null);
    const base = join(uploads, target);
    const bytes = Buffer.from(target + ' package fixture');
    const stage = join(base, '.incoming');
    await mkdir(stage, { recursive: true });
    await writeFile(join(stage, file), bytes);
    await mkdir(join(base, '100-261231_2359'));
    await writeFile(join(base, '100-261231_2359', file), '');
    assert.equal(await latest(target), null);
    await rename(stage, join(base, '9-261207_2359'));
    assert.deepEqual(await latest(target), { build: 9, stamp: '261207_2359' });
    const release = join(base, nextTag);
    await mkdir(release);
    await writeFile(join(release, file), bytes);
    await writeFile(join(release, 'release.json'), JSON.stringify(newer));
    assert.deepEqual(await latest(target), newer);
    if (skipDownloads) continue;
    const url = '/v1/updates/' + target + '/' + nextTag + '/';
    const res = await request(url + file);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /attachment/);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes);
    const range = await request(url + file, { headers: { Range: 'bytes=0-3' } });
    assert.equal(range.status, 206);
    assert.deepEqual(Buffer.from(await range.arrayBuffer()), bytes.subarray(0, 4));
    assert.equal((await request(url + 'extra.txt')).status, 404);
  }
  assert.equal((await request('/v1/updates/unknown')).status, 404);
  const stage = await prepareWebRelease();
  const partial = join(uploads, 'web', (build + 2) + '-' + newer.stamp);
  await mkdir(partial);
  await writeFile(join(partial, 'release.json'), JSON.stringify({ build: build + 2, stamp: newer.stamp }));
  await writeFile(join(partial, 'index.html'), 'incomplete upload');
  assert.deepEqual(await latest('web'), { version, build, stamp });
  const oldWeb = join(uploads, 'web', build + '-' + stamp);
  await cp(web, oldWeb, { recursive: true });
  // A staged future site cannot supersede the complete one. Pruning also works without an HTTP request.
  const prune = () => service.cli('prune-updates', '-web', web, '-updates', uploads);
  prune();
  assert.deepEqual((await readdir(join(uploads, 'web'))).sort(),
    ['.incoming-' + nextTag, build + '-' + stamp, (build + 2) + '-' + newer.stamp].sort());
  for (const platform of ['android', 'windows'])
    assert.deepEqual((await readdir(join(uploads, platform))).sort(), [nextTag, '100-261231_2359'].sort());
  const stableIndex = await (await request('/')).text();
  const oldBase = stableIndex.match(/<base href="([^"]+)"/)[1];
  assert.ok(oldBase.includes(build + '-' + stamp));
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
    ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href : 'playwright');
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_BROWSER_EXECUTABLE });
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let releaseCheck;
  const published = new Promise(resolve => { releaseCheck = resolve; });
  let checks = 0;
  await page.route('**/v1/updates/web', async route => { checks++; await published; await route.continue(); });
  await page.goto(service.origin);
  const current = page.getByText(`v${version} · ${stamp}`, { exact: true });
  const badge = page.getByRole('button', { name: /发现新版本/ });
  await current.waitFor();
  assert.equal(await badge.count(), 0);
  await rename(stage, join(uploads, 'web', nextTag));
  releaseCheck();
  await badge.waitFor();
  assert.equal(await badge.innerText(), '');
  assert.equal(await page.getByText('发现新版本', { exact: true }).count(), 0);
  assert.equal(checks, 1);
  const versionBox = await current.boundingBox(), badgeBox = await badge.boundingBox();
  assert.ok(badgeBox.x >= versionBox.x + versionBox.width - 1 && Math.abs(badgeBox.y - versionBox.y) < 15,
    JSON.stringify({ versionBox, badgeBox }));
  await page.screenshot({ path: join(output, 'version-dot-web-light.png') });
  await page.getByPlaceholder('作品名称').fill('更新后仍在书架');
  const themePicker = page.getByRole('combobox', { name: '主题', exact: true });
  // The installed release may still have the original light/dark toggle.
  if (await themePicker.count()) {
    await themePicker.click();
    await page.getByRole('option', { name: '暗色模式', exact: true }).click();
  } else {
    await page.getByRole('button', { name: '☾ 暗色', exact: true }).click();
  }
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole('button', { name: '书架', exact: true }).click();
  await badge.scrollIntoViewIfNeeded();
  await badge.focus();
  await page.screenshot({ path: join(output, 'version-dot-web-dark-mobile.png') });
  assert.equal(checks, 1);
  const rechecked = page.waitForResponse(r => r.url().endsWith('/v1/updates/web'));
  await Promise.all([page.waitForNavigation(), badge.press('Enter')]);
  await page.setViewportSize({ width: 1200, height: 850 });
  await page.getByText(`v${newer.version} · ${newer.stamp}`, { exact: true }).waitFor();
  await themePicker.getByText('暗色模式', { exact: true }).waitFor();
  assert.equal(await page.getByPlaceholder('作品名称').inputValue(), '更新后仍在书架');
  await rechecked;
  assert.equal(await badge.count(), 0);
  assert.equal(checks, 2);
  assert.deepEqual(errors, []);
  assert.deepEqual(await latest('web'), newer);
  prune();
  assert.equal(prune(), '');
  assert.deepEqual((await readdir(join(uploads, 'web'))).sort(), [nextTag, (build + 2) + '-' + newer.stamp].sort());
  assert.equal((await request(oldBase + 'manifest.webmanifest')).status, 200);
  assert.equal((await request('/')).headers.get('cache-control'), 'no-store');
  console.log('Passed release discovery, automatic retention rules and keyboard-activated Web upgrade with manuscript intact.');
} finally {
  await browser?.close();
  await service.stop();
}
