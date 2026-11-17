import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ApiError } from '../lib/sync-api.ts';

export async function fixture({
  output = resolve('test-results/account-sync'),
  web = resolve(process.env.NOVEL_SYNC_WEB || 'dist'),
} = {}) {
  await mkdir(output, { recursive: true });
  const directory = await mkdtemp(join(output, 'isolated-'));
  const bin =
    process.env.NOVEL_SYNC_BIN ??
    resolve('.tools', process.platform === 'win32' ? 'novel-sync-test.exe' : 'novel-sync-test');
  const db = join(directory, 'fixture.sqlite');
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const address = '127.0.0.1:' + probe.address().port;
  await new Promise((done) => probe.close(done));
  const origin = 'http://' + address;
  let child;
  async function start(file = db, expectedHealth = 200) {
    child = spawn(bin, ['serve', '-listen', address, '-db', file, '-web', web, '-updates', join(directory, 'updates')], {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    let error = '';
    child.stderr.on('data', (chunk) => {
      error = String(chunk).slice(-400);
    });
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error('test server exited ' + child.exitCode + ' ' + error);
      try {
        if ((await fetch(origin + '/v1/health')).status === expectedHealth) return;
      } catch {}
      await delay(50);
    }
    throw new Error('test service did not start');
  }
  async function stop() {
    if (child && child.exitCode === null) {
      const stopped = once(child, 'exit');
      child.kill();
      await stopped;
    }
  }
  function cli(command, ...args) {
    return execFileSync(bin, [command, '-db', db, ...args], { encoding: 'utf8', windowsHide: true }).trim();
  }
  function api(token = '', stats = { puts: 0, bytes: 0 }) {
    return async (path, method = 'GET', body) => {
      const res = await fetch(origin + path, {
        method,
        body,
        headers: {
          'Content-Type': method === 'PUT' ? 'text/plain' : 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
      });
      if (method === 'PUT') {
        stats.puts++;
        stats.bytes += Buffer.byteLength(body);
      }
      const text = await res.text();
      if (!res.ok) throw new ApiError(res.status, JSON.parse(text).error);
      return text;
    };
  }
  await start();
  return { origin, db, directory, start, stop, cli, api };
}
