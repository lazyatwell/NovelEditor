import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as buildWeb } from './web-build.mjs';
import { checkedVersion } from './client-versions.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)),
  tools = join(root, '.tools'),
  dist = join(root, 'dist');
const { version, build } = JSON.parse(readFileSync(join(root, 'nsh.json'), 'utf8'));
const release = target => version + '-build' + checkedVersion(target).build;
const env = {
  ...process.env,
  GOCACHE: join(tools, 'go-build'),
  GOMODCACHE: join(tools, 'go-mod'),
  GOPATH: join(tools, 'go-path'),
  CGO_ENABLED: '0',
  GOTOOLCHAIN: 'local',
};
const go = (platform, arch, output, pkg, flags = '-s -w') =>
  run('go', ['build', '-trimpath', '-ldflags', flags, '-o', output, pkg], join(root, 'server'), {
    ...env,
    GOOS: platform,
    GOARCH: arch,
  });
function run(cmd, args, cwd = root, environment = process.env) {
  const child = spawnSync(cmd, args, { cwd, env: environment, stdio: 'inherit', windowsHide: true });
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error(cmd + ' exited ' + child.status);
}
function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)],
  );
}
mkdirSync(tools, { recursive: true });
const helper = join(tools, 'nsh', 'bin', 'novel-editor-vault.exe');
const mode = process.argv[2] ?? 'local';
if (mode === 'local') {
  const platform = process.platform === 'win32' ? 'windows' : process.platform;
  go(
    platform,
    process.arch === 'arm64' ? 'arm64' : 'amd64',
    join(tools, 'novel-sync-test' + (platform === 'windows' ? '.exe' : '')),
    '.',
  );
  if (platform === 'windows')
    go('windows', process.arch === 'arm64' ? 'arm64' : 'amd64', helper, './cmd/novel-vault');
} else if (mode === 'windows') {
  const out = join(dist, 'windows', release('windows'));
  mkdirSync(out, { recursive: true });
  const stage = mkdtempSync(join(tools, 'windows-stage-')),
    folder = join(out, 'NovelEditor');
  run(process.execPath, [
    'scripts/nsh.mjs',
    'package',
    '.',
    '--target',
    'windows',
    '--name',
    'NovelEditor',
    '--out',
    stage,
  ]);
  mkdirSync(folder, { recursive: true });
  cpSync(join(stage, 'NovelEditor', 'nsh'), join(folder, 'nsh'), { recursive: true });
  cpSync(join(stage, 'NovelEditor', 'NovelEditor.exe'), join(folder, 'NovelEditor-runtime.exe'));
  go('windows', 'amd64', join(folder, 'NovelEditor.exe'), './cmd/novel-launcher', '-s -w -H=windowsgui');
  go('windows', 'amd64', join(folder, 'novel-editor-vault.exe'), './cmd/novel-vault');
  // Package from the installed layout, including the DPAPI companion beside the app.
  const archive = join(out, 'NovelEditor-Windows-x64.zip');
  run('tar.exe', ['-a', '-cf', archive, '-C', folder, '.']);
  console.log(archive);
} else if (mode === 'updates') {
  const selected = process.argv[3];
  const targets = ['windows', 'android', 'web'];
  if (selected && !targets.includes(selected)) throw new Error('未知发布平台：' + selected);
  for (const target of selected ? [selected] : targets) {
    const { version, build, stamp } = checkedVersion(target);
    const upload = join(dist, 'updates', target, build + '-' + stamp);
    if (target === 'web') {
      await buildWeb(false, upload);
      continue;
    }
    const out = join(dist, target, version + '-build' + build);
    const file = target === 'android' ? 'NovelEditor.apk' : 'NovelEditor-Windows-x64.zip';
    if (target === 'windows') run(process.execPath, ['scripts/build-sync.mjs', 'windows']);
    else run(process.execPath, ['scripts/package-android.mjs', '--name', 'NovelEditor', '--out', out, '--abi', 'arm64-v8a']);
    mkdirSync(upload, { recursive: true });
    cpSync(join(out, file), join(upload, file));
    writeFileSync(join(upload, 'release.json'), JSON.stringify({ version, build, stamp }) + '\n');
  }
  console.log(join(dist, 'updates'));
} else if (mode === 'release') {
  const [, , , option, previousArchive] = process.argv;
  if (option && (option !== '--reuse-web-archive' || !previousArchive))
    throw new Error('Use release or release --reuse-web-archive <previous service archive>');
  const out = join(dist, 'sync', previousArchive ? version + '-build' + build : release('web')),
    stage = mkdtempSync(join(tools, 'sync-stage-'));
  mkdirSync(out, { recursive: true });
  go('linux', 'amd64', join(stage, 'novel-editor-sync'), '.');
  if (previousArchive) {
    const archive = resolve(previousArchive);
    const expected = readFileSync(archive + '.sha256', 'utf8').trim().split(/\s+/)[0];
    if (createHash('sha256').update(readFileSync(archive)).digest('hex') !== expected)
      throw new Error('既有服务归档校验失败');
    run('tar', ['-xzf', archive, '-C', stage, './web']);
  } else await buildWeb(false, join(stage, 'web'));
  cpSync(join(root, 'server', 'deploy'), join(stage, 'deploy'), { recursive: true });
  for (const name of ['deploy.sh', '.env.example']) cpSync(join(root, name), join(stage, name));
  const hashes = files(stage)
    .sort()
    .map(
      (f) =>
        createHash('sha256').update(readFileSync(f)).digest('hex') +
        '  ' +
        relative(stage, f).replaceAll('\\', '/'),
    );
  writeFileSync(join(stage, 'SHA256SUMS'), hashes.join('\n') + '\n');
  const archive = join(out, 'novel-editor-sync-linux-amd64.tar.gz');
  run('tar', ['-czf', archive, '-C', stage, '.']);
  writeFileSync(
    archive + '.sha256',
    createHash('sha256').update(readFileSync(archive)).digest('hex') +
      '  novel-editor-sync-linux-amd64.tar.gz\n',
  );
  console.log(archive);
} else throw new Error('Choose local, windows, updates or release');
