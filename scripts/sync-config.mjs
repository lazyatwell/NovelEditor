import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isIP } from 'node:net';
import { parseEnv } from 'node:util';
import { clientVersions } from '../lib/client-versions.ts';
import { checkedVersion } from './client-versions.mjs';

export const root = fileURLToPath(new URL('../', import.meta.url));
export function syncConfig(file = process.env.NOVEL_ENV_FILE || join(root, '.env')) {
  const selected = existsSync(file) ? file : file === join(root, '.env') ? join(root, '.env.example') : file;
  const fields = parseEnv(readFileSync(selected, 'utf8'));
  const hostname = fields.SYNC_DOMAIN?.toLowerCase();
  if (
    !hostname ||
    hostname.length > 253 ||
    !hostname.includes('.') ||
    !hostname.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  )
    throw new Error('Invalid SYNC_DOMAIN');
  const port = Number(fields.SYNC_PORT);
  if (!/^\d+$/.test(fields.SYNC_PORT) || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Invalid SYNC_PORT');
  if (fields.SYNC_ORIGIN_IP && !isIP(fields.SYNC_ORIGIN_IP)) throw new Error('Invalid SYNC_ORIGIN_IP');
  return {
    hostname,
    port,
    origin: new URL('https://' + hostname + ':' + port).origin,
    originIP: fields.SYNC_ORIGIN_IP || '',
  };
}

// Never rewrite a tracked manifest. An entry next to its generated manifest imports the real app
// so changes to TSX sources remain visible to development builds and only the origin enters native packages.
export function nativeArgs(args) {
  const [command, first] = args;
  const liveTest =
    command === 'test' && first && resolve(first) === resolve(root, 'tests/account-native/Live.test.tsx');
  if (
    !liveTest &&
    (!['run', 'build', 'package', 'dev'].includes(command) ||
      (first &&
        !first.startsWith('-') &&
        ![resolve(root), resolve(root, 'App.tsx')].includes(resolve(first))))
  )
    return args;
  const targetFlag = args.indexOf('--target');
  const target = targetFlag >= 0 ? args[targetFlag + 1] :
    args.find(arg => arg.startsWith('--target='))?.slice(9) || (process.platform === 'win32' ? 'windows' : process.platform);
  const version = Object.hasOwn(clientVersions, target) && !liveTest ? clientVersions[target] : null;
  if (version && command === 'package') {
    checkedVersion(target);
    const override = args.includes('--build') ? args[args.indexOf('--build') + 1] : args.find(arg => arg.startsWith('--build='))?.slice(8);
    if (override !== undefined && Number(override) !== version.build) throw new Error('打包构建号必须与当前客户端版本一致。');
    if (target === 'web' && override === undefined) return [...args, '--build', String(version.build)];
  }
  if (target === 'web') return args;
  const config = syncConfig();
  const source = liveTest ? join(root, 'tests/account-native') : root;
  const key = createHash('sha256')
    .update(config.origin + source + target)
    .digest('hex')
    .slice(0, 16);
  const stage = join(root, '.tools', 'native-entries', key);
  mkdirSync(stage, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(source, 'nsh.json'), 'utf8'));
  if (version) manifest.build = version.build;
  manifest.capabilities.network = { hosts: [config.hostname] };
  const modulePath = (path) => relative(stage, path).replaceAll('\\', '/');
  const put = (file, text) => {
    const path = join(stage, file);
    if (!existsSync(path) || readFileSync(path, 'utf8') !== text) writeFileSync(path, text);
  };
  put('nsh.json', JSON.stringify(manifest, null, 2));
  put(
    'endpoint.ts',
    'import { configureAccountOrigin } from ' +
      JSON.stringify(modulePath(join(root, 'lib/account-origin.ts'))) +
      ';\nconfigureAccountOrigin(' +
      JSON.stringify(config.origin) +
      ');\n',
  );
  put(
    'App.tsx',
    'import "./endpoint.ts";\nimport ' + JSON.stringify(modulePath(join(source, 'App.tsx'))) + ';\n',
  );
  if (liveTest) {
    const dest = join(stage, basename(first));
    cpSync(resolve(first), dest);
    return [command, dest, ...args.slice(2)];
  }
  return [command, stage, ...args.slice(first && !first.startsWith('-') ? 2 : 1)];
}
