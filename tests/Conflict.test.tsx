import { expect, open, test } from 'nsh/test';
import { clone, document, initialWorkspace, plainText } from '../lib/model.ts';
import { checksum } from '../lib/file-storage.ts';
import { flatten, objectKey, previousValues, type Profile } from '../lib/sync-model.ts';
import { androidFiles } from './android-files-fixture.ts';

test('Android returns to the conflict choices without saving a partial merge and queues only a complete one', async () => {
  const user = 'a'.repeat(32), device = 'b'.repeat(32);
  const original = initialWorkspace();
  original.books[0].chapters[0].doc = document('白昼\n渡口\n傍晚');
  const local = clone(original), cloud = clone(original);
  local.books[0].chapters[0].doc = document('本地清晨\n渡口\n本地夜色');
  cloud.books[0].chapters[0].doc = document('云端清晨\n渡口\n云端夜色');
  const versions = (ws: typeof original) => Object.fromEntries(
    Object.entries(flatten(ws, {}, device, 'Android')).map(([key, value]) => [key, { value, rev: 2, at: 0 }]),
  );
  const book = original.books[0], key = objectKey('chapter', book.id, book.chapters[0].id);
  const base = versions(cloud), draft = JSON.stringify(local);
  const profile: Profile = {
    format: 1, workspace: draft, epoch: 'fixture', cursor: 2, base, fullThemeSync: true,
    flight: null, imported: {}, lastSync: '',
    conflicts: [{ id: 'saved', draft, when: book.updatedAt, keys: [key], before: previousValues(versions(original), base) }],
  };
  const text = JSON.stringify(profile), name = 'part-account-0.json';
  const files = new Map([['workspace.json', JSON.stringify({ format: 'novel-editor-files', version: 1,
    parts: [{ name, length: text.length, checksum: checksum(text) }] })], [name, text]]);
  const saved = (): Profile => JSON.parse(JSON.parse(files.get('workspace.json')!).parts
    .map((part: { name: string }) => files.get(part.name)).join(''));
  const app = await open('./TestApp.tsx', {
    platform: 'android', clock: {}, width: 360, height: 740,
    host: { handlers: {
      'workspace.file': androidFiles(files, user),
      'account.vault': () => JSON.stringify({ user, device, username: '离线作者', token: 'c'.repeat(64) }),
    } },
    network: {},
  });
  await app.waitFor('label:离线作者');
  await app.press('id:account');
  await app.waitFor('label:手动解决冲突');
  await app.press('label:手动解决冲突');
  await app.waitFor('本地清晨');
  expect(app.texts()).toContain('云端清晨');
  await app.press('label:使用云端');
  await app.waitFor('已处理 1 / 2');
  await app.clock!.fastForward(65000);
  expect(saved().workspace).toBe(draft);
  expect(saved().flight).toBe(null);
  expect(app.requests().some(r => r.url.includes('/v1/sync/'))).toBe(false);
  await app.back();
  await app.waitFor('label:采用本地版');
  await app.press('label:手动解决冲突');
  await app.waitFor('已处理 0 / 2');
  await app.press('label:使用本地');
  await app.waitFor('云端夜色');
  await app.press('label:全部保留');
  await app.waitFor('已处理 2 / 2');
  await app.press('label:上传并完成同步');
  await app.waitUntil(() => !!saved().flight);
  const queued = saved();
  expect(queued.flight?.resolves).toBe('saved');
  expect(queued.conflicts.length).toBe(1);
  expect(queued.lastSync).toBe('');
  const change = queued.flight!.changes.find(c => c.key === key)!;
  expect(change.base).toBe(2);
  expect(plainText(JSON.parse(change.value!).doc)).toBe('本地清晨\n渡口\n本地夜色\n云端夜色');
});
