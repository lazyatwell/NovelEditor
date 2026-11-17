import { test, expect, open } from 'nsh/test';
import { STORAGE_KEY, initialWorkspace, createBook, createChapter, createCharacter, createIdea, document, validateWorkspace, plainText } from '../lib/model.ts';
import { normalizeWorkspaceManuscripts, normalizeManuscript } from '../lib/indentation.ts';
import { archiveBook } from '../lib/book-history.ts';

function fixture() {
  const value = initialWorkspace(), book = value.books[0]!;
  book.title = '雾海'; book.outline = document('大纲'); book.characters.push(createCharacter('林舟')); book.ideas.push(createIdea('结局'));
  book.chapters[0]!.title = '来信'; book.chapters[0]!.note = '目录备注'; book.chapters[0]!.doc = document('开篇正文𠮷');
  book.chapters[0]!.doc.content![0]!.content![0]!.marks = [{ type: 'bold' }, { type: 'annotation', attrs: { id: 'a' } }];
  book.chapters[0]!.comments.push({ id: 'a', quote: '开篇正文', text: '批注内容', createdAt: new Date().toISOString() });
  const last = createChapter(); last.title = '结尾'; last.doc = document('最后一章全文'); book.chapters.push(last);
  return normalizeWorkspaceManuscripts(value);
}

test('mobile: book swipe actions respect scrolling, single reveal, cancel and inactive book deletion', async () => {
  const value = fixture(), book = value.books[0]!, other = createBook('其他作品'); other.chapters[0]!.doc = normalizeManuscript(other.chapters[0]!.doc).doc; other.chapters[0]!.editableIndent = true; value.books.push(other);
  value.position.head = 3;
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('label:书架'); await app.press('label:书架');
  await app.drag(`id:book-${book.id}`, { x: 0, y: -30 }); expect(app.shows(`id:delete-book-${book.id}`)).toBe(false);
  await app.drag(`id:book-${book.id}`, { x: -95, y: 0 }); expect(app.shows(`id:delete-book-${book.id}`)).toBe(true);
  await app.drag(`id:book-${book.id}`, { x: 95, y: 0 }); expect(app.shows(`id:delete-book-${book.id}`)).toBe(false);
  await app.drag(`id:book-${book.id}`, { x: -95, y: 0 }); await app.drag(`id:book-${other.id}`, { x: -95, y: 0 });
  expect(app.shows(`id:delete-book-${book.id}`)).toBe(false);
  await app.press(`id:delete-book-${other.id}`); expect(app.texts().join(' ')).toContain('是否删除作品「其他作品」');
  await app.press('id:cancel-delete-book'); expect(app.shows(`id:delete-book-${other.id}`)).toBe(false);
  expect(validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!))).toEqual(value);
  expect(app.shows('id:section-writing')).toBe(true); expect(app.shows('id:open-editor')).toBe(false);
  await app.drag(`id:book-${other.id}`, { x: -95, y: 0 }); await app.press(`id:delete-book-${other.id}`); await app.press('id:confirm-delete-book');
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
  expect(saved.books).toEqual([book]); expect(saved.position).toEqual(value.position);
  expect(saved.deletedBooks[0]!.chapters).toEqual(other.chapters);
  expect(app.shows(`id:book-${other.id}`)).toBe(false); expect(app.shows('id:section-writing')).toBe(true);
});

test('mobile: deleting the active last book leaves an empty shelf and complete history survives restart and restoration', async () => {
  const value = fixture(), book = value.books[0]!;
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('label:书架'); await app.press('label:书架'); await app.drag(`id:book-${book.id}`, { x: -95, y: 0 });
  await app.press(`id:delete-book-${book.id}`); await app.press('id:confirm-delete-book'); await app.waitFor('id:books-empty');
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!)), history = saved.deletedBooks[0]!;
  expect(saved.books).toHaveLength(0); expect(history.chapters).toEqual(book.chapters); expect(app.shows('id:resume')).toBe(false);
  const again = await open('./TestApp.tsx', { platform: 'android', storage: app.storage() });
  await again.waitFor('id:books-empty'); await again.press('id:history'); await again.press(`id:preview-archive-${history.id}`);
  expect(again.texts()).toContain('　　开篇正文𠮷'); expect(again.texts()).toContain('　　最后一章全文');
  await again.press(`id:restore-archive-${history.id}`); await again.waitFor('id:open-editor');
  const restored = validateWorkspace(JSON.parse(again.storage()[STORAGE_KEY]!));
  expect(restored.books).toHaveLength(1); expect(restored.books[0]!.chapters).toEqual(book.chapters);
  expect(restored.books[0]!.characters).toHaveLength(0); expect(restored.books[0]!.ideas).toHaveLength(0);
  expect(restored.deletedBooks).toEqual(saved.deletedBooks);
  await again.press('id:open-editor'); await again.press('id:select-all'); await again.press('id:copy-selection');
  expect(again.clipboard()).toBe('　　开篇正文𠮷');
});

test('mobile: archive-only backups merge safely, remap annotation IDs and remain restorable after another restart', async () => {
  const source = fixture(), value = archiveBook(source, source.position.bookId), archive = value.deletedBooks[0]!;
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:books-empty'); await app.press('id:export'); await app.press('label:复制完整备份');
  await app.waitUntil(() => (app.clipboard() ?? '').includes('novel-editor-backup')); await app.press('label:关闭');
  await app.press('id:import'); await app.press('label:粘贴备份');
  await app.waitUntil(() => (app.value('id:import-content') ?? '').includes('novel-editor-backup')); await app.press('id:confirm-import');
  expect(validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!)).books).toHaveLength(0);
  await app.press('id:new-book'); await app.type('id:new-book-title', '保留的作品'); await app.press('id:create-book');
  await app.press('label:书架'); await app.press('id:import'); await app.press('label:粘贴备份');
  await app.waitUntil(() => (app.value('id:import-content') ?? '').includes('novel-editor-backup')); await app.press('id:confirm-import');
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!)), imported = saved.deletedBooks[0]!;
  expect(saved.books).toHaveLength(1); expect(saved.books[0]!.title).toBe('保留的作品'); expect(saved.deletedBooks).toHaveLength(3);
  expect(imported.id === archive.id).toBe(false); expect(imported.chapters[0]!.id === archive.chapters[0]!.id).toBe(false);
  const comment = imported.chapters[0]!.comments[0]!;
  expect(comment.id === 'a').toBe(false); expect(imported.chapters[0]!.doc.content![0]!.content!.find(node => node.marks?.some(mark => mark.type === 'annotation'))!.marks!.find(mark => mark.type === 'annotation')!.attrs!.id).toBe(comment.id);
  const again = await open('./TestApp.tsx', { platform: 'android', storage: app.storage() });
  await again.waitFor('label:历史'); await again.press('label:历史'); await again.press(`id:restore-archive-${imported.id}`);
  const restored = validateWorkspace(JSON.parse(again.storage()[STORAGE_KEY]!));
  expect(restored.books).toHaveLength(2); expect(restored.books[0]).toEqual(saved.books[0]); expect(restored.books[1]!.chapters).toEqual(imported.chapters);
}, 90000);

test('mobile: deletion archives the most recent editor changes and selects a remaining book without opening its body', async () => {
  const value = initialWorkspace(), first = value.books[0]!, other = createBook('下一部'); value.books.push(other);
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor'); await app.type('id:manuscript', '刚输入的最后一句'); await app.press('id:editor-back');
  await app.press('label:书架'); await app.drag(`id:book-${first.id}`, { x: -95, y: 0 }); await app.press(`id:delete-book-${first.id}`); await app.press('id:confirm-delete-book');
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
  expect(plainText(saved.deletedBooks[0]!.chapters[0]!.doc)).toBe('　　刚输入的最后一句'); expect(saved.position.bookId).toBe(other.id);
  expect(app.shows('id:open-editor')).toBe(false); expect(app.shows('id:section-writing')).toBe(true);
  await app.press('id:section-writing'); expect(app.shows('id:open-editor')).toBe(true);
});

test('an empty desktop shelf can create a new book without stale chapter or note panels', async () => {
  const value = initialWorkspace(), empty = archiveBook(value, value.position.bookId);
  const app = await open('./TestApp.tsx', { platform: 'windows', width: 1440, height: 900, storage: { [STORAGE_KEY]: JSON.stringify(empty) } });
  await app.waitFor('id:books-empty'); expect(app.shows('id:book-title')).toBe(false); expect(app.shows('id:open-editor')).toBe(false);
  await app.press('id:new-book'); await app.type('id:new-book-title', '新作品'); await app.press('id:create-book');
  await app.waitFor('id:book-title'); expect(app.value('id:book-title')).toBe('新作品');
  expect(validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!)).deletedBooks).toEqual(empty.deletedBooks);
});
