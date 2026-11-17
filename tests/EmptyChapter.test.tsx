import { test, expect, open } from 'nsh/test';
import { initialWorkspace, createChapter, document, plainText, STORAGE_KEY, snapshot } from '../lib/model.ts';
import { deserializeWorkspace } from '../lib/workspace-storage.ts';

function fixture() {
  const value = initialWorkspace(), book = value.books[0]!;
  book.chapters.push(createChapter(), createChapter());
  book.chapters.forEach((chapter, i) => { chapter.doc = document(['前章', '正文', '后章'][i]!); chapter.editableIndent = true; });
  value.position.chapterId = book.chapters[1]!.id;
  return value;
}

for (const action of ['previous', 'next', 'ideas', 'delete'] as const) test(`${action}: emptying asks once; yes deletes, renumbers, opens directory and survives reopening`, async () => {
  const value = fixture(), original = value.books[0]!.chapters.map(c => c.id);
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume'); await app.type('id:manuscript', ''); await app.press('id:select-all');
  if (action === 'delete') await app.keyboard.press('backspace');
  else await app.press(action === 'ideas' ? 'id:selection-move-to-ideas' : `id:selection-move-${action}`);
  expect(app.texts()).toContain('当前章节已空白，是否删除');
  await app.press('id:delete-empty-chapter');
  await app.waitFor('id:new-chapter');
  expect(app.shows('id:manuscript')).toBe(false);
  const saved = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(saved.books[0].chapters.map((c: any) => c.id)).toEqual([original[0], original[2]]);
  expect(app.texts()).toContain('第2章'); expect(app.texts()).not.toContain('第3章');
  if (action === 'previous') expect(plainText(saved.books[0].chapters[0].doc)).toBe('前章\n　　正文');
  if (action === 'next') expect(plainText(saved.books[0].chapters[1].doc)).toBe('　　正文\n后章');
  if (action === 'ideas') expect(plainText(saved.books[0].ideas[0].doc)).toBe('正文');
  expect(saved.books[0].snapshots).toHaveLength(action === 'previous' || action === 'next' ? 1 : 0);
  const again = await open('./TestApp.tsx', { platform: 'android', storage: app.storage() });
  await again.waitFor('label:目录'); await again.press('label:目录');
  expect(again.shows(`id:chapter-${original[1]}`)).toBe(false);
});

test('no preserves the empty chapter without repeated prompts; fresh or reopened empty chapters never ask', async () => {
  const value = fixture();
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume'); await app.type('id:manuscript', ''); await app.press('id:select-all'); await app.keyboard.press('backspace');
  await app.press('id:keep-empty-chapter'); expect(app.shows('id:manuscript')).toBe(true);
  await app.press('id:bold'); expect(app.shows('id:empty-chapter-dialog')).toBe(false);
  await app.press('id:editor-back'); await app.press('id:open-editor');
  expect(app.shows('id:empty-chapter-dialog')).toBe(false);
  await app.type('id:manuscript', '新'); await app.press('id:select-all'); await app.keyboard.press('backspace');
  expect(app.shows('id:empty-chapter-dialog')).toBe(true); await app.press('id:keep-empty-chapter');
  await app.press('id:editor-back'); await app.press('label:目录'); await app.press('id:new-chapter');
  await app.press('id:open-editor'); expect(app.shows('id:empty-chapter-dialog')).toBe(false);
});

test('deleting the final empty chapter keeps the book, notes and history, and can create chapter one again', async () => {
  const value = fixture(), book = value.books[0]!;
  book.chapters = [book.chapters[1]!]; book.outline = document('大纲'); book.snapshots.push(snapshot(book, '原稿'));
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume'); await app.type('id:manuscript', ''); await app.press('id:select-all'); await app.keyboard.press('backspace');
  await app.press('id:delete-empty-chapter'); await app.waitFor('id:new-chapter');
  const saved = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(saved.books[0].chapters).toHaveLength(0); expect(saved.position.chapterId).toBe('');
  expect(plainText(saved.books[0].outline)).toBe('大纲'); expect(saved.books[0].snapshots).toHaveLength(1);
  const again = await open('./TestApp.tsx', { platform: 'android', storage: app.storage() });
  await again.waitFor('label:目录'); await again.press('label:目录'); await again.press('id:new-chapter');
  await again.press('id:open-editor'); expect(again.shows('id:empty-chapter-dialog')).toBe(false);
  expect(JSON.parse(again.storage()[STORAGE_KEY]!).books[0].chapters).toHaveLength(1);
});

test('large legacy history compacts during blank deletion and remains readable after reopening', async () => {
  const value = fixture(), book = value.books[0]!;
  book.chapters[0]!.doc = document('正文'.repeat(20_000));
  book.chapters[1]!.doc = document();
  for (let i = 0; i < 36; i++) book.snapshots.push(snapshot(book, `${i}`));
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('label:目录'); await app.press('label:目录'); await app.press('label:删除本章'); await app.press('label:确认删除章节');
  expect(app.shows('id:save-error')).toBe(false);
  const saved = deserializeWorkspace(app.storage()[STORAGE_KEY]!) as typeof value;
  expect(saved.books[0]!.chapters).toHaveLength(2); expect(saved.books[0]!.snapshots).toHaveLength(10);
  expect(app.storage()[STORAGE_KEY]!.length < JSON.stringify(value).length / 10).toBe(true);
  const again = await open('./TestApp.tsx', { platform: 'android', storage: app.storage() });
  await again.waitFor('label:目录'); await again.press('label:目录');
  expect(again.shows(`id:chapter-${value.position.chapterId}`)).toBe(false);
}, 90000);

test('blank chapter metadata is retained in history when confirming deletion', async () => {
  const value = fixture(), chapter = value.books[0]!.chapters[1]!;
  chapter.title = '副标题'; chapter.note = '目录备注';
  chapter.comments.push({ id: 'annotation', quote: '原文', text: '保留批注', createdAt: new Date().toISOString() });
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume'); await app.press('id:select-all'); await app.press('id:selection-move-to-ideas');
  await app.press('id:delete-empty-chapter');
  const saved = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(saved.books[0].snapshots).toHaveLength(1);
  const historical = saved.books[0].snapshots[0].chapters[1];
  expect(historical.title).toBe('副标题'); expect(historical.note).toBe('目录备注'); expect(historical.comments).toEqual(chapter.comments);
  expect(plainText(saved.books[0].ideas[0].doc)).toBe('正文');
});
