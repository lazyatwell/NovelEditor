import test from 'node:test';
import assert from 'node:assert/strict';
import { createBook, createChapter, document, plainText, clone, wordCount } from '../lib/model.ts';
import { transferChapterSelection } from '../lib/chapter-transfer.ts';

for (const direction of ['previous', 'next'] as const) test(`${direction}: selected text without its original prefix gets two spaces, rich text and remapped comments`, () => {
  const book = createBook('正文'); book.chapters.push(createChapter(), createChapter());
  const source = book.chapters[1]!, target = book.chapters[direction === 'previous' ? 0 : 2]!;
  target.doc = document('目标原有段落'); target.editableIndent = true;
  source.doc = document('　　甲乙\n　　丙丁'); source.editableIndent = true;
  source.doc.content!.forEach(p => { p.attrs = { textAlign: 'right' }; p.content![0]!.marks = [{ type: 'bold' }, { type: 'annotation', attrs: { id: 'c' } }]; });
  source.comments = [{ id: 'c', quote: '甲乙丙丁', text: '原批注', createdAt: new Date().toISOString() }];
  const original = clone(book);
  // Previous: reverse selection of visible first-paragraph text. Next: tail of a paragraph.
  const next = transferChapterSelection(book, source.id, direction, source.doc,
    document(direction === 'previous' ? '　　\n　　丙丁' : '　　甲乙\n　　丙'), direction === 'previous' ? 5 : 10, direction === 'previous' ? 3 : 11);
  const moved = next.chapters[direction === 'previous' ? 0 : 2]!;
  const paragraph = moved.doc.content![direction === 'previous' ? 1 : 0]!;
  assert.equal(plainText(paragraph), direction === 'previous' ? '　　甲乙' : '　　丁');
  assert.deepEqual(paragraph.attrs, { textAlign: 'right' });
  assert.deepEqual(paragraph.content![0]!.marks, [{ type: 'bold' }]);
  assert.equal(paragraph.content![1]!.marks![1]!.attrs!.id, moved.comments[0]!.id);
  assert.notEqual(moved.comments[0]!.id, 'c'); assert.equal(moved.comments[0]!.text, '原批注');
  assert.equal(plainText(moved.doc.content![direction === 'previous' ? 0 : 1]!), '目标原有段落');
  assert.deepEqual(next.snapshots[0]!.chapters, original.chapters);
  assert.deepEqual(book, original);
  assert.equal(next.chapters.reduce((sum, c) => sum + wordCount(c.doc), 0), book.chapters.reduce((sum, c) => sum + wordCount(c.doc), 0));
});

test('a multi-paragraph move into an empty target adds missing prefixes without doubling existing ones', () => {
  const book = createBook('正文'); book.chapters.push(createChapter());
  const source = book.chapters[0]!; source.doc = document('　　甲\n　　乙');
  const next = transferChapterSelection(book, source.id, 'next', source.doc, document('　　'), 3, 9);
  assert.equal(plainText(next.chapters[1]!.doc), '　　甲\n　　乙');
  assert.equal(plainText(next.chapters[0]!.doc), '　　');
});
