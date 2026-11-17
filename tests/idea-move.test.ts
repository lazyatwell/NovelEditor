import test from 'node:test';
import assert from 'node:assert/strict';
import { initialWorkspace, createBook, createMovedIdea, createIdea, chineseChapterNumber, insertChapter, document, plainText, clone, snapshot, backup, parseBackup, validateWorkspace } from '../lib/model.ts';
import { selectedDocument } from '../lib/selection.ts';

test('move numbering survives deleting every entry, renaming, snapshots and backup reloads', () => {
  let value = initialWorkspace(), book = value.books[0]!, chapter = book.chapters[0]!;
  const history = snapshot(book, '移动前');
  assert.equal(createMovedIdea(book, chapter.id, document('甲')).title, '第一章-1');
  book.ideas[0]!.title = '另起标题';
  assert.equal(createMovedIdea(book, chapter.id, document('乙')).title, '第一章-2');
  book.ideas = [];
  book.snapshots.push(history); book.chapters = clone(history.chapters);
  value = parseBackup(backup(value)); book = value.books[0]!; chapter = book.chapters[0]!;
  assert.equal(createMovedIdea(book, chapter.id, document('丙')).title, '第一章-3');
  assert.equal(book.ideaMoveCounts[chapter.id], 3);
  assert.deepEqual(validateWorkspace(value), value);
});

test('numbering follows the chapter ID and uses its current position without the subtitle', () => {
  const book = createBook('作品'), first = book.chapters[0]!;
  first.title = '相遇';
  createMovedIdea(book, first.id, document('甲'));
  const inserted = insertChapter(book, first.id, 'before');
  assert.equal(createMovedIdea(book, first.id, document('乙')).title, '第二章-2');
  assert.equal(createMovedIdea(book, inserted.id, document('丙')).title, '第一章-1');
  assert.equal(book.ideas[0]!.title, '第一章-1');
  const other = createBook('另一本');
  assert.equal(createMovedIdea(other, other.chapters[0]!.id, document('丁')).title, '第一章-1');
  for (const [number, text] of [[10, '十'], [11, '十一'], [20, '二十'], [101, '一百零一'], [1001, '一千零一'], [10000, '一万']] as const) {
    assert.equal(chineseChapterNumber(number), text);
  }
});

test('older backups default counters without mutating input and invalid counters are rejected', () => {
  const original: any = initialWorkspace(); delete original.books[0].ideaMoveCounts;
  assert.deepEqual(validateWorkspace(original).books[0]!.ideaMoveCounts, {});
  assert.equal(original.books[0].ideaMoveCounts, undefined);
  for (const count of [-1, 1.5, '3', Number.MAX_SAFE_INTEGER + 1, null]) {
    const value: any = initialWorkspace(); value.books[0].ideaMoveCounts = { chapter: count };
    assert.throws(() => validateWorkspace(value), /序号/);
  }
  const book = createBook('边界'), before = clone(book);
  assert.throws(() => createMovedIdea(book, 'missing', document('内容')), /章节/);
  assert.throws(() => createMovedIdea(book, book.chapters[0]!.id, document()), /选中/);
  assert.deepEqual(book, before);
  book.chapters[0]!.id = '__proto__';
  assert.equal(createMovedIdea(book, '__proto__', document('内容')).title, '第一章-1');
  assert.equal(createMovedIdea(book, '__proto__', document('内容')).title, '第一章-2');
});

test('partial and reversed selections preserve rich text, Unicode, paragraphs and source annotations', () => {
  const doc = document('前𠮷🙂后\n下一段');
  doc.content![0]!.attrs = { textAlign: 'center' };
  doc.content![0]!.content![0]!.marks = [
    { type: 'bold' }, { type: 'underline', attrs: { novelStrike: true } }, { type: 'strike' },
    { type: 'annotation', attrs: { id: 'source-comment' } },
  ];
  const before = clone(doc), excerpt = selectedDocument(doc, 10, 2)!;
  assert.equal(plainText(excerpt), '𠮷🙂后\n下');
  assert.deepEqual(excerpt.content![0]!.attrs, { textAlign: 'center' });
  assert.deepEqual(excerpt.content![0]!.content![0]!.marks, [{ type: 'bold' }, { type: 'underline' }, { type: 'strike' }]);
  assert.deepEqual(doc, before);
  for (const [anchor, head] of [[1, 1], [-1, 2], [1, 999], [1.5, 3]]) assert.equal(selectedDocument(doc, anchor, head), null);
});

test('nested list excerpts remain valid independent documents, including partial nested items', () => {
  const doc = { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '前文' }] },
    { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [
      { type: 'paragraph', content: [{ type: 'text', text: '嵌套文字' }] },
    ] }] },
  ] }] }] };
  const excerpt = selectedDocument(doc, 10, 12)!;
  assert.ok(plainText(excerpt).includes('套文'));
  assert.equal(excerpt.content![0]!.content![0]!.content![0]!.type, 'paragraph');
  const value = initialWorkspace(), idea = createIdea('摘录'); idea.doc = excerpt; value.books[0]!.ideas.push(idea);
  assert.deepEqual(validateWorkspace(value), value);
});
