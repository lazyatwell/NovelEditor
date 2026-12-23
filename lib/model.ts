import { defaultTheme, isTheme, type Theme } from './themes.ts';
export type { Theme } from './themes.ts';
export type Section = 'writing' | 'outline' | 'characters' | 'ideas';
export interface Mark { type: string; attrs?: Record<string, unknown> }
export interface RichNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Mark[];
  content?: RichNode[];
}
export interface Annotation { id: string; quote: string; text: string; createdAt: string }
export interface Chapter { id: string; title: string; note: string; doc: RichNode; comments: Annotation[]; editableIndent?: boolean }
export interface Character { id: string; name: string; doc: RichNode }
export interface Idea { id: string; title: string; doc: RichNode }
export interface Snapshot { id: string; createdAt: string; label: string; chapters: Chapter[] }
export interface DeletedBookHistory extends Snapshot { bookTitle: string }
export interface Book {
  id: string;
  title: string;
  description: string;
  chapters: Chapter[];
  outline: RichNode;
  characters: Character[];
  ideas: Idea[];
  /** Last assigned move number per chapter ID, independent of entries and snapshots. */
  ideaMoveCounts: Record<string, number>;
  snapshots: Snapshot[];
  updatedAt: string;
}
export interface Position { bookId: string; section: Section; chapterId: string; characterId: string; ideaId: string; anchor: number; head: number }
export interface Workspace {
  version: 4;
  /** One-time repair of manuscript prefixes predating the cross-chapter move fix. */
  manuscriptIndentRepair?: 1;
  books: Book[];
  deletedBooks: DeletedBookHistory[];
  theme: Theme;
  showComments: boolean;
  position: Position;
}
// Keep the original key so version 1 installations can be migrated in place.
export const STORAGE_KEY = 'novel-editor.workspace.v1';
export const sections: { id: Section; label: string; glyph: string; hint: string }[] = [
  { id: 'writing', label: '写作', glyph: '文', hint: '把故事，一字一句写下来。' },
  { id: 'outline', label: '大纲', glyph: '纲', hint: '故事的方向，世界的轮廓。' },
  { id: 'characters', label: '人设', glyph: '人', hint: '让每个人物都有自己的来处。' },
  { id: 'ideas', label: '待定区', glyph: '念', hint: '先收好那些还没有归处的灵感。' },
];
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export const id = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
export const now = () => new Date().toISOString();
export function document(text = ''): RichNode {
  return { type: 'doc', content: text.split('\n').map((line) => ({
    type: 'paragraph', ...(line ? { content: [{ type: 'text', text: line }] } : {}),
  })) };
}
export function plainText(doc: RichNode): string {
  if (doc.type === 'text') return doc.text ?? '';
  if (doc.type === 'hardBreak') return '\n';
  return (doc.content ?? []).map(plainText).join(['doc', 'blockquote', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem'].includes(doc.type) ? '\n' : '');
}
/** Whitespace/indentation is blank; punctuation, emoji and a visible rule are content. */
export function isBlankDocument(doc: RichNode): boolean {
  return doc.type !== 'horizontalRule' && !(doc.text ?? '').trim() && (doc.content ?? []).every(isBlankDocument);
}
/** Chinese characters and letters/digits count individually; whitespace and punctuation do not. */
export function wordCount(doc: RichNode): number {
  // Two arrays of individual characters can exhaust the mobile heap on import.
  const counted = plainText(doc).replace(/[^\p{L}\p{N}]+/gu, '');
  // Astral letters and numbers each occupy two UTF-16 units.
  return counted.replace(/[\uDC00-\uDFFF]/g, '').length;
}
export function bookWordCount(book: Book): number { return book.chapters.reduce((sum, c) => sum + wordCount(c.doc), 0); }
export function chapterLabel(book: Pick<Book, 'chapters'>, chapter: Chapter): string {
  return `第${book.chapters.findIndex((item) => item.id === chapter.id) + 1}章${chapter.title.trim() ? ` ${chapter.title.trim()}` : ''}`;
}
/** Chapter numbering is derived from order, never persisted in the editable body. */
export function manuscript(book: Pick<Book, 'chapters'>): RichNode {
  return { type: 'doc', content: book.chapters.flatMap((chapter) => [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: chapterLabel(book, chapter) }] },
    ...clone(chapter.doc.content ?? []),
  ]) };
}
export function createChapter(): Chapter { return { id: id(), title: '', note: '', doc: document(), comments: [] }; }
export function characterName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('请填写人物姓名。');
  return trimmed;
}
export function createCharacter(name: string): Character { return { id: id(), name: characterName(name), doc: document() }; }
export function ideaTitle(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) throw new Error('请填写内容标题。');
  return trimmed;
}
export function createIdea(title: string): Idea { return { id: id(), title: ideaTitle(title), doc: document() }; }
export function chineseChapterNumber(value: number): string {
  if (value === 10000) return '一万';
  const digits = '零一二三四五六七八九', units = ['', '十', '百', '千'];
  let result = '', zero = false;
  for (let place = 3; place >= 0; place--) {
    const digit = Math.floor(value / 10 ** place) % 10;
    if (digit) {
      if (zero) result += '零';
      result += `${digit === 1 && place === 1 && !result ? '' : digits[digit]}${units[place]}`;
      zero = false;
    } else if (result) zero = true;
  }
  return result;
}
export function createMovedIdea(book: Book, chapterId: string, doc: RichNode): Idea {
  const index = book.chapters.findIndex((chapter) => chapter.id === chapterId);
  if (index < 0) throw new Error('找不到对应章节。');
  if (!plainText(doc).length) throw new Error('请先选中正文文字。');
  if (book.ideas.length >= 10000) throw new Error('待定内容已达一万条，请整理后再移入。');
  const sequence = (Object.hasOwn(book.ideaMoveCounts, chapterId) ? book.ideaMoveCounts[chapterId]! : 0) + 1;
  if (!Number.isSafeInteger(sequence)) throw new Error('本章移入待定区的序号已达上限。');
  const idea = { ...createIdea(`第${chineseChapterNumber(index + 1)}章-${sequence}`), doc: clone(doc) };
  book.ideaMoveCounts = { ...book.ideaMoveCounts, [chapterId]: sequence };
  book.ideas.push(idea);
  return idea;
}
export function createBook(title: string): Book {
  return { id: id(), title: title.trim() || '未命名作品', description: '', chapters: [createChapter()],
    outline: document(), characters: [], ideas: [], ideaMoveCounts: {}, snapshots: [], updatedAt: now() };
}
export function initialWorkspace(): Workspace {
  const book = createBook('未命名作品');
  return { version: 4, manuscriptIndentRepair: 1, books: [book], deletedBooks: [], theme: defaultTheme, showComments: true,
    position: { bookId: book.id, section: 'writing', chapterId: book.chapters[0]!.id, characterId: '', ideaId: '', anchor: 1, head: 1 } };
}
export function insertChapter(book: Book, relativeId: string, where: 'before' | 'after'): Chapter {
  const index = book.chapters.findIndex((c) => c.id === relativeId);
  if (index < 0) throw new Error('找不到对应章节。');
  const chapter = createChapter();
  book.chapters.splice(index + (where === 'after' ? 1 : 0), 0, chapter);
  book.updatedAt = now();
  return chapter;
}
export function removeAnnotation(doc: RichNode, commentId: string): RichNode {
  const next = clone(doc);
  const walk = (node: RichNode) => {
    if (node.marks) node.marks = node.marks.filter((m) => !(m.type === 'annotation' && m.attrs?.id === commentId));
    node.content?.forEach(walk);
  };
  walk(next);
  return next;
}
export function snapshot(book: Book, label: string): Snapshot {
  return { id: id(), createdAt: now(), label: label.trim() || `正文快照 ${new Date().toLocaleString()}`, chapters: clone(book.chapters) };
}
export function backup(workspace: Workspace): string {
  return JSON.stringify({ format: 'novel-editor-backup', exportedAt: now(), workspace }, null, 2);
}

const nodeTypes = new Set(['doc', 'paragraph', 'heading', 'text', 'blockquote', 'bulletList', 'orderedList', 'listItem',
  'hardBreak', 'horizontalRule', 'codeBlock', 'taskList', 'taskItem']);
const markTypes = new Set(['bold', 'italic', 'underline', 'strike', 'code', 'link', 'highlight', 'subscript', 'superscript', 'textStyle', 'annotation']);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
function requireThat(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(`数据格式错误：${message}`); }
function string(value: unknown, field: string): asserts value is string { requireThat(typeof value === 'string', field); }
function date(value: unknown): asserts value is string { string(value, '时间'); requireThat(Number.isFinite(Date.parse(value)), '时间无效'); }
function unique(values: string[]) { requireThat(new Set(values).size === values.length, '存在重复标识'); }
function validateDoc(value: unknown, depth = 0, parent?: string): asserts value is RichNode {
  requireThat(depth < 32 && record(value) && typeof value.type === 'string' && nodeTypes.has(value.type), '正文节点无效');
  if (depth === 0) requireThat(value.type === 'doc' && Array.isArray(value.content) && value.content.length > 0, '正文必须包含段落');
  if (depth > 0) requireThat(value.type !== 'doc', '正文不能嵌套文档');
  if (value.type === 'text') { string(value.text, '正文文本'); requireThat(value.text.length > 0 && !value.content, '空文本节点'); }
  if (value.attrs !== undefined) requireThat(record(value.attrs), '正文属性');
  if (value.type === 'heading') requireThat(record(value.attrs) && Number.isInteger(value.attrs.level) && Number(value.attrs.level) >= 1 && Number(value.attrs.level) <= 6, '标题级别');
  if (value.marks !== undefined) {
    requireThat(Array.isArray(value.marks), '正文格式');
    for (const mark of value.marks) {
      requireThat(record(mark) && typeof mark.type === 'string' && markTypes.has(mark.type), '未知文字格式');
      if (mark.attrs !== undefined) requireThat(record(mark.attrs), '文字格式属性');
      if (mark.type === 'annotation') requireThat(record(mark.attrs) && typeof mark.attrs.id === 'string', '批注标识');
      if (mark.type === 'link') requireThat(record(mark.attrs) && typeof mark.attrs.href === 'string' && /^(https?:|mailto:)/i.test(mark.attrs.href), '不支持的链接');
    }
  }
  if (parent === 'paragraph' || parent === 'heading') requireThat(value.type === 'text' || value.type === 'hardBreak', '段落内含有非文本节点');
  if (parent === 'doc' || parent === 'blockquote' || parent === 'listItem' || parent === 'taskItem') requireThat(['paragraph', 'heading', 'blockquote', 'bulletList', 'orderedList', 'codeBlock', 'horizontalRule', 'taskList'].includes(value.type), '不合法的正文块');
  if (parent === 'bulletList' || parent === 'orderedList') requireThat(value.type === 'listItem', '列表项类型');
  if (parent === 'taskList') requireThat(value.type === 'taskItem', '任务项类型');
  if (parent === 'codeBlock') requireThat(value.type === 'text', '代码块内容');
  if (['blockquote', 'listItem', 'taskItem', 'bulletList', 'orderedList', 'taskList'].includes(value.type)) requireThat(Array.isArray(value.content) && value.content.length > 0, '容器不能为空');
  if (value.type === 'listItem' || value.type === 'taskItem') requireThat(record((value.content as unknown[])[0]) && ((value.content as unknown[])[0] as Record<string, unknown>).type === 'paragraph', '列表项必须从段落开始');
  if (value.type === 'hardBreak' || value.type === 'horizontalRule') requireThat(!value.content && !value.text, '叶节点内容');
  if (value.content !== undefined) {
    requireThat(Array.isArray(value.content), '正文内容');
    value.content.forEach((child) => validateDoc(child, depth + 1, value.type as string));
  }
}
function validateChapters(value: unknown): asserts value is Chapter[] {
  requireThat(Array.isArray(value) && value.length <= 10000, '章节数量');
  for (const c of value) {
    requireThat(record(c), '章节');
    string(c.id, '章节标识'); string(c.title, '章节标题'); string(c.note, '章节备注'); validateDoc(c.doc);
    requireThat(c.editableIndent === undefined || typeof c.editableIndent === 'boolean', '段首缩进状态');
    requireThat(Array.isArray(c.comments), '批注');
    for (const comment of c.comments) {
      requireThat(record(comment), '批注'); string(comment.id, '批注标识'); string(comment.quote, '批注原文'); string(comment.text, '批注内容'); date(comment.createdAt);
    }
    unique(c.comments.map((comment: Annotation) => comment.id));
  }
  unique(value.map((c) => c.id));
}
export function validateWorkspace(value: unknown): Workspace {
  // Migrate a copy so failed imports and validation never mutate the source data.
  return validateOwnedWorkspace(record(value) ? clone(value) : value);
}
function validateOwnedWorkspace(value: unknown): Workspace {
  requireThat(record(value) && [1, 2, 3, 4].includes(Number(value.version)) && typeof value.version === 'number', '版本不受支持');
  requireThat(value.manuscriptIndentRepair === undefined || value.manuscriptIndentRepair === 1, '正文缩进修复版本');
  const legacy = value.version === 1;
  const legacyIdeas = value.version === 1 || value.version === 2;
  if (value.version !== 4) value.deletedBooks = [];
  requireThat(Array.isArray(value.books) && value.books.length <= 500 && (value.version === 4 || value.books.length > 0), '书籍数量');
  requireThat(Array.isArray(value.deletedBooks), '已删除作品历史');
  for (const history of value.deletedBooks) {
    requireThat(record(history), '已删除作品历史');
    string(history.id, '历史标识'); requireThat(history.id.trim(), '历史标识不能为空');
    string(history.bookTitle, '历史作品名称'); string(history.label, '历史标题');
    date(history.createdAt); validateChapters(history.chapters);
  }
  unique(value.deletedBooks.map((history: DeletedBookHistory) => history.id));
  if (value.theme === 'creative') value.theme = defaultTheme;
  requireThat(isTheme(value.theme), '主题');
  requireThat(typeof value.showComments === 'boolean', '批注显示设置');
  for (const book of value.books) {
    requireThat(record(book), '书籍'); string(book.id, '书籍标识'); string(book.title, '书名'); string(book.description, '简介'); date(book.updatedAt);
    validateChapters(book.chapters);
    validateDoc(book.outline);
    if (legacyIdeas) {
      validateDoc(book.ideas);
      const empty = book.ideas.content!.every((node) => node.type === 'paragraph' && !node.attrs && !node.marks?.length && !node.content?.length);
      book.ideas = empty ? [] : [{ id: id(), title: '原有待定内容', doc: book.ideas }];
    }
    requireThat(Array.isArray(book.ideas) && book.ideas.length <= 10000, '待定内容数量');
    for (const idea of book.ideas) {
      requireThat(record(idea), '待定内容');
      string(idea.id, '待定内容标识'); requireThat(idea.id.trim(), '待定内容标识不能为空');
      string(idea.title, '内容标题'); requireThat(idea.title.trim(), '内容标题不能为空');
      idea.title = idea.title.trim(); validateDoc(idea.doc);
    }
    unique(book.ideas.map((item: Idea) => item.id));
    // Optional in earlier v3 backups. Never derive counters from editable titles.
    if (book.ideaMoveCounts === undefined) book.ideaMoveCounts = {};
    requireThat(record(book.ideaMoveCounts), '待定内容序号');
    for (const [chapterId, count] of Object.entries(book.ideaMoveCounts)) {
      requireThat(chapterId.trim() && Number.isSafeInteger(count) && Number(count) >= 0, '待定内容序号无效');
    }
    if (legacy) {
      validateDoc(book.characters);
      const empty = book.characters.content!.every((node) => node.type === 'paragraph' && !node.attrs && !node.marks?.length && !node.content?.length);
      book.characters = empty ? [] : [{ id: id(), name: '原有人设', doc: book.characters }];
    }
    requireThat(Array.isArray(book.characters) && book.characters.length <= 10000, '人设数量');
    for (const character of book.characters) {
      requireThat(record(character), '人设');
      string(character.id, '人设标识'); requireThat(character.id.trim(), '人设标识不能为空');
      string(character.name, '人物姓名'); requireThat(character.name.trim(), '人物姓名不能为空');
      character.name = character.name.trim(); validateDoc(character.doc);
    }
    unique(book.characters.map((c: Character) => c.id));
    requireThat(Array.isArray(book.snapshots), '历史记录');
    for (const s of book.snapshots) {
      requireThat(record(s), '历史记录'); string(s.id, '快照标识'); string(s.label, '快照标题'); date(s.createdAt); validateChapters(s.chapters);
    }
    unique(book.snapshots.map((s: Snapshot) => s.id));
  }
  unique(value.books.map((b: Book) => b.id));
  const p = value.position;
  requireThat(record(p) && sections.some((s) => s.id === p.section), '上次位置');
  string(p.bookId, '书籍位置'); string(p.chapterId, '章节位置');
  requireThat(Number.isInteger(p.anchor) && Number(p.anchor) >= 0 && Number.isInteger(p.head) && Number(p.head) >= 0, '光标位置');
  const book = value.books.find((b: Book) => b.id === p.bookId) as Book | undefined;
  if (value.books.length === 0) {
    requireThat(p.bookId === '' && p.chapterId === '' && p.characterId === '' && p.ideaId === '' && p.section === 'writing' && p.anchor === 1 && p.head === 1, '空书架位置无效');
    value.version = 4;
    return value as unknown as Workspace;
  }
  requireThat(book && (book.chapters.length ? book.chapters.some((c) => c.id === p.chapterId) : p.chapterId === ''), '位置引用不存在');
  if (legacy) p.characterId = p.section === 'characters' ? book.characters[0]?.id ?? '' : '';
  string(p.characterId, '人设位置');
  requireThat(p.characterId === '' || book.characters.some((c) => c.id === p.characterId), '人设位置引用不存在');
  if (legacyIdeas) p.ideaId = p.section === 'ideas' ? book.ideas[0]?.id ?? '' : '';
  string(p.ideaId, '待定内容位置');
  requireThat(p.ideaId === '' || book.ideas.some((item) => item.id === p.ideaId), '待定内容位置引用不存在');
  value.version = 4;
  return value as unknown as Workspace;
}
export function parseBackup(text: string): Workspace {
  requireThat(text.length <= 64 * 1024 * 1024, '备份超过 64 MiB 的单次导入上限');
  if (text.length > 64 * 1024 * 1024 / 3) requireThat(new TextEncoder().encode(text).byteLength <= 64 * 1024 * 1024, '备份超过 64 MiB 的单次导入上限');
  let envelope: unknown;
  try {
    envelope = JSON.parse(text.trim());
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error('备份不是完整的 JSON，请重新下载「完整备份 (.json)」后导入。');
  }
  requireThat(record(envelope) && envelope.format === 'novel-editor-backup', '不是 Novel Editor 备份文件');
  // JSON.parse already gives us a private copy for validation and ID remapping.
  return validateOwnedWorkspace(envelope.workspace);
}
