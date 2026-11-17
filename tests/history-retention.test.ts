import test from 'node:test';
import assert from 'node:assert/strict';
import { recentHistory, retainWorkspaceHistory } from '../lib/history-retention.ts';
import { initialWorkspace, createBook, document, snapshot, clone } from '../lib/model.ts';
import { archiveBook } from '../lib/book-history.ts';
import { transferChapterSelection } from '../lib/chapter-transfer.ts';

function history() {
  const book = createBook('历史');
  return Array.from({ length: 15 }, (_, i) => ({ ...snapshot(book, `第 ${i} 条`), createdAt: new Date(2026, 0, i + 1).toISOString() }));
}

test('each book and the deleted-book archive retain their own newest ten in date order', () => {
  const value = initialWorkspace(); value.books.push(createBook('第二本'));
  value.books.forEach(book => { book.snapshots = history().reverse(); });
  value.deletedBooks = history().map(h => ({ ...h, bookTitle: h.label }));
  const before = clone(value), next = retainWorkspaceHistory(value);
  for (const records of [...next.books.map(b => b.snapshots), next.deletedBooks]) {
    assert.equal(records.length, 10);
    assert.deepEqual(records.map(r => r.label), Array.from({ length: 10 }, (_, i) => `第 ${14 - i} 条`));
  }
  assert.deepEqual(value, before);
  assert.deepEqual(next.books.map(b => b.chapters), before.books.map(b => b.chapters));
});

test('same-timestamp additions keep newest insertion first without moving or mutating documents', () => {
  const records = history(); records.forEach(r => { r.createdAt = records[0]!.createdAt; });
  assert.deepEqual(recentHistory(records).map(r => r.id), records.slice(0, 10).map(r => r.id));
});

test('automatic cross-chapter history and book deletion obey the same cap', () => {
  const value = initialWorkspace(), book = value.books[0]!;
  book.chapters[0]!.doc = document('正文'); book.chapters.push(createBook('目标').chapters[0]!);
  book.snapshots = history();
  const moved = transferChapterSelection(book, book.chapters[0]!.id, 'next', book.chapters[0]!.doc, document(), 1, 3);
  assert.equal(moved.snapshots.length, 10); assert.match(moved.snapshots[0]!.label, /移动/);
  value.deletedBooks = history().map(h => ({ ...h, bookTitle: h.label }));
  const deleted = archiveBook(value, book.id);
  assert.equal(deleted.deletedBooks.length, 10); assert.equal(deleted.deletedBooks[0]!.bookTitle, book.title);
});
