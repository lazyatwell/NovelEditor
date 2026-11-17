import { test, expect, open } from 'nsh/test';
import { initialWorkspace, createChapter, document, STORAGE_KEY } from '../lib/model.ts';

test('empty chapter confirmation fits narrow and short native windows', async () => {
  const value = initialWorkspace(), book = value.books[0]!;
  book.chapters[0]!.doc = document('要移动的正文'); book.chapters[0]!.editableIndent = true;
  book.chapters.push({ ...createChapter(), editableIndent: true });
  const app = await open('./TestApp.tsx', { platform: 'windows', width: 390, height: 844, storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume'); await app.press('id:select-all'); await app.press('id:selection-move-next');
  expect(app.shows('id:empty-chapter-dialog')).toBe(true);
  await app.screenshot('test-results/recovery-20261126/empty-chapter-phone.png');
  await app.setViewport(390, 360);
  await app.screenshot('test-results/recovery-20261126/empty-chapter-short.png');
  await app.press('id:delete-empty-chapter'); await app.waitFor('id:new-chapter');
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters).toHaveLength(1);
});

test('real storage quota displays recovery actions without claiming history was saved', async () => {
  const value = initialWorkspace(), book = value.books[0]!;
  book.title = 'QA'; book.chapters[0]!.doc = document('Draft'); book.chapters[0]!.editableIndent = true;
  const raw = JSON.stringify(value);
  const app = await open('./TestApp.tsx', { platform: 'windows', width: 390, height: 844, storage: {
    [STORAGE_KEY]: raw, padding: 'x'.repeat(5 * 1024 * 1024 - raw.length - STORAGE_KEY.length - 7 - 128),
  } });
  await app.waitFor('id:resume'); await app.press('id:resume'); await app.press('id:editor-save-history');
  await app.waitFor('id:save-error');
  expect(app.texts()).not.toContain('已保存当前整本正文的历史记录。');
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].snapshots).toHaveLength(0);
  await app.screenshot('test-results/recovery-20261126/quota-phone.png');
  await app.setViewport(390, 360);
  await app.screenshot('test-results/recovery-20261126/quota-short.png');
  await app.press('id:retry-save'); expect(app.shows('id:save-error')).toBe(true);
  await app.press('id:error-export'); expect(app.shows('id:download-backup')).toBe(true);
});
