import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveBook, restoreDeletedBook } from '../lib/book-history.ts';
import { initialWorkspace, createBook, createChapter, createCharacter, createIdea, document, clone, validateWorkspace, backup, parseBackup } from '../lib/model.ts';
import { exportHTML } from '../lib/export.ts';

function fixture() {
  const value = initialWorkspace(), book = value.books[0]!;
  book.title = '雾海'; book.chapters.push(createChapter());
  book.chapters[0]!.title = '来信'; book.chapters[0]!.note = '目录备注';
  book.chapters[0]!.doc = document('第一段\n第二段𠮷');
  book.chapters[0]!.doc.content![0]!.content![0]!.marks = [{ type: 'bold' }, { type: 'annotation', attrs: { id: 'note' } }];
  book.chapters[0]!.comments.push({ id: 'note', quote: '第一段', text: '完整批注', createdAt: new Date().toISOString() });
  book.chapters[1]!.title = '重逢'; book.chapters[1]!.doc = document('完整结尾');
  book.outline = document('不保留的大纲'); book.characters.push(createCharacter('人物')); book.ideas.push(createIdea('待定'));
  return value;
}

test('deleting a book atomically retains every chapter, format, note and annotation independently', () => {
  const value = fixture(), before = clone(value), book = value.books[0]!;
  const next = archiveBook(value, book.id), history = next.deletedBooks[0]!;
  assert.deepEqual(value, before); assert.equal(next.books.length, 0);
  assert.equal(history.bookTitle, '雾海'); assert.deepEqual(history.chapters, book.chapters);
  assert.ok(Number.isFinite(Date.parse(history.createdAt)));
  assert.equal('outline' in history, false); assert.equal('characters' in history, false); assert.equal('ideas' in history, false);
  book.chapters[0]!.doc = document('后续改动'); assert.deepEqual(history.chapters, before.books[0]!.chapters);
  assert.deepEqual(validateWorkspace(next), next); assert.deepEqual(parseBackup(backup(next)), next);
});

test('deleting an inactive book preserves the selected book and cursor without touching its contents', () => {
  const value = fixture(), other = createBook('另一部作品'); value.books.push(other); value.position.anchor = 3; value.position.head = 4;
  const next = archiveBook(value, other.id);
  assert.deepEqual(next.position, value.position); assert.deepEqual(next.books, [value.books[0]]);
  assert.equal(next.deletedBooks[0]!.bookTitle, other.title);
  assert.equal(archiveBook(next, other.id), next);
});

test('deleting the selected book selects a valid neighbor, then leaves a truly empty shelf', () => {
  const value = fixture(), other = createBook('相邻作品'); value.books.push(other);
  value.position.section = 'ideas'; value.position.ideaId = value.books[0]!.ideas[0]!.id;
  const next = archiveBook(value, value.position.bookId);
  assert.equal(next.position.bookId, other.id); assert.equal(next.position.chapterId, other.chapters[0]!.id);
  assert.equal(next.position.ideaId, ''); assert.equal(next.position.section, 'writing');
  const empty = archiveBook(next, other.id);
  assert.deepEqual(empty.books, []); assert.deepEqual(empty.position, { bookId: '', chapterId: '', characterId: '', ideaId: '', section: 'writing', anchor: 1, head: 1 });
  assert.equal(empty.deletedBooks.length, 2); assert.deepEqual(validateWorkspace(empty), empty);
});

test('restoring a deleted manuscript adds an independent book and retains the archive', () => {
  const original = fixture(), next = archiveBook(original, original.position.bookId), history = next.deletedBooks[0]!;
  next.books.push(createBook('现有作品')); next.position.bookId = next.books[0]!.id; next.position.chapterId = next.books[0]!.chapters[0]!.id;
  const restored = restoreDeletedBook(next, history.id);
  assert.equal(restored.books.length, 2); assert.deepEqual(restored.books[0], next.books[0]);
  assert.equal(restored.books[1]!.title, history.bookTitle); assert.notEqual(restored.books[1]!.id, original.books[0]!.id);
  assert.deepEqual(restored.books[1]!.chapters, original.books[0]!.chapters);
  assert.deepEqual(restored.books[1]!.characters, []); assert.deepEqual(restored.books[1]!.ideas, []);
  restored.books[1]!.chapters[0]!.doc = document('新稿'); assert.deepEqual(restored.deletedBooks, next.deletedBooks);
  assert.equal(restoreDeletedBook(next, 'missing'), next); assert.deepEqual(validateWorkspace(restored), restored);
});

test('version 3 migrates to empty independent history without changing existing book data', () => {
  const legacy: any = fixture(); legacy.version = 3; delete legacy.deletedBooks;
  const before = clone(legacy), migrated = validateWorkspace(legacy);
  assert.equal(migrated.version, 4); assert.deepEqual(migrated.deletedBooks, []);
  assert.deepEqual(migrated.books, legacy.books); assert.deepEqual(migrated.position, legacy.position); assert.deepEqual(legacy, before);
});

test('malformed deleted history and stale empty shelf positions are rejected before import', () => {
  const source = fixture(), value = archiveBook(source, source.position.bookId);
  const changes = [
    (v: any) => { delete v.deletedBooks; }, (v: any) => { v.deletedBooks[0].chapters = null; },
    (v: any) => { v.deletedBooks[0].chapters[0].doc = {}; }, (v: any) => { v.deletedBooks[0].createdAt = 'bad'; },
    (v: any) => { v.deletedBooks.push(clone(v.deletedBooks[0])); }, (v: any) => { delete v.deletedBooks[0].bookTitle; },
    (v: any) => { v.position.bookId = source.position.bookId; }, (v: any) => { v.position.ideaId = 'missing'; },
  ];
  for (const change of changes) { const bad = clone(value); change(bad); assert.throws(() => validateWorkspace(bad)); }
});

test('a book with an empty directory can be archived and restored without creating a replacement chapter', () => {
  const value = initialWorkspace(); value.books[0]!.chapters = []; value.position.chapterId = '';
  const archived = archiveBook(value, value.position.bookId);
  assert.deepEqual(validateWorkspace(archived), archived);
  const restored = restoreDeletedBook(archived, archived.deletedBooks[0]!.id);
  assert.deepEqual(validateWorkspace(restored), restored);
  assert.equal(restored.books[0]!.chapters.length, 0);
  assert.equal(restored.position.chapterId, '');
});

test('archived HTML contains every chapter and its original formatting and optional annotations', () => {
  const value = fixture(), history = archiveBook(value, value.position.bookId).deletedBooks[0]!;
  const html = exportHTML(createBook(history.bookTitle), 'writing', true, history);
  assert.match(html, /第1章 来信/); assert.match(html, /第2章 重逢/); assert.match(html, /<strong>/);
  assert.match(html, /第二段𠮷/); assert.match(html, /完整结尾/); assert.match(html, /完整批注/);
  assert.doesNotMatch(html, /不保留的大纲|目录备注/);
  assert.doesNotMatch(exportHTML(createBook(history.bookTitle), 'writing', false, history), /完整批注|data-comment/);
});
