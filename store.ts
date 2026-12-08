import { signal, computed, setColorScheme, setTheme as setAppTheme, host, platform } from 'nsh';
import { themeTokens, type Theme } from './lib/themes.ts';
import { clone, initialWorkspace, createBook, createChapter, createCharacter, characterName, createIdea, createMovedIdea, ideaTitle, insertChapter, now, snapshot, parseBackup, isBlankDocument } from './lib/model.ts';
import type { Workspace, Book, RichNode, Section, Position, Annotation } from './lib/model.ts';
import { createAutosave, type SaveState } from './lib/persistence.ts';
import { archiveBook, restoreDeletedBook as restoreArchivedBook } from './lib/book-history.ts';
import { normalizeWorkspaceManuscripts } from './lib/indentation.ts';
import { transferChapterSelection, type ChapterDirection } from './lib/chapter-transfer.ts';
import { replaceInDocument, type ReplacementRequest } from './lib/search.ts';
import { serializeWorkspace } from './lib/workspace-storage.ts';
import { readGuestWorkspace, workspaceStorage } from './lib/storage.ts';
import { retainWorkspaceHistory } from './lib/history-retention.ts';
import { createAccountController } from './lib/account-controller.ts';

const data = signal<Workspace>(initialWorkspace());
const ready = signal(false);
function applyTheme(theme: Theme) {
  const colors = themeTokens(theme);
  const scheme = theme === 'dark' ? 'dark' : 'light';
  setAppTheme({ cssVars: { theme: colors } });
  setColorScheme(scheme);
  if (platform.os === 'web') {
    void host.call('appearance.apply', { background: colors.background, scheme }).catch(() => {});
  }
}
function displayWorkspace(next: Workspace) {
  // Native installs the manifest during mount. Apply even the default palette on the first restored workspace.
  if (!ready() || data().theme !== next.theme) applyTheme(next.theme);
  data.set(next);
}
const loadError = signal('');
const saveState = signal<SaveState>('saved');
const saveError = signal('');
const resume = signal<Position | null>(null);
const notice = signal('');
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
let writable = false;
let initializing: Promise<void> | undefined;
const autosave = createAutosave(() => serializeWorkspace(data()), (text): Promise<void> => account.save(text), (state, error) => {
  saveState.set(state);
  if (state === 'saved') saveError.set('');
  if (state === 'error') {
    const detail = error instanceof Error ? error.message : String(error);
    const quota = /quota|storage\s*is\s*full|配额/i.test(detail);
    saveError.set(quota ? '保存失败：设备或浏览器可用存储不足，最新改动尚未写入。请立即导出完整备份；释放空间后再重试。'
      : `保存失败：${detail}。当前改动尚未写入，请重试或立即导出完整备份。`);
  }
});
export const workspace = () => data();
export const editorGeneration = signal(0);
export const emptyChapterPrompt = signal<{ bookId: string; chapterId: string } | null>(null);
export const historySaving = signal(false);
export const editorOpen = signal(false);
export const account = createAccountController({
  view: () => data(), flush: (): Promise<boolean> => autosave.flush(), editing: () => editorOpen(),
  display(next, switching) {
    const before = activeChapter();
    displayWorkspace(next);
    if (switching) { dismissEmptyChapter(); resume.set(next.books.length ? clone(next.position) : null); }
    if (switching || before?.id !== activeChapter()?.id || JSON.stringify(before?.doc) !== JSON.stringify(activeChapter()?.doc)) editorGeneration.update(v => v + 1);
  },
});
export function dismissEmptyChapter() { emptyChapterPrompt.set(null); }
function checkEmptiedChapter(bookId: string, chapterId: string, before: RichNode, after: RichNode) {
  const p = data().position;
  if (p.bookId !== bookId || p.chapterId !== chapterId || p.section !== 'writing') return;
  if (!isBlankDocument(before) && isBlankDocument(after)) emptyChapterPrompt.set({ bookId, chapterId });
  else if (!isBlankDocument(after)) dismissEmptyChapter();
}
export const isReady = () => ready();
export const loadingError = () => loadError();
export const saving = () => saveState();
export const savingError = () => saveError();
export const resumePosition = () => resume();
export const notification = () => notice();
export const activeBook = computed(() => data().books.find((b) => b.id === data().position.bookId)!);
export const activeChapter = computed(() => activeBook()?.chapters.find((c) => c.id === data().position.chapterId)!);
export const activeCharacter = computed(() => activeBook()?.characters.find((c) => c.id === data().position.characterId));
export const activeIdea = computed(() => activeBook()?.ideas.find((item) => item.id === data().position.ideaId));

export function notify(text: string) {
  notice.set(text);
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.set(''), 6000);
}
export function initialize(): Promise<void> {
  return initializing ??= loadWorkspace().finally(() => { initializing = undefined; });
}
async function loadWorkspace() {
  if (ready()) return;
  loadError.set('');
  try {
    if (await account.restore()) { writable = true; ready.set(true); return; }
    applyTheme(data().theme);
    const loaded = await readGuestWorkspace();
    if (loaded !== null) {
      displayWorkspace(loaded);
      resume.set(loaded.books.length ? clone(loaded.position) : null);
    } else displayWorkspace(normalizeWorkspaceManuscripts(data()));
    writable = true;
    ready.set(true);
  } catch (error) {
    loadError.set(`无法读取已保存的数据：${error instanceof Error ? error.message : String(error)}。原始数据未被覆盖，请先下载原始数据排查。`);
  }
}
export async function rawData() { const draft = await account.recover(); if (draft !== null) return draft; const storage = workspaceStorage(); return storage.recover ? storage.recover() : (await storage.read()) ?? ''; }
function commit(next: Workspace, deferred = false) {
  if (!writable) throw new Error('数据尚未加载，无法修改。');
  // Editor documents are already normalized; cursor-only changes need no whole-workspace walk.
  if (!deferred) next = retainWorkspaceHistory(normalizeWorkspaceManuscripts(next));
  account.markChanged();
  displayWorkspace(next);
  autosave.changed();
  return deferred ? Promise.resolve(false) : autosave.flush();
}
export function updateBook(change: (book: Book) => void) {
  const next = clone(data());
  const book = next.books.find((b) => b.id === next.position.bookId)!;
  change(book); book.updatedAt = now(); return commit(next);
}
export function setPosition(position: Partial<Position>) {
  dismissEmptyChapter();
  const next = { ...data(), position: { ...data().position, ...position } };
  commit(next);
}
export function selectBook(bookId: string) {
  const book = data().books.find((b) => b.id === bookId)!;
  setPosition({ bookId, chapterId: book.chapters[0]?.id ?? '', characterId: '', ideaId: '', section: 'writing', anchor: 1, head: 1 });
}
export function selectSection(section: Section) { setPosition({ section, characterId: '', ideaId: '', anchor: 1, head: 1 }); }
export function selectChapter(chapterId: string) { setPosition({ chapterId, characterId: '', ideaId: '', section: 'writing', anchor: 1, head: 1 }); }
export function selectCharacter(characterId: string) {
  if (!activeBook().characters.some((c) => c.id === characterId)) return;
  setPosition({ section: 'characters', characterId, ideaId: '', anchor: 1, head: 1 });
}
export function addCharacter(name: string) {
  const character = createCharacter(name);
  const next = clone(data()); const book = next.books.find((b) => b.id === next.position.bookId)!;
  book.characters.push(character); book.updatedAt = now();
  next.position = { ...next.position, section: 'characters', characterId: character.id, ideaId: '', anchor: 1, head: 1 };
  commit(next);
}
export function renameCharacter(characterId: string, name: string) {
  const trimmed = characterName(name);
  updateBook((book) => { const character = book.characters.find((c) => c.id === characterId); if (character) character.name = trimmed; });
}
export function selectIdea(ideaId: string) {
  if (!activeBook().ideas.some((item) => item.id === ideaId)) return;
  setPosition({ section: 'ideas', ideaId, characterId: '', anchor: 1, head: 1 });
}
export function addIdea(title: string) {
  const idea = createIdea(title);
  const next = clone(data()); const book = next.books.find((b) => b.id === next.position.bookId)!;
  book.ideas.push(idea); book.updatedAt = now();
  next.position = { ...next.position, section: 'ideas', ideaId: idea.id, characterId: '', anchor: 1, head: 1 };
  commit(next);
}
export function renameIdea(ideaId: string, title: string) {
  const trimmed = ideaTitle(title);
  updateBook((book) => { const idea = book.ideas.find((item) => item.id === ideaId); if (idea) idea.title = trimmed; });
}
export function moveWritingToIdeas(bookId: string, chapterId: string, original: RichNode, remaining: RichNode, excerpt: RichNode, selection: { anchor: number; head: number }) {
  const next = clone(data()), book = next.books.find((item) => item.id === bookId);
  const chapter = book?.chapters.find((item) => item.id === chapterId);
  if (!book || !chapter || next.position.bookId !== bookId || next.position.chapterId !== chapterId || next.position.section !== 'writing') {
    throw new Error('正文位置已变化，请重新选择文字。');
  }
  if (JSON.stringify(chapter.doc) !== JSON.stringify(original)) throw new Error('正文内容已变化，请重新选择文字。');
  const idea = createMovedIdea(book, chapterId, excerpt);
  chapter.doc = clone(remaining);
  book.updatedAt = now();
  next.position = { ...next.position, ...selection };
  // One persisted workspace contains both the deletion and the new note/counter.
  commit(next);
  checkEmptiedChapter(bookId, chapterId, original, remaining);
  return idea;
}
export function deleteEntry(bookId: string, section: 'characters' | 'ideas', entryId: string) {
  const next = clone(data()); const book = next.books.find((b) => b.id === bookId);
  if (!book || !book[section].some((item) => item.id === entryId)) return;
  if (section === 'characters') book.characters = book.characters.filter((item) => item.id !== entryId);
  else book.ideas = book.ideas.filter((item) => item.id !== entryId);
  const key = section === 'characters' ? 'characterId' : 'ideaId';
  if (next.position.bookId === bookId && next.position[key] === entryId) {
    next.position = { ...next.position, [key]: '', ...(next.position.section === section ? { anchor: 1, head: 1 } : {}) };
  }
  if (resume()?.bookId === bookId && resume()?.[key] === entryId) resume.set(null);
  book.updatedAt = now(); commit(next);
}
export function addBook(title: string) {
  const book = createBook(title);
  const next = clone(data()); next.books.push(book);
  next.position = { bookId: book.id, section: 'writing', chapterId: book.chapters[0]!.id, characterId: '', ideaId: '', anchor: 1, head: 1 };
  commit(next);
}
export function deleteBook(bookId: string) {
  const next = archiveBook(data(), bookId);
  if (next === data()) return;
  if (resume()?.bookId === bookId) resume.set(null);
  commit(next);
  notify('作品已删除，完整正文已保存在历史记录中。');
}
export function restoreDeletedBook(historyId: string) {
  const next = restoreArchivedBook(data(), historyId);
  if (next === data()) return;
  resume.set(null); commit(next);
  notify('历史正文已恢复为新作品，原历史记录仍保留。');
}
export function addChapter(where: 'before' | 'after') {
  const next = clone(data()); const book = next.books.find((b) => b.id === next.position.bookId)!;
  const chapter = book.chapters.length ? insertChapter(book, where === 'after' ? book.chapters[book.chapters.length - 1]!.id : next.position.chapterId, where) : createChapter();
  if (!book.chapters.length) book.chapters.push(chapter);
  dismissEmptyChapter();
  next.position = { ...next.position, section: 'writing', chapterId: chapter.id, characterId: '', ideaId: '', anchor: 1, head: 1 };
  commit(next);
}
export function deleteChapter() {
  if (!activeChapter()) return false;
  const next = clone(data()); const book = next.books.find((b) => b.id === next.position.bookId)!;
  const index = book.chapters.findIndex((c) => c.id === next.position.chapterId);
  const chapter = book.chapters[index]!;
  const needsHistory = !isBlankDocument(chapter.doc) || !!chapter.title.trim() || !!chapter.note.trim() || chapter.comments.length > 0;
  if (needsHistory) book.snapshots.unshift(snapshot(book, '删除章节前的自动备份'));
  book.chapters.splice(index, 1); book.updatedAt = now();
  next.position = { ...next.position, chapterId: book.chapters[Math.min(index, book.chapters.length - 1)]?.id ?? '', anchor: 1, head: 1 };
  dismissEmptyChapter(); resume.set(null);
  void commit(next).then(saved => notify(saved ? (needsHistory ? '章节已删除并保存，原正文已存为历史记录。' : '空白章节已删除并保存。') : '章节删除尚未保存，请重试保存或导出完整备份。'));
  return true;
}
export function deleteEmptiedChapter() {
  const target = emptyChapterPrompt(), p = data().position, chapter = activeChapter();
  if (!target || p.bookId !== target.bookId || p.chapterId !== target.chapterId || p.section !== 'writing' || !chapter || !isBlankDocument(chapter.doc)) {
    dismissEmptyChapter(); return false;
  }
  return deleteChapter();
}
export function moveWritingToChapter(bookId: string, chapterId: string, direction: ChapterDirection,
  original: RichNode, remaining: RichNode, anchor: number, head: number) {
  const current = data(), index = current.books.findIndex(b => b.id === bookId);
  if (index < 0 || current.position.bookId !== bookId || current.position.chapterId !== chapterId || current.position.section !== 'writing') throw new Error('写作位置已变化。');
  const books = [...current.books];
  books[index] = transferChapterSelection(books[index]!, chapterId, direction, original, remaining, anchor, head);
  commit({ ...current, books, position: { ...current.position, anchor: 1, head: 1 } });
  // A local undo must never resurrect only the source half of an atomic move.
  // The complete pre-move book is available in the automatically saved history.
  editorGeneration.update(value => value + 1);
  checkEmptiedChapter(bookId, chapterId, original, remaining);
}
export function updateDocument(bookId: string, section: Section, chapterId: string, doc: RichNode, selection?: { anchor: number; head: number }, characterId = '', ideaId = '') {
  const current = data();
  const bookIndex = current.books.findIndex((book) => book.id === bookId);
  if (bookIndex < 0) return;
  const book = { ...current.books[bookIndex]! };
  if (section === 'writing') {
    if (!book.chapters.some((c) => c.id === chapterId)) return;
    book.chapters = book.chapters.map((c) => c.id === chapterId ? { ...c, doc: clone(doc), editableIndent: true } : c);
  } else if (section === 'characters') {
    if (!book.characters.some((c) => c.id === characterId)) return;
    book.characters = book.characters.map((c) => c.id === characterId ? { ...c, doc: clone(doc) } : c);
  } else if (section === 'ideas') {
    if (!book.ideas.some((item) => item.id === ideaId)) return;
    book.ideas = book.ideas.map((item) => item.id === ideaId ? { ...item, doc: clone(doc) } : item);
  } else book[section] = clone(doc);
  book.updatedAt = now();
  const books = [...current.books]; books[bookIndex] = book;
  const matches = current.position.bookId === bookId && current.position.section === section && (section === 'characters' ? current.position.characterId === characterId : section === 'ideas' ? current.position.ideaId === ideaId : current.position.chapterId === chapterId);
  commit({ ...current, books, position: matches && selection ? { ...current.position, ...selection } : current.position }, section === 'writing');
  if (section === 'writing' && matches) checkEmptiedChapter(bookId, chapterId, current.books[bookIndex]!.chapters.find(c => c.id === chapterId)!.doc, doc);
}
export function saveCursor(bookId: string, section: Section, chapterId: string, anchor: number, head: number, characterId = '', ideaId = '') {
  const p = data().position;
  if (p.bookId === bookId && p.section === section && (section === 'characters' ? p.characterId === characterId : section === 'ideas' ? p.ideaId === ideaId : p.chapterId === chapterId) && (p.anchor !== anchor || p.head !== head)) {
    commit({ ...data(), position: { ...p, anchor, head } }, section === 'writing');
  }
}
export function addComment(comment: Annotation) { updateBook((book) => book.chapters.find((c) => c.id === data().position.chapterId)!.comments.push(comment)); }
export async function saveHistory() {
  if (historySaving()) return;
  historySaving.set(true);
  try {
    const saved = await updateBook((book) => book.snapshots.unshift(snapshot(book, '')));
    notify(saved ? '已保存当前整本正文的历史记录。' : '历史记录尚未写入，请重试保存或导出完整备份。');
  } finally { historySaving.set(false); }
}
export function replaceOtherChapters(bookId: string, currentChapterId: string, request: ReplacementRequest) {
  const next = clone(data());
  const book = next.books.find(item => item.id === bookId);
  if (!book || !book.chapters.some(chapter => chapter.id === currentChapterId)) throw new Error('写作位置已变化，请重新搜索。');
  let count = 0, chapters = 0;
  const changed = book.chapters.map(chapter => {
    if (chapter.id === currentChapterId) return chapter; // Never replace the newly inserted text a second time.
    const result = replaceInDocument(chapter.doc, request);
    count += result.count;
    if (!result.count) return chapter;
    chapters++;
    return { ...chapter, doc: result.doc };
  });
  if (count) {
    book.snapshots.unshift(snapshot(book, '全本替换其他章节前的自动备份'));
    book.chapters = changed; book.updatedAt = now(); commit(next);
  }
  return { count, chapters };
}
export function restoreHistory(snapshotId: string) {
  const next = clone(data()); const book = next.books.find((b) => b.id === next.position.bookId)!;
  const history = book.snapshots.find((s) => s.id === snapshotId);
  if (!history) return;
  book.snapshots.unshift(snapshot(book, '恢复历史前的自动备份'));
  book.chapters = clone(history.chapters); book.updatedAt = now();
  next.position = { ...next.position, chapterId: book.chapters[0]?.id ?? '', characterId: '', ideaId: '', section: 'writing', anchor: 1, head: 1 };
  commit(next); notify('历史正文已恢复，恢复前的正文已另存。');
}
export function setTheme(theme: Theme) {
  if (data().theme !== theme) void commit({ ...data(), theme });
}
export function toggleComments() { commit({ ...data(), showComments: !data().showComments }); }
export function flushSave() { return autosave.flush(); }
export async function retrySave() {
  const saved = await autosave.flush();
  notify(saved ? '重试成功，最新改动已保存。' : '重试仍未保存，请导出完整备份后再处理存储问题。');
  return saved;
}
export function dismissResume() { resume.set(null); }
export function importWorkspace(text: string) {
  const incoming = normalizeWorkspaceManuscripts(parseBackup(text));
  if (data().books.length + incoming.books.length > 500) throw new Error('导入后作品将超过 500 本，请整理书架后再导入。');
  // Imports are additive. Every imported book gets new IDs, including snapshots and comment marks,
  // so importing a backup twice cannot create ambiguous references or destroy existing drafts.
  const remap = new Map<string, string>();
  const replacement = (old: string) => { if (!remap.has(old)) remap.set(old, `${now()}-${Math.random().toString(36).slice(2)}`); return remap.get(old)!; };
  const remapNode = (node: RichNode) => { node.marks?.forEach((m) => { if (m.type === 'annotation' && typeof m.attrs?.id === 'string') m.attrs.id = replacement(m.attrs.id); }); node.content?.forEach(remapNode); };
  for (const book of incoming.books) {
    book.id = replacement(book.id);
    book.ideaMoveCounts = Object.fromEntries(Object.entries(book.ideaMoveCounts).map(([chapterId, count]) => [replacement(chapterId), count]));
    book.characters.forEach((character) => { character.id = replacement(character.id); remapNode(character.doc); });
    book.ideas.forEach((idea) => { idea.id = replacement(idea.id); remapNode(idea.doc); });
    for (const chapters of [book.chapters, ...book.snapshots.map((s) => s.chapters)]) for (const c of chapters) {
      c.id = replacement(c.id); c.comments.forEach((comment) => { comment.id = replacement(comment.id); }); remapNode(c.doc);
    }
    book.snapshots.forEach((s) => { s.id = replacement(s.id); });
  }
  for (const history of incoming.deletedBooks) {
    history.id = replacement(history.id);
    for (const chapter of history.chapters) {
      chapter.id = replacement(chapter.id);
      chapter.comments.forEach((comment) => { comment.id = replacement(comment.id); }); remapNode(chapter.doc);
    }
  }
  if (incoming.position.bookId) incoming.position.bookId = replacement(incoming.position.bookId);
  if (incoming.position.chapterId) incoming.position.chapterId = replacement(incoming.position.chapterId);
  if (incoming.position.characterId) incoming.position.characterId = replacement(incoming.position.characterId);
  if (incoming.position.ideaId) incoming.position.ideaId = replacement(incoming.position.ideaId);
  commit({ ...incoming, position: incoming.books.length ? incoming.position : data().position,
    books: [...data().books, ...incoming.books], deletedBooks: [...incoming.deletedBooks, ...data().deletedBooks] });
  notify(`已导入 ${incoming.books.length} 本作品${incoming.deletedBooks.length ? `及 ${incoming.deletedBooks.length} 份已删除作品正文` : ''}，原有数据仍保留。`);
}
