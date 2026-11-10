export type Section = 'writing' | 'outline' | 'characters' | 'ideas';
export type Theme = 'light' | 'dark';
export interface Mark { type: string; attrs?: Record<string, unknown> }
export interface RichNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Mark[];
  content?: RichNode[];
}
export interface Annotation { id: string; quote: string; text: string; createdAt: string }
export interface Chapter { id: string; title: string; note: string; doc: RichNode; comments: Annotation[] }
export interface Snapshot { id: string; createdAt: string; label: string; chapters: Chapter[] }
export interface Book {
  id: string;
  title: string;
  description: string;
  chapters: Chapter[];
  outline: RichNode;
  characters: RichNode;
  ideas: RichNode;
  snapshots: Snapshot[];
  updatedAt: string;
}
export interface Position { bookId: string; section: Section; chapterId: string; anchor: number; head: number }
export interface Workspace {
  version: 1;
  books: Book[];
  theme: Theme;
  showComments: boolean;
  position: Position;
}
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
/** Chinese characters and letters/digits count individually; whitespace and punctuation do not. */
export function wordCount(doc: RichNode): number {
  return Array.from(plainText(doc)).filter((char) => /[\p{L}\p{N}]/u.test(char)).length;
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
export function createBook(title: string): Book {
  return { id: id(), title: title.trim() || '未命名作品', description: '', chapters: [createChapter()],
    outline: document(), characters: document(), ideas: document(), snapshots: [], updatedAt: now() };
}
export function initialWorkspace(): Workspace {
  const book = createBook('未命名作品');
  return { version: 1, books: [book], theme: 'light', showComments: true,
    position: { bookId: book.id, section: 'writing', chapterId: book.chapters[0]!.id, anchor: 1, head: 1 } };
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
  return { id: id(), createdAt: now(), label: label.trim() || `正文快照 ${book.snapshots.length + 1}`, chapters: clone(book.chapters) };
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
  requireThat(Array.isArray(value) && value.length > 0 && value.length <= 10000, '章节数量');
  for (const c of value) {
    requireThat(record(c), '章节');
    string(c.id, '章节标识'); string(c.title, '章节标题'); string(c.note, '章节备注'); validateDoc(c.doc);
    requireThat(Array.isArray(c.comments), '批注');
    for (const comment of c.comments) {
      requireThat(record(comment), '批注'); string(comment.id, '批注标识'); string(comment.quote, '批注原文'); string(comment.text, '批注内容'); date(comment.createdAt);
    }
    unique(c.comments.map((comment: Annotation) => comment.id));
  }
  unique(value.map((c) => c.id));
}
export function validateWorkspace(value: unknown): Workspace {
  requireThat(record(value) && value.version === 1, '版本不受支持');
  requireThat(Array.isArray(value.books) && value.books.length > 0 && value.books.length <= 500, '书籍数量');
  requireThat(value.theme === 'light' || value.theme === 'dark', '主题');
  requireThat(typeof value.showComments === 'boolean', '批注显示设置');
  for (const book of value.books) {
    requireThat(record(book), '书籍'); string(book.id, '书籍标识'); string(book.title, '书名'); string(book.description, '简介'); date(book.updatedAt);
    validateChapters(book.chapters);
    validateDoc(book.outline); validateDoc(book.characters); validateDoc(book.ideas);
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
  requireThat(book && book.chapters.some((c) => c.id === p.chapterId), '位置引用不存在');
  return clone(value) as unknown as Workspace;
}
export function parseBackup(text: string): Workspace {
  requireThat(text.length <= 8 * 1024 * 1024, '备份超过 8 MiB');
  const envelope: unknown = JSON.parse(text);
  requireThat(record(envelope) && envelope.format === 'novel-editor-backup', '不是 Novel Editor 备份文件');
  return validateWorkspace(envelope.workspace);
}
