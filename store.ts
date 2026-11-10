import { signal, computed, Storage, setColorScheme } from 'nsh';
import { clone, initialWorkspace, validateWorkspace, STORAGE_KEY, createBook, insertChapter, now, snapshot, parseBackup } from './lib/model.ts';
import type { Workspace, Book, RichNode, Section, Position, Annotation } from './lib/model.ts';
import { createSaveQueue } from './lib/persistence.ts';

const data = signal<Workspace>(initialWorkspace());
const ready = signal(false);
const loadError = signal('');
const saveState = signal<'saving' | 'saved' | 'error'>('saved');
const saveError = signal('');
const resume = signal<Position | null>(null);
const notice = signal('');
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
let writable = false;
const queue = createSaveQueue((text) => Storage.setItem(STORAGE_KEY, text), (state, error) => {
  saveState.set(state);
  saveError.set(error ? `保存失败：${error instanceof Error ? error.message : String(error)}。请立即导出备份。` : '');
});
export const workspace = () => data();
export const isReady = () => ready();
export const loadingError = () => loadError();
export const saving = () => saveState();
export const savingError = () => saveError();
export const resumePosition = () => resume();
export const notification = () => notice();
export const activeBook = computed(() => data().books.find((b) => b.id === data().position.bookId)!);
export const activeChapter = computed(() => activeBook().chapters.find((c) => c.id === data().position.chapterId)!);

export function notify(text: string) {
  notice.set(text);
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.set(''), 6000);
}
export async function initialize() {
  if (ready()) return;
  try {
    const raw = await Storage.getItem(STORAGE_KEY);
    if (raw !== null) {
      const loaded = validateWorkspace(JSON.parse(raw));
      data.set(loaded);
      resume.set(clone(loaded.position));
    }
    setColorScheme(data().theme);
    writable = true;
    ready.set(true);
  } catch (error) {
    loadError.set(`无法读取已保存的数据：${error instanceof Error ? error.message : String(error)}。原始数据未被覆盖，请先下载原始数据排查。`);
  }
}
export async function rawData() { return (await Storage.getItem(STORAGE_KEY)) ?? ''; }
function commit(next: Workspace) {
  if (!writable) throw new Error('数据尚未加载，无法修改。');
  data.set(next);
  void queue.save(JSON.stringify(next));
}
export function updateBook(change: (book: Book) => void) {
  const next = clone(data());
  const book = next.books.find((b) => b.id === next.position.bookId)!;
  change(book); book.updatedAt = now(); commit(next);
}
export function setPosition(position: Partial<Position>) {
  const next = { ...data(), position: { ...data().position, ...position } };
  commit(next);
}
export function selectBook(bookId: string) {
  const book = data().books.find((b) => b.id === bookId)!;
  setPosition({ bookId, chapterId: book.chapters[0]!.id, section: 'writing', anchor: 1, head: 1 });
}
export function selectSection(section: Section) { setPosition({ section, anchor: 1, head: 1 }); }
export function selectChapter(chapterId: string) { setPosition({ chapterId, section: 'writing', anchor: 1, head: 1 }); }
export function addBook(title: string) {
  const book = createBook(title);
  const next = clone(data()); next.books.push(book);
  next.position = { bookId: book.id, section: 'writing', chapterId: book.chapters[0]!.id, anchor: 1, head: 1 };
  commit(next);
}
export function addChapter(where: 'before' | 'after') {
  const next = clone(data()); const book = next.books.find((b) => b.id === next.position.bookId)!;
  const chapter = insertChapter(book, next.position.chapterId, where);
  next.position = { ...next.position, section: 'writing', chapterId: chapter.id, anchor: 1, head: 1 };
  commit(next);
}
export function deleteChapter() {
  if (activeBook().chapters.length <= 1) { notify('每本作品至少保留一章。'); return; }
  const next = clone(data()); const book = next.books.find((b) => b.id === next.position.bookId)!;
  const index = book.chapters.findIndex((c) => c.id === next.position.chapterId);
  book.snapshots.unshift(snapshot(book, '删除章节前的自动备份'));
  book.chapters.splice(index, 1); book.updatedAt = now();
  next.position = { ...next.position, chapterId: book.chapters[Math.min(index, book.chapters.length - 1)]!.id, anchor: 1, head: 1 };
  commit(next); notify('章节已删除，原正文已存为历史记录。');
}
export function updateDocument(bookId: string, section: Section, chapterId: string, doc: RichNode, selection?: { anchor: number; head: number }) {
  const current = data();
  const bookIndex = current.books.findIndex((book) => book.id === bookId);
  if (bookIndex < 0) return;
  const book = { ...current.books[bookIndex]! };
  if (section === 'writing') {
    if (!book.chapters.some((c) => c.id === chapterId)) return;
    book.chapters = book.chapters.map((c) => c.id === chapterId ? { ...c, doc: clone(doc) } : c);
  } else book[section] = clone(doc);
  book.updatedAt = now();
  const books = [...current.books]; books[bookIndex] = book;
  const matches = current.position.bookId === bookId && current.position.section === section && current.position.chapterId === chapterId;
  commit({ ...current, books, position: matches && selection ? { ...current.position, ...selection } : current.position });
}
export function saveCursor(bookId: string, section: Section, chapterId: string, anchor: number, head: number) {
  const p = data().position;
  if (p.bookId === bookId && p.section === section && p.chapterId === chapterId && (p.anchor !== anchor || p.head !== head)) setPosition({ anchor, head });
}
export function addComment(comment: Annotation) { updateBook((book) => book.chapters.find((c) => c.id === data().position.chapterId)!.comments.push(comment)); }
export function saveHistory() { updateBook((book) => book.snapshots.unshift(snapshot(book, ''))); notify('已保存当前整本正文的历史记录。'); }
export function restoreHistory(snapshotId: string) {
  const next = clone(data()); const book = next.books.find((b) => b.id === next.position.bookId)!;
  const history = book.snapshots.find((s) => s.id === snapshotId);
  if (!history) return;
  book.snapshots.unshift(snapshot(book, '恢复历史前的自动备份'));
  book.chapters = clone(history.chapters); book.updatedAt = now();
  next.position = { ...next.position, chapterId: book.chapters[0]!.id, section: 'writing', anchor: 1, head: 1 };
  commit(next); notify('历史正文已恢复，恢复前的正文已另存。');
}
export function setTheme() { const theme = data().theme === 'light' ? 'dark' : 'light'; commit({ ...data(), theme }); setColorScheme(theme); }
export function toggleComments() { commit({ ...data(), showComments: !data().showComments }); }
export function retrySave() { return queue.retry(); }
export function dismissResume() { resume.set(null); }
export function importWorkspace(text: string) {
  const incoming = parseBackup(text);
  // Imports are additive. Every imported book gets new IDs, including snapshots and comment marks,
  // so importing a backup twice cannot create ambiguous references or destroy existing drafts.
  const remap = new Map<string, string>();
  const replacement = (old: string) => { if (!remap.has(old)) remap.set(old, `${now()}-${Math.random().toString(36).slice(2)}`); return remap.get(old)!; };
  const remapNode = (node: RichNode) => { node.marks?.forEach((m) => { if (m.type === 'annotation' && typeof m.attrs?.id === 'string') m.attrs.id = replacement(m.attrs.id); }); node.content?.forEach(remapNode); };
  for (const book of incoming.books) {
    book.id = replacement(book.id);
    for (const chapters of [book.chapters, ...book.snapshots.map((s) => s.chapters)]) for (const c of chapters) {
      c.id = replacement(c.id); c.comments.forEach((comment) => { comment.id = replacement(comment.id); }); remapNode(c.doc);
    }
    book.snapshots.forEach((s) => { s.id = replacement(s.id); });
  }
  incoming.position.bookId = replacement(incoming.position.bookId);
  incoming.position.chapterId = replacement(incoming.position.chapterId);
  commit({ ...incoming, books: [...data().books, ...incoming.books] }); setColorScheme(incoming.theme);
  notify(`已导入 ${incoming.books.length} 本作品，原有作品仍保留。`);
}
