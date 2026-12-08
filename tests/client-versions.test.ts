import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { nextVersions } from '../scripts/client-versions.mjs';

const targets = ['web', 'windows', 'android'];
const version = '0.2.5';
const previous = Object.fromEntries(targets.map(t => [t, { version, build: 15, stamp: '261208_2359', source: 'a/' + t }]));
const same = Object.fromEntries(targets.map(t => [t, 'a/' + t]));
const date = new Date('2026-12-08T16:01:12Z');

test('identical client code keeps its released minute and build on a later machine', () => {
  assert.deepEqual(nextVersions(previous, same, date, 15, version), previous);
});

test('a shared change assigns one new build and the UTC+8 calendar date to all clients', () => {
  const hashes = Object.fromEntries(targets.map(t => [t, 'b/' + t]));
  const next = nextVersions(previous, hashes, date, 15, version);
  for (const t of targets) assert.deepEqual(next[t], { version, build: 16, stamp: '261209_0001', source: hashes[t] });
  assert.deepEqual(nextVersions(next, hashes, new Date('2027-01-01'), 15, version), next);
});

test('a single-target release takes the manifest version, including when upgrading a build-only record', () => {
  const legacy = { ...previous, web: { build: 15, stamp: '261208_2359', source: same.web } };
  const next = nextVersions(legacy, { web: same.web }, date, 15, '1.0.12');
  assert.deepEqual(next.web, { version: '1.0.12', build: 16, stamp: '261209_0001', source: same.web });
  assert.deepEqual(next.android, previous.android);
  assert.deepEqual(next.windows, previous.windows);
});

test('independent platform changes and same-minute rebuilds advance only the affected builds', () => {
  const first = nextVersions(previous, { ...same, android: 'a/new-apk' }, date, 15, version);
  assert.deepEqual(first.web, previous.web);
  assert.deepEqual(first.windows, previous.windows);
  assert.equal(first.android.build, 16);
  const next = nextVersions(first, { web: 'b/web', windows: 'b/windows', android: 'b/newer-apk' }, date, 15, version);
  assert.deepEqual(Object.values(next).map(v => v.build), [17, 17, 18]);
  assert.equal(next.android.stamp, first.android.stamp);
  const split = nextVersions(previous, { ...same, web: 'a/new-web', android: 'a/new-apk' }, date, 15, version);
  assert.deepEqual(Object.values(split).map(v => v.build), [16, 15, 17]);
});

test('separate packaging processes allocate once and build from the recorded per-target version', async () => {
  const output = resolve('test-results/updates');
  await mkdir(output, { recursive: true });
  const project = await mkdtemp(join(output, 'numbering-'));
  for (const dir of ['scripts', 'lib', 'native/android']) await mkdir(join(project, dir), { recursive: true });
  await copyFile('scripts/client-versions.mjs', join(project, 'scripts/client-versions.mjs'));
  await writeFile(join(project, 'nsh.json'), JSON.stringify({ id: 'version.fixture', version, build: 14 }, null, 2));
  const initial = Object.fromEntries(targets.map(t => [t, { build: 14, stamp: '', source: '' }]));
  await writeFile(join(project, 'lib/client-versions.ts'), 'export const clientVersions = ' + JSON.stringify(initial) + ';');
  const check = async (target: string) => {
    const code = `import {checkedVersion} from './scripts/client-versions.mjs'; console.log(JSON.stringify(checkedVersion('${target}')))`;
    const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', code],
      { cwd: project, windowsHide: true });
    return JSON.parse(stdout);
  };
  const [windows, android] = await Promise.all([check('windows'), check('android')]);
  assert.equal(windows.build, 15);
  assert.equal(android.build, 15);
  assert.equal(android.stamp, windows.stamp);
  await writeFile(join(project, 'native/android/Fixture.java'), 'class Fixture {}');
  const changed = await check('android');
  assert.equal(changed.build, 16);
  assert.deepEqual(await check('android'), changed);
  assert.deepEqual(await check('windows'), windows);
  assert.equal(JSON.parse(await readFile(join(project, 'nsh.json'), 'utf8')).build, 16);
  const web = await check('web');
  await writeFile(join(project, 'App.tsx'), '// shared change for the debug phone');
  const { stdout } = await promisify(execFile)(process.execPath,
    ['scripts/client-versions.mjs', '--target', 'android', '--json'], { cwd: project, windowsHide: true });
  const phoneOnly = JSON.parse(stdout);
  assert.equal(phoneOnly.android.build, 17);
  assert.deepEqual(phoneOnly.web, web);
  assert.deepEqual(phoneOnly.windows, windows);
  assert.deepEqual(await check('android'), phoneOnly.android);
});
