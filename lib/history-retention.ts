import type { Snapshot, Workspace } from './model.ts';

export const HISTORY_LIMIT = 10;
/** Stable ordering: newly prepended records win ties, including coarse device clocks. */
export function recentHistory<T extends Snapshot>(records: T[]): T[] {
  return records.map((record, index) => ({ record, index }))
    .sort((a, b) => Date.parse(b.record.createdAt) - Date.parse(a.record.createdAt) || a.index - b.index)
    .slice(0, HISTORY_LIMIT).map(item => item.record);
}
export function retainWorkspaceHistory(workspace: Workspace): Workspace {
  const keep = <T extends Snapshot>(items: T[]): T[] => {
    const next = recentHistory(items);
    return next.length === items.length && next.every((item, index) => item === items[index]) ? items : next;
  };
  const books = workspace.books.map(book => {
    const snapshots = keep(book.snapshots);
    return snapshots === book.snapshots ? book : { ...book, snapshots };
  });
  return { ...workspace, books, deletedBooks: keep(workspace.deletedBooks) };
}
