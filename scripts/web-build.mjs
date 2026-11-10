import { readdir, readFile, writeFile, mkdir, cp } from 'node:fs/promises';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from './web-compiler.mjs';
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
export async function build(check = false) {
  for (const file of await sources()) {
    const code = await compileFile(file);
    if (!check) {
      const output = resolve(root, 'dist/app', file.replace(/\.tsx?$/, '.js'));
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, code);
    }
    console.log(`✓ ${file}`);
  }
  if (!check) {
    await cp(resolve(root, '.tools/nsh/runtime/web'), resolve(root, 'dist/runtime'), { recursive: true });
    await cp(resolve(root, 'web'), resolve(root, 'dist'), { recursive: true });
    await cp(resolve(root, 'nsh.json'), resolve(root, 'dist/nsh.json'));
    await cp(resolve(root, '.tools/nsh/LICENSE-APACHE'), resolve(root, 'dist/runtime/LICENSE-APACHE'));
    console.log('Built dist/ with the official NSH Web runtime.');
  }
}
if (process.argv[1] && relative(root, resolve(process.argv[1])).replaceAll('\\', '/') === 'scripts/web-build.mjs') await build(process.argv.includes('--check'));
