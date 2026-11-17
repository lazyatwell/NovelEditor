import { test, expect, open } from 'nsh/test';
import { initialWorkspace, document, snapshot, STORAGE_KEY, plainText, backup } from '../lib/model.ts';

function fixture() {
  const value = initialWorkspace(), book = value.books[0]!;
  book.chapters[0]!.doc = document('当前正文'); book.chapters[0]!.editableIndent = true;
  for (let i = 0; i < 12; i++) {
    const record = snapshot(book, `旧历史 ${i}`);
    record.createdAt = new Date(2026, 0, i + 1).toISOString(); record.chapters[0]!.doc = document(`历史正文 ${i}`);
    book.snapshots.unshift(record);
  }
  return value;
}

test('manual save and restoring the oldest retained record cap history without losing the selected version', async () => {
  const value = fixture();
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:save-history'); await app.press('id:save-history');
  let saved = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(saved.books[0].snapshots).toHaveLength(10);
  expect(saved.books[0].snapshots[0].label).toMatch('正文快照');
  expect(saved.books[0].snapshots[9].label).toBe('旧历史 3');
  await app.press('label:历史'); expect(app.texts().join(' ')).toContain('最近 10 条');
  // Restore the oldest retained record by importing its single-record fixture first.
  const restoreValue = fixture(); restoreValue.books[0]!.snapshots = restoreValue.books[0]!.snapshots.slice(0, 10);
  const oldest = restoreValue.books[0]!.snapshots.at(-1)!;
  restoreValue.books[0]!.snapshots.reverse();
  const again = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(restoreValue) } });
  await again.waitFor('label:历史'); await again.press('label:历史');
  await again.press(`id:restore-history-${oldest.id}`);
  saved = JSON.parse(again.storage()[STORAGE_KEY]!);
  expect(saved.books[0].snapshots).toHaveLength(10);
  expect(plainText(saved.books[0].chapters[0].doc)).toBe(plainText(oldest.chapters[0]!.doc));
});

test('imported and reopened histories are capped per book while current writing is retained', async () => {
  const value = fixture();
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('label:书架'); await app.press('label:书架'); await app.press('id:import');
  await app.paste('id:import-content', { text: backup(value) }); await app.press('id:confirm-import');
  const saved = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(saved.books.map((b: any) => b.snapshots.length)).toEqual([10, 10]);
  expect(plainText(saved.books[1].chapters[0].doc)).toBe('当前正文');
  const again = await open('./TestApp.tsx', { platform: 'android', storage: app.storage() });
  await again.waitFor('id:save-history'); await again.press('id:save-history');
  expect(JSON.parse(again.storage()[STORAGE_KEY]!).books.map((b: any) => b.snapshots.length)).toEqual([10, 10]);
});
