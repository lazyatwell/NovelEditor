import test from 'node:test';
import assert from 'node:assert/strict';
import { document, initialWorkspace, plainText, snapshot, wordCount, createBook, backup, parseBackup } from '../lib/model.ts';
import type { RichNode } from '../lib/model.ts';
import { MANUSCRIPT_INDENT as indent, normalizeManuscript, normalizeWorkspaceManuscripts, mapIndentedPosition, manuscriptCaret, newParagraphIndentation } from '../lib/indentation.ts';

test('all horizontal prefix lengths become two full-width spaces without accumulating', () => {
  const source = document('无缩进\n　已有一格\n　　已有两格\n　　　三格\n    四空格\n\t\t制表\n\u00a0\u2002 混合\n\n段中  空格保留');
  const result = normalizeManuscript(source);
  assert.deepEqual(plainText(result.doc).split('\n'), ['无缩进','已有一格','已有两格','三格','四空格','制表','混合','','段中  空格保留'].map(t => indent+t));
  assert.equal(wordCount(result.doc), wordCount(source));
  assert.equal(plainText(source).startsWith('无缩进'), true);
  assert.deepEqual(normalizeManuscript(result.doc), { doc: result.doc, edits: [] });
});

test('prefix split across rich text runs preserves all non-prefix text, attributes and comments', () => {
  const source: RichNode = {type:'doc',content:[{type:'paragraph',attrs:{textAlign:'right'},content:[
    {type:'text',text:' ',marks:[{type:'italic'}]}, {type:'text',text:'\t　',marks:[{type:'bold'}]},
    {type:'text',text:'𠮷🙂甲',marks:[{type:'annotation',attrs:{id:'c1'}},{type:'bold'}]},
    {type:'text',text:'  乙',marks:[{type:'underline'}]},
  ]}]};
  const result = normalizeManuscript(source);
  assert.equal(plainText(result.doc), indent+'𠮷🙂甲  乙');
  assert.deepEqual(result.doc.content![0]!.attrs, {textAlign:'right'});
  assert.deepEqual(result.doc.content![0]!.content!.slice(1),source.content![0]!.content!.slice(2));
  assert.deepEqual(result.edits,[{from:1,to:4,text:indent}]);
  assert.equal(mapIndentedPosition(7,result.edits),6); assert.equal(mapIndentedPosition(2,result.edits),3);
});

test('nested prose is indented while headings, code and soft line breaks retain their semantics', () => {
  const source: RichNode = {type:'doc',content:[
    {type:'heading',attrs:{level:2},content:[{type:'text',text:'标题'}]},
    {type:'codeBlock',content:[{type:'text',text:'  code\n    next'}]},
    {type:'blockquote',content:[{type:'paragraph',content:[{type:'text',text:'引文'},{type:'hardBreak'},{type:'text',text:'软换行'}]}]},
    {type:'bulletList',content:[{type:'listItem',content:[{type:'paragraph',content:[{type:'text',text:'条目'}]}]}]},
  ]};
  const result = normalizeManuscript(source);
  assert.deepEqual(result.doc.content!.slice(0,2),source.content!.slice(0,2));
  assert.equal(plainText(result.doc.content![2]!),indent+'引文\n软换行');
  assert.equal(plainText(result.doc.content![3]!),indent+'条目');
});

test('workspace migration maps writing position and preserves notes, snapshots and original data', () => {
  const value=initialWorkspace(), book=value.books[0]!;
  book.chapters[0]!.doc=document('甲\n    乙'); book.outline=document(' 不改大纲'); book.snapshots.push(snapshot(book,'旧原稿'));
  value.position.anchor=5; value.position.head=8;
  const original=structuredClone(value), result=normalizeWorkspaceManuscripts(value);
  assert.equal(plainText(result.books[0]!.chapters[0]!.doc),indent+'甲\n'+indent+'乙');
  assert.deepEqual(result.books[0]!.snapshots,original.books[0]!.snapshots);
  assert.deepEqual(result.books[0]!.outline,original.books[0]!.outline);
  assert.deepEqual(result.position,{...value.position,anchor:8,head:8});
  assert.deepEqual(value,original); assert.deepEqual(normalizeWorkspaceManuscripts(result),result);
});

test('collapsed carets stay after automatic indentation, including empty and later paragraphs', () => {
  const doc = normalizeManuscript(document('甲\n\n乙')).doc;
  assert.equal(manuscriptCaret(doc, 1), 3); assert.equal(manuscriptCaret(doc, 2), 3);
  assert.equal(manuscriptCaret(doc, 4), 4); assert.equal(manuscriptCaret(doc, 6), 8);
  assert.equal(manuscriptCaret(doc, 10), 12);
  const value = initialWorkspace(); value.books[0]!.chapters[0]!.doc = doc;
  assert.equal(normalizeWorkspaceManuscripts(value).position.anchor, 3);
  value.position.head = 4;
  assert.deepEqual(normalizeWorkspaceManuscripts(value).position, value.position);
});

test('editable indentation survives partial deletion, reopening, cursor changes and historical copies', () => {
  const value=normalizeWorkspaceManuscripts(initialWorkspace());
  value.books[0]!.chapters[0]!.doc=document('零空格\n　一个\n　　两个');
  value.position.anchor=value.position.head=1;
  assert.deepEqual(normalizeWorkspaceManuscripts(value),value);
  assert.deepEqual(normalizeWorkspaceManuscripts(JSON.parse(JSON.stringify(value))),value);
});

test('only new paragraphs receive defaults; deletes, joins and undo never restore removed spaces', () => {
  assert.deepEqual(newParagraphIndentation(document('　　甲\n　　乙'),document('　　甲\n　乙'),'input'),[]);
  assert.deepEqual(newParagraphIndentation(document('　　甲\n乙'),document('　　甲乙'),'input'),[]);
  assert.deepEqual(newParagraphIndentation(document('甲乙'),document('甲\n乙'),'history'),[]);
  assert.deepEqual(newParagraphIndentation(document('甲乙'),document('甲\n乙'),'input'),[{from:4,to:4,text:indent}]);
  assert.deepEqual(newParagraphIndentation(document('甲'),document('甲\n乙\n丙'),'input'),[{from:4,to:4,text:indent},{from:7,to:7,text:indent}]);
  assert.deepEqual(newParagraphIndentation(document('甲'),document('\n甲'),'input'),[{from:1,to:1,text:indent}]);
});

test('one-time repair fixes existing editable chapters across books and preserves archives, notes, formatting and selection', () => {
  const value = initialWorkspace(); delete value.manuscriptIndentRepair;
  value.books.push(createBook('第二本'));
  const book = value.books[0]!, chapter = book.chapters[0]!;
  chapter.doc = document('零空格\n　一格\n　　两格\n    半角\n\n　　'); chapter.editableIndent = true;
  chapter.doc.content![0]!.attrs = { textAlign: 'center' };
  chapter.doc.content![0]!.content![0]!.marks = [{ type: 'italic' }, { type: 'annotation', attrs: { id: 'c1' } }];
  chapter.comments.push({ id: 'c1', quote: '零空格', text: '保留', createdAt: new Date().toISOString() });
  book.snapshots.push(snapshot(book, '原始正文')); value.deletedBooks.push({ ...snapshot(book, '删除留存'), bookTitle: book.title });
  book.outline = document('不缩进大纲');
  value.books[1]!.chapters[0]!.doc = document('另一作品'); value.books[1]!.chapters[0]!.editableIndent = true;
  value.position.anchor = 7; value.position.head = 1;
  const original = structuredClone(value), fixed = normalizeWorkspaceManuscripts(value), repaired = fixed.books[0]!.chapters[0]!;
  assert.equal(plainText(repaired.doc), '　　零空格\n　　一格\n　　两格\n　　半角\n\n　　');
  assert.equal(plainText(fixed.books[1]!.chapters[0]!.doc), '　　另一作品');
  assert.deepEqual(repaired.doc.content![0]!.attrs, chapter.doc.content![0]!.attrs);
  assert.deepEqual(repaired.doc.content![0]!.content![1], chapter.doc.content![0]!.content![0]);
  assert.deepEqual(repaired.comments, chapter.comments);
  assert.deepEqual(fixed.books[0]!.outline, book.outline); assert.deepEqual(fixed.books[0]!.snapshots, book.snapshots);
  assert.deepEqual(fixed.deletedBooks, value.deletedBooks);
  assert.deepEqual(fixed.position, { ...value.position, anchor: 10, head: 3 });
  assert.equal(fixed.manuscriptIndentRepair, 1); assert.deepEqual(value, original);
  assert.deepEqual(normalizeWorkspaceManuscripts(fixed), fixed);
  repaired.doc = document('修复后手动删除\n　一格');
  assert.deepEqual(normalizeWorkspaceManuscripts(parseBackup(backup(fixed))), fixed);
  assert.throws(() => parseBackup(backup({ ...fixed, manuscriptIndentRepair: 2 } as any)), /缩进/);
});

test('repair skips empty paragraphs, headings, code and soft breaks while fixing nested prose', () => {
  const doc: RichNode = { type: 'doc', content: [
    { type: 'paragraph' }, { type: 'paragraph', content: [{ type: 'hardBreak' }] },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '标题' }] },
    { type: 'codeBlock', content: [{ type: 'text', text: '  code' }] },
    { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: '引用' }, { type: 'hardBreak' }, { type: 'text', text: '软换行' }] }] },
  ] };
  const fixed = normalizeManuscript(doc, true);
  assert.deepEqual(fixed.doc.content!.slice(0, 4), doc.content!.slice(0, 4));
  assert.equal(plainText(fixed.doc.content![4]!), '　　引用\n软换行');
});
