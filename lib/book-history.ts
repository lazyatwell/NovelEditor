import { clone, createBook, snapshot } from './model.ts';
import type { Book, Position, Workspace } from './model.ts';
import { recentHistory } from './history-retention.ts';

function positionFor(book?: Book): Position {
  return { bookId: book?.id ?? '', chapterId: book?.chapters[0]?.id ?? '', section: 'writing', characterId: '', ideaId: '', anchor: 1, head: 1 };
}

/** Archive the complete current manuscript and remove its book in one workspace update. */
export function archiveBook(workspace: Workspace, bookId: string): Workspace {
  const index = workspace.books.findIndex((book) => book.id === bookId);
  if (index < 0) return workspace;
  const next = clone(workspace), book = next.books[index]!;
  next.deletedBooks.unshift({ ...snapshot(book, '删除作品时的完整正文'), bookTitle: book.title });
  next.deletedBooks = recentHistory(next.deletedBooks);
  next.books.splice(index, 1);
  if (next.position.bookId === bookId) next.position = positionFor(next.books[Math.min(index, next.books.length - 1)]);
  return next;
}

/** Restoration adds a new book; existing books and the retained history are untouched. */
export function restoreDeletedBook(workspace: Workspace, historyId: string): Workspace {
  const history = workspace.deletedBooks.find((item) => item.id === historyId);
  if (!history) return workspace;
  if (workspace.books.length >= 500) throw new Error('书架最多保存 500 本作品，请整理后再恢复。');
  const next = clone(workspace), book = createBook(history.bookTitle);
  book.chapters = clone(history.chapters);
  next.books.push(book);
  next.position = positionFor(book);
  return next;
}
