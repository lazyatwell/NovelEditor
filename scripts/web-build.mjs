import { readdir, readFile, writeFile, mkdir, mkdtemp, cp } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve, relative, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from './web-compiler.mjs';
import { checkedVersion } from './client-versions.mjs';
export const root = fileURLToPath(new URL('../', import.meta.url));
export async function sources() {
  const files = ['App.tsx', 'store.ts'];
  for (const directory of ['components', 'pages', 'lib']) {
    for (const entry of await readdir(resolve(root, directory))) if (/\.(ts|tsx)$/.test(entry)) files.push(`${directory}/${entry}`);
  }
  return files;
}
export async function compileFile(file) {
  const code = compile(await readFile(resolve(root, file), 'utf8'), file);
  return code.replace(/(from\s*|import\s*)(["'])(\.[^"']+)\2/g, (_, prefix, quote, path) => `${prefix}${quote}${path.replace(/\.tsx?$/, '.js')}${quote}`);
}
export async function build(check = false, destination = resolve(root, 'dist')) {
  if (check) {
    for (const file of await sources()) await compileFile(file);
    return;
  }
  const stage = await mkdtemp(resolve(root, '.tools/web-release-'));
  const { version, build: buildNumber, stamp } = checkedVersion('web');
  const cli = process.env.NSH_BIN || resolve(root, '.tools/nsh/bin', process.platform === 'win32' ? 'nsh.exe' : 'nsh');
  execFileSync(cli, ['package', '.', '--target', 'web', '--name', 'NovelEditor', '--build', String(buildNumber), '--out', stage],
    { cwd: root, stdio: 'inherit', windowsHide: true });
  const site = resolve(stage, 'NovelEditor');
  const generated = await readFile(resolve(site, 'index.html'), 'utf8');
  const loader = generated.match(/<script type="module">[\s\S]*?<\/script>/);
  const preloads = generated.match(/<script>[\s\S]*?<\/script>/);
  if (!loader || !preloads) throw new Error('NSH Web package is missing its release loader or preload list.');
  const template = await readFile(resolve(root, 'web/index.html'), 'utf8');
  // The player otherwise discovers these browser modules after the WASM arrives.
  const modules = [];
  for (const entry of await readdir(site, { withFileTypes: true })) {
    if (entry.isFile() && /^(nsh|host)\.[0-9a-f]+\.js$/.test(entry.name)) modules.push(entry.name);
    if (entry.isDirectory() && /^browser\.[0-9a-f]+$/.test(entry.name)) {
      for (const file of await readdir(resolve(site, entry.name))) {
        if (file === 'runtime.js' || file === 'page.js') modules.push(`${entry.name}/${file}`);
      }
    }
  }
  const head = ['<base href="./app/">',
    ...modules.map(file => `<link rel="modulepreload" href="./${file}">`),
    preloads[0].replace('<script>', '<script data-cfasync="false">')].join('\n');
  const html = template.replace('<!-- release-preloads -->', () => head)
    .replace(/<script type="module">[\s\S]*?<\/script>/, () => loader[0]
      .replace('<script type="module">', '<script data-cfasync="false" type="module">')
      .replace('This app could not start.', '无法启动编辑器').replace('This app could not be loaded.', '无法加载编辑器'));
  await mkdir(destination, { recursive: true });
  await cp(site, resolve(destination, 'app'), { recursive: true, filter: file => !/^index\.html(?:\.|$)/.test(basename(file)) });
  await cp(resolve(root, 'web/host.js'), resolve(destination, 'host.js'));
  const manifest = JSON.parse(await readFile(resolve(root, 'nsh.json'), 'utf8'));
  await writeFile(resolve(destination, 'nsh.json'), JSON.stringify({ ...manifest, build: buildNumber }, null, 2));
  await cp(resolve(root, '.tools/nsh/LICENSE-APACHE'), resolve(destination, 'app/LICENSE-APACHE'));
  await writeFile(resolve(destination, 'index.html'), html);
  await writeFile(resolve(destination, 'release.json'), JSON.stringify({ version, build: buildNumber, stamp }) + '\n');
}
if (process.argv[1] && relative(root, resolve(process.argv[1])).replaceAll('\\', '/') === 'scripts/web-build.mjs') await build(process.argv.includes('--check'));
