import { clone, id, validateWorkspace } from './model.ts';
import type { Book, Chapter, DeletedBookHistory, Position, Snapshot, Workspace } from './model.ts';
import { checksum } from './file-storage.ts';
import { recentHistory } from './history-retention.ts';
import { nodeSize } from './search.ts';
import { defaultTheme } from './themes.ts';

export interface Version {
  rev: number;
  value: string | null;
  at: number;
}
export type Versions = Record<string, Version>;
export interface LocalChange {
  key: string;
  base: number;
  value: string | null;
}
export interface Flight {
  opId: string;
  epoch: string;
  changes: LocalChange[];
  books: Record<string, number>;
  /** Local only. Keep the conflict until this operation is acknowledged and pulled. */
  resolves?: string;
}
export interface SavedConflict {
  id: string;
  when: string;
  draft: string;
  keys: string[];
  /** Reverse delta to the common ancestor, or null after a server reset.
   * Older profiles omit this field and kept the cloud on screen. */
  before?: Versions | null;
}
export interface Profile {
  format: 1;
  fullThemeSync?: boolean;
  workspace: string;
  base: Versions;
  epoch: string;
  cursor: number;
  flight: Flight | null;
  conflicts: SavedConflict[];
  imported: Record<string, string>;
  lastSync: string;
}
export const objectKey = (...parts: string[]) =>
  JSON.stringify(parts)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
export const emptyPosition = (): Position => ({
  bookId: '',
  section: 'writing',
  chapterId: '',
  characterId: '',
  ideaId: '',
  anchor: 1,
  head: 1,
});
export const emptyShelf = (): Workspace => ({
  version: 4,
  manuscriptIndentRepair: 1,
  books: [],
  deletedBooks: [],
  theme: defaultTheme,
  showComments: true,
  position: emptyPosition(),
});
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item,
  );
}
function read<T>(base: Versions, parts: string[], fallback: T): T {
  const value = base[objectKey(...parts)]?.value;
  return value == null ? fallback : (JSON.parse(value) as T);
}
export interface Bookmark {
  position: Position;
  source: string;
  label: string;
}
export function safePosition(books: Book[], value: Position): Position {
  const book = books.find((b) => b.id === value.bookId) ?? books[0];
  if (!book) return emptyPosition();
  const p = book.id === value.bookId ? { ...value } : { ...emptyPosition(), bookId: book.id };
  if (!book.chapters.some((c) => c.id === p.chapterId)) {
    p.chapterId = book.chapters[0]?.id ?? '';
    p.anchor = p.head = 1;
  }
  if (!book.ideas.some((c) => c.id === p.ideaId)) p.ideaId = '';
  if (!book.characters.some((c) => c.id === p.characterId)) p.characterId = '';
  const doc = positionDocument(books, p);
  const end = doc ? Math.max(1, nodeSize(doc) - 2) : 1;
  p.anchor = Math.min(p.anchor, end);
  p.head = Math.min(p.head, end);
  return p;
}
function positionDocument(books: Book[], p: Position) {
  const b = books.find((book) => book.id === p.bookId);
  return p.section === 'writing'
    ? b?.chapters.find((c) => c.id === p.chapterId)?.doc
    : p.section === 'ideas'
      ? b?.ideas.find((c) => c.id === p.ideaId)?.doc
      : p.section === 'characters'
        ? b?.characters.find((c) => c.id === p.characterId)?.doc
        : b?.outline;
}
function positionStamp(books: Book[], p: Position) {
  const doc = positionDocument(books, p);
  return doc ? checksum(canonical(doc)) : '';
}
export function resumeBookmark(books: Book[], point: Bookmark): Position {
  const p = safePosition(books, point.position);
  if (positionStamp(books, p) !== point.source) p.anchor = p.head = 1;
  return p;
}
function wireChapter(chapter: Chapter): Chapter {
  return chapter.comments.length
    ? {
        ...chapter,
        comments: chapter.comments.map((c) => ({ ...c, createdAt: new Date(c.createdAt).toISOString() })),
      }
    : chapter;
}
function wireHistory<T extends Snapshot>(history: T): T {
  return {
    ...history,
    createdAt: new Date(history.createdAt).toISOString(),
    chapters: history.chapters.map(wireChapter),
  };
}
export function flatten(
  ws: Workspace,
  base: Versions,
  device: string,
  label: string,
): Record<string, string> {
  const values: Record<string, string> = {};
  const set = (parts: string[], value: unknown) => {
    values[objectKey(...parts)] = canonical(value);
  };
  set(
    ['shelf'],
    ws.books.map((b) => b.id),
  );
  set(['theme'], ws.theme);
  set(['comments'], ws.showComments);
  set(['position', device], { position: ws.position, source: positionStamp(ws.books, ws.position), label });
  for (const b of ws.books) {
    const origin = read(base, ['book', b.id], { originUpdated: b.updatedAt });
    set(['book', b.id], {
      id: b.id,
      title: b.title,
      description: b.description,
      originUpdated: new Date(origin.originUpdated).toISOString(),
    });
    set(['order', b.id], {
      chapters: b.chapters.map((c) => c.id),
      characters: b.characters.map((c) => c.id),
      ideas: b.ideas.map((c) => c.id),
    });
    set(['outline', b.id], b.outline);
    for (const c of b.chapters) set(['chapter', b.id, c.id], wireChapter(c));
    for (const c of b.characters) set(['character', b.id, c.id], c);
    for (const c of b.ideas) set(['idea', b.id, c.id], c);
    for (const c of b.snapshots) set(['snapshot', b.id, c.id], wireHistory(c));
    for (const [chapter, count] of Object.entries(b.ideaMoveCounts)) set(['counter', b.id, chapter], count);
  }
  for (const history of ws.deletedBooks) set(['archive', history.id], wireHistory(history));
  return values;
}
export function pending(values: Record<string, string>, base: Versions, device: string): LocalChange[] {
  const result: LocalChange[] = [];
  for (const key of new Set([...Object.keys(values), ...Object.keys(base)])) {
    const [kind, owner] = JSON.parse(key) as string[];
    if (kind === 'position' && owner !== device) continue;
    const value = values[key] ?? null,
      previous = base[key];
    if ((previous?.value ?? null) !== value) result.push({ key, base: previous?.rev ?? 0, value });
  }
  return result;
}
export function bookHead(base: Versions, book: string) {
  let rev = 0;
  for (const [key, entry] of Object.entries(base)) {
    const [kind, parent] = JSON.parse(key) as string[];
    if (parent === book && kind !== 'position' && kind !== 'archive') rev = Math.max(rev, entry.rev);
  }
  return rev;
}
export function guards(changes: LocalChange[], base: Versions) {
  const result: Record<string, number> = Object.create(null);
  for (const c of changes) {
    const [kind, book] = JSON.parse(c.key) as [string, string];
    if (
      (kind === 'book' && c.value === null) ||
      (kind === 'snapshot' && c.value !== null && !(book in result))
    ) {
      result[book] = bookHead(base, book);
    }
  }
  return result;
}
export function hydrate(base: Versions, device: string, localPosition?: Position): Workspace {
  const ws = emptyShelf();
  const grouped = new Map<string, { key: string[]; entry: Version }[]>();
  for (const [k, entry] of Object.entries(base))
    if (entry.value !== null) {
      const key: string[] = JSON.parse(k);
      const group = key[1] ?? '';
      let rows = grouped.get(group);
      if (!rows) grouped.set(group, (rows = []));
      rows.push({ key, entry });
      if (key[0] === 'archive') ws.deletedBooks.push(JSON.parse(entry.value) as DeletedBookHistory);
    }
  ws.deletedBooks = recentHistory(ws.deletedBooks);
  ws.theme = read(base, ['theme'], defaultTheme);
  ws.showComments = read(base, ['comments'], true);
  for (const bookId of read<string[]>(base, ['shelf'], [])) {
    const meta = read<{ id: string; title: string; description: string; originUpdated: string } | null>(
      base,
      ['book', bookId],
      null,
    );
    if (!meta) throw new Error('云端书架引用了缺失的作品，已保留本机稿。');
    const order = read(base, ['order', bookId], {
      chapters: [] as string[],
      characters: [] as string[],
      ideas: [] as string[],
    });
    function items<T>(kind: string, ids: string[]): T[] {
      return ids.map((key) => {
        const value = read<T | null>(base, [kind, bookId, key], null);
        if (!value) throw new Error('云端目录引用缺失，已保留本机稿。');
        return value;
      });
    }
    const book: Book = {
      id: bookId,
      title: meta.title,
      description: meta.description,
      updatedAt: meta.originUpdated,
      outline: read(base, ['outline', bookId], { type: 'doc', content: [{ type: 'paragraph' }] }),
      chapters: items('chapter', order.chapters),
      characters: items('character', order.characters),
      ideas: items('idea', order.ideas),
      ideaMoveCounts: Object.create(null),
      snapshots: [],
    };
    for (const { key, entry } of grouped.get(bookId) ?? []) {
      if (key[0] === 'snapshot') book.snapshots.push(JSON.parse(entry.value!) as Snapshot);
      if (key[0] === 'counter') book.ideaMoveCounts[key[2]!] = JSON.parse(entry.value!) as number;
      if (entry.at > Date.parse(book.updatedAt)) book.updatedAt = new Date(entry.at).toISOString();
    }
    book.snapshots = recentHistory(book.snapshots);
    ws.books.push(book);
  }
  ws.position = safePosition(
    ws.books,
    localPosition ?? read<Bookmark | null>(base, ['position', device], null)?.position ?? emptyPosition(),
  );
  return validateWorkspace(ws);
}
/** The new account shelf can already be edited while its first cloud snapshot is in flight. */
export function reconcileFirstPull(ws: Workspace, cloud: Versions, device: string, label: string) {
  const blank = emptyShelf();
  if (!ws.books.length && canonical(ws) === canonical(blank))
    return { workspace: hydrate(cloud, device), clashes: [] as string[] };

  // Default values displayed on the empty shelf are not edits. Compare them with cloud
  // records that exist, leaving missing records absent so new local content can be pushed.
  const base: Versions = {};
  for (const [key, value] of Object.entries(flatten(blank, {}, device, label))) {
    if (cloud[key]?.value != null) base[key] = { value, rev: 0, at: 0 };
  }
  return reconcile(ws, base, cloud, device, label);
}

export function acknowledgedBase(old: Versions, accepted?: Flight | null) {
  const previous: Versions = { ...old };
  for (const c of accepted?.changes ?? [])
    previous[c.key] = { value: c.value, rev: old[c.key]?.rev ?? 0, at: 0 };
  return previous;
}

export function previousValues(previous: Versions, cloud: Versions): Versions {
  const before: Versions = {};
  for (const key of new Set([...Object.keys(previous), ...Object.keys(cloud)])) {
    if ((previous[key]?.value ?? null) !== (cloud[key]?.value ?? null))
      before[key] = previous[key] ?? { value: null, rev: 0, at: 0 };
  }
  return before;
}

/** Rebase a whole local save together. Its recoverable draft includes both halves of cross-chapter moves. */
export function reconcile(
  ws: Workspace,
  old: Versions,
  fresh: Versions,
  device: string,
  label: string,
  accepted?: Flight | null,
) {
  const previous = acknowledgedBase(old, accepted);
  const delta = pending(flatten(ws, previous, device, label), previous, device);
  const clashes = delta.filter((c) => {
    const was = previous[c.key]?.value ?? null,
      now = fresh[c.key]?.value ?? null;
    const [kind, book] = JSON.parse(c.key) as string[];
    if (kind === 'theme' || kind === 'comments' || kind === 'position') return false;
    if (
      book &&
      kind !== 'archive' &&
      kind !== 'book' &&
      c.value !== null &&
      old[objectKey('book', book)]?.value &&
      !fresh[objectKey('book', book)]?.value
    )
      return true;
    return now !== was && now !== c.value;
  });
  for (const [b, rev] of Object.entries(guards(delta, old)))
    if (bookHead(fresh, b) !== rev && !accepted) {
      const c = delta.find((c) => JSON.parse(c.key)[1] === b);
      if (c) clashes.push(c);
    }
  const merged: Versions = { ...fresh };
  if (!clashes.length)
    for (const c of delta) {
      const [kind] = JSON.parse(c.key);
      if ((kind === 'theme' || kind === 'comments') && previous[c.key]?.value !== fresh[c.key]?.value)
        continue;
      merged[c.key] = { rev: fresh[c.key]?.rev ?? 0, value: c.value, at: 0 };
    }
  return {
    workspace: hydrate(merged, device, ws.position),
    clashes: clashes.length ? delta.map((c) => c.key) : [],
  };
}
export function copyBook(source: Book, ids = new Map<string, string>()): Book {
  const book = clone(source);
  const fresh = (v: string) => {
    let result = ids.get(v);
    if (!result) {
      result = id();
      ids.set(v, result);
    }
    return result;
  };
  function walk(node: Chapter['doc']) {
    for (const mark of node.marks ?? [])
      if (mark.type === 'annotation' && typeof mark.attrs?.id === 'string')
        mark.attrs.id = fresh(mark.attrs.id);
    node.content?.forEach(walk);
  }
  function remapChapter(ch: Chapter) {
    ch.id = fresh(ch.id);
    ch.comments.forEach((c) => {
      c.id = fresh(c.id);
    });
    walk(ch.doc);
  }
  book.id = fresh(book.id);
  book.ideaMoveCounts = Object.fromEntries(
    Object.entries(book.ideaMoveCounts).map(([k, v]) => [fresh(k), v]),
  );
  walk(book.outline);
  book.chapters.forEach(remapChapter);
  for (const entry of [...book.characters, ...book.ideas]) {
    entry.id = fresh(entry.id);
    walk(entry.doc);
  }
  book.snapshots.forEach((s) => {
    s.id = fresh(s.id);
    s.chapters.forEach(remapChapter);
  });
  return book;
}
