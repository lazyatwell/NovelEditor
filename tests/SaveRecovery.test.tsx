import { test, expect, open } from 'nsh/test';
import { initialWorkspace, createChapter, document, plainText, STORAGE_KEY } from '../lib/model.ts';

function fixture() {
  const value = initialWorkspace(), book = value.books[0]!;
  book.chapters[0]!.doc = document('原稿'); book.chapters[0]!.editableIndent = true;
  book.chapters.push({ ...createChapter(), editableIndent: true });
  return { [STORAGE_KEY]: JSON.stringify(value) };
}

test('retry button actually retries, retains errors on failure, and saves the latest edit after recovery', async () => {
  let fail = true, attempts = 0;
  const persisted: Record<string, string> = fixture();
  const app = await open('./TestApp.tsx', { platform: 'android', storage: persisted, modules: { nsh: {
    'Storage.setItem': (key: string, value: string) => { attempts++; if (fail) throw new Error('storage is full: 5778349 bytes would exceed the quota of 5242880'); persisted[key] = value; },
  } } });
  await app.waitFor('id:resume'); await app.press('id:resume');
  await app.type('id:manuscript', '改'); await app.press('id:editor-save-history');
  expect(app.shows('id:save-error')).toBe(true);
  expect(app.texts()).toContain('保存失败');
  expect(app.texts()).toContain('待同步');
  expect(app.texts()).not.toContain('已保存当前整本正文的历史记录。');
  const count = attempts;
  await app.press('id:retry-save'); expect(attempts > count).toBe(true);
  expect(app.shows('id:save-error')).toBe(true);
  await app.type('id:manuscript', '最新'); fail = false;
  await app.press('id:retry-save');
  expect(app.shows('id:save-error')).toBe(false);
  expect(app.texts()).toContain('已保存');
  expect(app.texts()).toContain('待同步');
  const saved = JSON.parse(persisted[STORAGE_KEY]!);
  expect(plainText(saved.books[0].chapters[0].doc)).toContain('最新');
  expect(saved.books[0].snapshots).toHaveLength(1);
  const again = await open('./TestApp.tsx', { platform: 'android', storage: persisted });
  await again.waitFor('id:resume'); expect(again.shows('id:save-error')).toBe(false);
  expect(again.storage()[STORAGE_KEY]).toBe(persisted[STORAGE_KEY]);
});

test('manual history success clears an earlier failure only after persistence succeeds', async () => {
  let fail = true;
  const persisted: Record<string, string> = fixture();
  const app = await open('./TestApp.tsx', { platform: 'android', storage: persisted, modules: { nsh: {
    'Storage.setItem': (key: string, value: string) => { if (fail) throw new Error('disk error'); persisted[key] = value; },
  } } });
  await app.waitFor('id:resume'); await app.press('id:resume');
  await app.press('id:editor-save-history'); expect(app.shows('id:save-error')).toBe(true);
  fail = false; await app.press('id:editor-save-history');
  expect(app.shows('id:save-error')).toBe(false);
  expect(app.texts()).toContain('已保存当前整本正文的历史记录。');
  expect(JSON.parse(persisted[STORAGE_KEY]!).books[0].snapshots).toHaveLength(2);
});

test('failed blank deletion stays recoverable and retry persists the deletion across restart', async () => {
  let fail = true;
  const value = JSON.parse(fixture()[STORAGE_KEY]!); value.position.chapterId = value.books[0].chapters[1].id;
  const persisted: Record<string, string> = { [STORAGE_KEY]: JSON.stringify(value) };
  const app = await open('./TestApp.tsx', { platform: 'android', storage: persisted, modules: { nsh: {
    'Storage.setItem': (key: string, text: string) => { if (fail) throw new Error('storage is full'); persisted[key] = text; },
  } } });
  await app.waitFor('label:目录'); await app.press('label:目录'); await app.press('label:删除本章'); await app.press('label:确认删除章节');
  expect(app.shows('id:save-error')).toBe(true);
  expect(JSON.parse(persisted[STORAGE_KEY]!).books[0].chapters).toHaveLength(2);
  fail = false; await app.press('id:retry-save');
  expect(app.shows('id:save-error')).toBe(false);
  expect(JSON.parse(persisted[STORAGE_KEY]!).books[0].chapters).toHaveLength(1);
  const again = await open('./TestApp.tsx', { platform: 'android', storage: persisted });
  await again.waitFor('label:目录'); await again.press('label:目录');
  expect(again.shows(`id:chapter-${value.position.chapterId}`)).toBe(false);
});
