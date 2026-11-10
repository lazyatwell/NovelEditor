import test from 'node:test';
import assert from 'node:assert/strict';
import { initialWorkspace, createBook, insertChapter, chapterLabel, document, plainText, wordCount, snapshot, backup, parseBackup, validateWorkspace, manuscript, removeAnnotation } from '../lib/model.ts';
import { exportHTML, nodeHTML, safeFilename } from '../lib/export.ts';

test('inserting before and after preserves bodies and renumbers the whole manuscript', () => {
  const book = createBook('雾海');
  const original = book.chapters[0]!;
  original.title = '来信'; original.doc = document('原有正文');
  const before = insertChapter(book, original.id, 'before');
  insertChapter(book, original.id, 'after');
  assert.equal(chapterLabel(book, original), '第2章 来信');
  assert.equal(chapterLabel(book, before), '第1章');
  assert.equal(plainText(original.doc), '原有正文');
  const titles = manuscript(book).content!.filter((node) => node.type === 'heading').map(plainText);
  assert.deepEqual(titles, ['第1章', '第2章 来信', '第3章']);
  assert.throws(() => insertChapter(book, 'missing', 'after'));
});
test('Chinese character counts exclude punctuation and include astral Han characters once', () => {
  assert.equal(wordCount(document('你好，世界！ abc123\n𠮷🙂')), 11);
});
test('each book and section owns independent documents', () => {
  const one = createBook('甲'), two = createBook('乙');
  one.outline = document('甲的大纲'); one.chapters[0]!.doc = document('甲的正文');
  assert.equal(plainText(one.ideas), ''); assert.equal(plainText(two.chapters[0]!.doc), '');
});
test('snapshots are independent full manuscript copies', () => {
  const book = createBook('作品'); book.chapters[0]!.doc = document('初稿');
  book.chapters[0]!.note = '备注';
  const saved = snapshot(book, '第一版');
  book.chapters[0]!.doc.content![0]!.content![0]!.text = '修改稿';
  book.chapters[0]!.note = '改动备注';
  assert.equal(plainText(saved.chapters[0]!.doc), '初稿'); assert.equal(saved.chapters[0]!.note, '备注');
});
test('backup round trip keeps books, formatting, annotations, history and preferences', () => {
  const value = initialWorkspace(); value.books.push(createBook('第二本')); value.theme = 'dark';
  const c = value.books[0]!.chapters[0]!; c.doc = document('文字');
  c.doc.content![0]!.content![0]!.marks = [{ type: 'bold' }, { type: 'annotation', attrs: { id: 'comment' } }];
  c.comments.push({ id: 'comment', quote: '文字', text: '修改建议', createdAt: new Date().toISOString() });
  value.books[0]!.snapshots.push(snapshot(value.books[0]!, '初稿'));
  assert.deepEqual(parseBackup(backup(value)), value);
});
test('rejects unknown versions, broken positions, duplicate IDs and malformed rich documents', () => {
  const mutations = [
    (v: any) => { v.version = 2; },
    (v: any) => { v.position.chapterId = 'missing'; },
    (v: any) => { v.books.push(v.books[0]); },
    (v: any) => { v.books[0].chapters = []; },
    (v: any) => { v.books[0].chapters[0].doc.content = [{ type: 'text', text: 'invalid block' }]; },
    (v: any) => { v.books[0].chapters[0].doc.content = [{ type: 'paragraph', content: [{ type: 'unknown' }] }]; },
    (v: any) => { v.books[0].chapters[0].doc.content = [{ type: 'heading', attrs: { level: 99 } }]; },
    (v: any) => { v.books[0].chapters[0].doc.content = [{ type: 'listItem', content: [] }]; },
  ];
  for (const mutate of mutations) { const value = initialWorkspace(); mutate(value); assert.throws(() => validateWorkspace(value)); }
  assert.throws(() => parseBackup('{}'));
  assert.throws(() => parseBackup('bad json'));
});
test('HTML export preserves formatting and headings while excluding directory notes', () => {
  const book = createBook('书名<script>'); const c = book.chapters[0]!;
  c.title = '开篇'; c.note = '不应进入正文的备注';
  c.doc = { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'center' }, content: [
    { type: 'text', text: '格式文字', marks: [{ type: 'bold' }, { type: 'underline' }] },
  ] }] };
  const html = exportHTML(book, 'writing', false);
  assert.match(html, /<h1>第1章 开篇<\/h1>/); assert.match(html, /<u><strong>格式文字<\/strong><\/u>/);
  assert.match(html, /text-align:center/); assert.doesNotMatch(html, /不应进入正文的备注|<script>/);
  assert.match(html, /书名&lt;script&gt;/);
});
test('comments are optional in HTML and deleting a comment preserves other marks', () => {
  const book = createBook('测试'); const c = book.chapters[0]!; c.doc = document('选中文字');
  c.doc.content![0]!.content![0]!.marks = [{ type: 'bold' }, { type: 'annotation', attrs: { id: 'a' } }];
  c.comments.push({ id: 'a', quote: '选中文字', text: '批注内容', createdAt: new Date().toISOString() });
  assert.match(exportHTML(book, 'writing', true), /批注内容/);
  assert.doesNotMatch(exportHTML(book, 'writing', false), /批注内容|data-comment/);
  const without = removeAnnotation(c.doc, 'a');
  assert.deepEqual(without.content![0]!.content![0]!.marks, [{ type: 'bold' }]);
  assert.equal(c.doc.content![0]!.content![0]!.marks!.length, 2);
});
test('historical exports use historical text rather than the current draft', () => {
  const book = createBook('书'); book.chapters[0]!.doc = document('过去'); const s = snapshot(book, '旧版');
  book.chapters[0]!.doc = document('现在');
  assert.match(exportHTML(book, 'writing', false, s), /过去/); assert.doesNotMatch(exportHTML(book, 'writing', false, s), /现在/);
});
test('exports escape untrusted content and block script links/styles', () => {
  assert.equal(nodeHTML({ type: 'text', text: '<img>', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }, { type: 'textStyle', attrs: { color: 'red;position:fixed' } }] }), '<span style="">&lt;img&gt;</span>');
  assert.equal(safeFilename('../test:<x>'), '.._test__x_');
});
