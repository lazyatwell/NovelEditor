import type { Workspace, Chapter } from './model.ts';

const FORMAT = 'novel-editor-storage';

/** Store identical chapter revisions once, without pruning any history or changing JSON exports. */
export function serializeWorkspace(workspace: Workspace): string {
  const raw = JSON.stringify(workspace);
  if (raw.length < 256 * 1024) return raw;
  const pool: Chapter[] = [], indexes = new Map<string, number>();
  const chapters = (items: Chapter[]) => items.map(chapter => {
    const key = JSON.stringify(chapter);
    let index = indexes.get(key);
    if (index === undefined) { index = pool.length; indexes.set(key, index); pool.push(chapter); }
    return index;
  });
  const packed = JSON.stringify({ format: FORMAT, version: 1, workspace: {
    ...workspace,
    books: workspace.books.map(book => ({ ...book, chapters: chapters(book.chapters),
      snapshots: book.snapshots.map(history => ({ ...history, chapters: chapters(history.chapters) })) })),
    deletedBooks: workspace.deletedBooks.map(history => ({ ...history, chapters: chapters(history.chapters) })),
  }, chapters: pool });
  return packed.length < raw.length ? packed : raw;
}

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Decode the private storage envelope; the caller still validates/migrates the workspace. */
export function deserializeWorkspace(text: string): unknown {
  const value: unknown = JSON.parse(text);
  if (!record(value) || value.format !== FORMAT) return value;
  const invalid = () => new Error('工作区存储格式或章节引用损坏');
  if (value.version !== 1 || !record(value.workspace) || !Array.isArray(value.chapters)) throw invalid();
  const pool = value.chapters, workspace = value.workspace;
  const expand = (item: unknown) => {
    if (!record(item) || !Array.isArray(item.chapters)) throw invalid();
    return { ...item, chapters: item.chapters.map(index => {
      if (!Number.isSafeInteger(index) || index < 0 || index >= pool.length || !record(pool[index])) throw invalid();
      // Each historical revision must remain independent after restoring it.
      return JSON.parse(JSON.stringify(pool[index]));
    }) };
  };
  if (!Array.isArray(workspace.books) || !Array.isArray(workspace.deletedBooks)) throw invalid();
  return { ...workspace, books: workspace.books.map(book => {
    if (!record(book) || !Array.isArray(book.snapshots)) throw invalid();
    return { ...expand(book), snapshots: book.snapshots.map(expand) };
  }), deletedBooks: workspace.deletedBooks.map(expand) };
}
