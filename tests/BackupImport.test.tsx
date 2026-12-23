import { test, expect, open } from 'nsh/test';
import { backup, initialWorkspace, document, plainText, STORAGE_KEY, type Workspace } from '../lib/model.ts';
import { androidFiles } from './android-files-fixture.ts';
import { deserializeWorkspace } from '../lib/workspace-storage.ts';

test('Android imports a large Web JSON file intact only after confirmation', async () => {
  const source = initialWorkspace();
  source.books[0]!.title = '从网页导入';
  const manuscript = '　　' + ('风吹过海'.repeat(250) + '🌊').repeat(3500) + '尾声';
  source.books[0]!.chapters[0]!.doc = document(manuscript);
  const file = backup(source);
  let selection: string | null = '{"format":invalid}';
  const files = new Map<string, string>();
  const app = await open('../App.tsx', {
    platform: 'android', width: 390, height: 844,
    host: { handlers: { 'account.vault': null, 'files.open': () => selection, 'workspace.file': androidFiles(files) } },
  });
  await app.waitFor('label:书架');
  const original = files.get('workspace.json');
  await app.press('label:书架');
  await app.press('id:import');
  await app.press('id:choose-backup');
  await app.waitFor('id:import-source');
  await app.press('id:confirm-import');
  await app.waitFor('id:dialog-error');
  expect(app.texts().some(t => t.includes('完整的 JSON'))).toBe(true);
  expect(files.get('workspace.json')).toBe(original);
  await app.press('label:改用文本');
  expect(app.value('id:import-content')).toBe('');
  selection = file;
  await app.press('id:choose-backup');
  await app.waitFor('id:import-source');
  expect(app.shows('id:import-content')).toBe(false);
  selection = null;
  await app.press('id:choose-backup');
  await app.waitUntil(() => !app.shows('正在处理…'));
  expect(files.get('workspace.json')).toBe(original);
  await app.press('id:confirm-import');
  await app.waitUntil(() => files.get('workspace.json') !== original);
  const manifest = JSON.parse(files.get('workspace.json')!);
  const restored = deserializeWorkspace(manifest.parts.map((p: { name: string }) => files.get(p.name)).join('')) as Workspace;
  expect(restored.books).toHaveLength(2);
  expect(restored.books[1]!.title).toBe('从网页导入');
  expect(restored.books[1]!.id === source.books[0]!.id).toBe(false);
  expect(plainText(restored.books[1]!.chapters[0]!.doc) === manuscript).toBe(true);
}, 30000);

test('Android clears a failed replacement and imports long clipboard text without an input round trip', async () => {
  const incoming = initialWorkspace();
  incoming.books[0]!.title = '剪贴板稿';
  incoming.books[0]!.chapters[0]!.note = '长备注'.repeat(25000);
  let fail = false;
  const app = await open('./TestApp.tsx', {
    platform: 'android', clipboard: ' \r\n\uFEFF' + backup(incoming),
    host: { handlers: { 'account.vault': null, 'files.open': () => {
      if (fail) throw new Error('读取失败');
      return backup(initialWorkspace());
    } } },
  });
  await app.waitFor('label:书架');
  await app.press('label:书架');
  await app.press('id:import');
  await app.press('id:choose-backup');
  await app.waitFor('id:import-source');
  fail = true;
  await app.press('id:choose-backup');
  await app.waitFor('id:dialog-error');
  expect(app.shows('id:import-source')).toBe(false);
  expect(app.value('id:import-content')).toBe('');
  await app.press('label:粘贴备份');
  await app.waitFor('id:import-source');
  expect(app.shows('id:import-content')).toBe(false);
  await app.press('id:confirm-import');
  await app.waitUntil(() => !app.shows('id:confirm-import'));
  const restored = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(restored.books[1].title).toBe('剪贴板稿');
  expect(restored.books[1].chapters[0].note.length).toBe(75000);
});
