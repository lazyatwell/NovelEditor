import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { root, sources, compileFile } from './web-build.mjs';

const sourceMap = new Map((await sources()).map((file) => [`/app/${file.replace(/\.tsx?$/, '.js')}`, file]));
const mime = { '.html': 'text/html;charset=utf-8', '.js': 'text/javascript;charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json', '.bin': 'application/octet-stream' };
const port = Number(process.env.PORT || 4173);
const server = createServer(async (request, response) => {
  try {
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405); response.end(); return; }
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    let content, extension;
    if (path === '/v1/updates/web') { content = 'null'; extension = '.json'; }
    else if (sourceMap.has(path)) { content = await compileFile(sourceMap.get(path)); extension = '.js'; }
    else {
      const directory = path.startsWith('/runtime/') ? resolve(root, '.tools/nsh/runtime/web') : resolve(root, 'web');
      const suffix = path.startsWith('/runtime/') ? path.slice('/runtime/'.length) : path === '/' ? 'index.html' : path.slice(1);
      const file = path === '/nsh.json' ? resolve(root, 'nsh.json') : resolve(directory, suffix);
      if (path !== '/nsh.json' && !file.startsWith(directory + sep)) { response.writeHead(403); response.end(); return; }
      if (!(await stat(file)).isFile()) throw new Error('Not found');
      content = await readFile(file); extension = extname(file);
    }
    response.writeHead(200, { 'Content-Type': mime[extension] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch (error) {
    console.error(error.message);
    response.writeHead(500, { 'Content-Type': 'text/plain;charset=utf-8' }); response.end(error.message);
  }
});
server.listen(port, '127.0.0.1', () => console.log(`拾墨 NSH Web: http://127.0.0.1:${port}\n修改源码后刷新浏览器。按 Ctrl+C 停止。`));
