import { expect, open, test } from 'nsh/test';
import { initialWorkspace, STORAGE_KEY } from '../lib/model.ts';

test('Android distinguishes local saves from cloud confirmation and restores the account offline', async () => {
  const user = 'a'.repeat(32),
    token = 'b'.repeat(64),
    files = new Map<string, string>();
  let credential: string | null = null;
  const guest = initialWorkspace();
  guest.books[0]!.title = '隔离的访客作品';
  const host = {
    handlers: {
      'account.vault': (request: unknown) => {
        const data = request as { operation: string; value: string | null };
        if (data.operation === 'write') credential = data.value;
        if (data.operation === 'clear') credential = null;
        return data.operation === 'read' ? credential : null;
      },
      'workspace.file': (request: unknown) => {
        const data = request as { scope: string; operation: string; name: string; to: string; text: string };
        if (data.scope !== user) throw new Error('account file scope');
        switch (data.operation) {
          case 'mkdir':
            return null;
          case 'list':
            return [...files.keys()];
          case 'read':
            return files.get(data.name) ?? null;
          case 'write':
            files.set(data.name, data.text);
            return null;
          case 'rename':
            files.set(data.to, files.get(data.name)!);
            files.delete(data.name);
            return null;
          case 'remove':
            files.delete(data.name);
            return null;
          default:
            throw new Error('unexpected file operation');
        }
      },
    },
  };
  const base = 'https://sync.example.com:8443';
  const epoch = 'e'.repeat(32), blocks = new Map<string, string>();
  const changes = new Map<string, { key: string; blocks: string[] | null; rev: number; at: number }>();
  let rev = 0, offlinePushes = 0, online = true;
  const app = await open('./TestApp.tsx', {
    platform: 'android',
    safeArea: { top: 40, bottom: 16, left: 0, right: 0 },
    storage: { [STORAGE_KEY]: JSON.stringify(guest) },
    host,
    network: {
      ['POST ' + base + '/v1/auth/login']: (request) => {
        const form = JSON.parse(request.body!);
        expect(form.mobile).toBe(true);
        if (form.password !== 'fixture-password') return { status: 401, body: { error: '登录失败' } };
        return { body: {
          user,
          username: '测试作者',
          token,
          session: 'c'.repeat(32),
          device: form.device,
        } };
      },
      ['GET ' + base + '/v1/sync/bootstrap*']: {
        body: { epoch, through: 0, cursor: 0, nextKey: '', changes: [] },
      },
      ['POST ' + base + '/v1/blocks/missing']: request => ({
        body: JSON.parse(request.body!).hashes.filter((hash: string) => !blocks.has(hash)),
      }),
      ['PUT ' + base + '/v1/blocks/*']: request => {
        blocks.set(request.url.split('/').pop()!, request.body!);
        return { body: '' };
      },
      ['GET ' + base + '/v1/blocks/*']: request => ({ body: blocks.get(request.url.split('/').pop()!)! }),
      ['POST ' + base + '/v1/sync/push']: request => {
        if (!online) { offlinePushes++; return { status: 503, body: {} }; }
        rev++;
        for (const change of JSON.parse(request.body!).changes) changes.set(change.key, { ...change, rev, at: rev });
        return { body: { rev } };
      },
      ['GET ' + base + '/v1/sync/changes*']: request => {
        const after = Number(new URL(request.url).searchParams.get('after'));
        return { body: { epoch, through: rev, cursor: rev, nextKey: '', changes: [...changes.values()].filter(c => c.rev > after) } };
      },
    },
  });
  await app.waitFor('label:账号');
  await app.press('id:account');
  await app.type('id:account-name', '测试作者');
  await app.type('id:account-password', 'wrong-password');
  await app.press('id:account-submit');
  await app.waitFor('id:account-error');
  expect(app.shows('id:account-submit')).toBe(true);
  await app.clear('id:account-password');
  await app.type('id:account-password', 'fixture-password');
  await app.press('id:account-submit');
  await app.waitFor('label:测试作者');
  expect(app.shows('id:account-back')).toBe(false);
  expect(credential !== null).toBe(true);
  await app.waitUntil(() => app.requests().some(r => r.url.includes('/v1/sync/bootstrap')));
  await app.press('id:account');
  await app.waitFor('label:同步云端');
  await app.press('id:bind-guest');
  await app.press('label:隔离的访客作品');
  await app.press('id:bind-confirm');
  await app.waitUntil(() => !app.shows('id:bind-confirm'));
  expect(files.size > 0).toBe(true);
  await app.press('id:account-back');
  await app.waitFor('label:测试作者');
  expect(app.texts()).toContain('测试作者');
  await app.waitFor('已同步');
  await app.press('id:open-editor');
  online = false;
  await app.type('id:manuscript', '离线写作');
  expect(app.texts()).toContain('待保存');
  expect(app.texts()).toContain('待同步');
  await app.press('id:editor-back');
  await app.waitFor('已保存');
  await app.waitUntil(() => offlinePushes > 0);
  expect(app.texts()).toContain('待同步');
  online = true;
  await app.waitFor('已同步', { timeout: 10000 });
  const offline = await open('./TestApp.tsx', {
    platform: 'android',
    storage: app.storage(),
    host,
    network: {},
  });
  await offline.waitFor('label:测试作者');
  expect(offline.texts()).toContain('待同步');
  await offline.press('label:测试作者');
  await offline.waitFor('id:account-logout');
  await offline.press('id:account-logout');
  await offline.waitFor('id:account-submit');
  expect(credential).toBe(null);
  await offline.press('id:account-back');
  await offline.waitFor('label:账号');
  expect(offline.texts()).toContain('待同步');
  expect(JSON.parse(offline.storage()[STORAGE_KEY]!).books[0].title).toBe('隔离的访客作品');
}, 30000);
