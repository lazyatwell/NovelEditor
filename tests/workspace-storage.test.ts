import test from 'node:test';
import assert from 'node:assert/strict';
import { initialWorkspace, createChapter, document, snapshot, validateWorkspace, backup, parseBackup, isBlankDocument } from '../lib/model.ts';
import { serializeWorkspace, deserializeWorkspace } from '../lib/workspace-storage.ts';

function largeWorkspace() {
  const value = initialWorkspace(), book = value.books[0]!;
  book.chapters = Array.from({ length: 30 }, (_, i) => ({ ...createChapter(), doc: document(`${i}章${'长篇正文'.repeat(750)}`), editableIndent: true }));
  value.position.chapterId = book.chapters[0]!.id;
  book.chapters[0]!.doc.content![0]!.content![0]!.marks = [{ type: 'bold' }, { type: 'annotation', attrs: { id: 'note' } }];
  book.chapters[0]!.comments.push({ id: 'note', text: '批注', quote: '正文', createdAt: new Date().toISOString() });
  for (let i = 0; i < 20; i++) {
    book.chapters[i]!.note = `第 ${i} 次修订`;
    book.snapshots.unshift(snapshot(book, `${i}`));
  }
  value.deletedBooks.push({ ...snapshot(book, '已删除正文'), bookTitle: book.title });
  return value;
}

test('chapter revision sharing saves a >5 MiB manuscript/history without dropping any data', () => {
  const value = largeWorkspace(), raw = JSON.stringify(value), packed = serializeWorkspace(value);
  assert.ok(Buffer.byteLength(raw) > 5 * 1024 * 1024);
  assert.ok(Buffer.byteLength(packed) < 1024 * 1024);
  const restored = validateWorkspace(deserializeWorkspace(packed));
  assert.deepEqual(restored, value);
  assert.deepEqual(parseBackup(backup(restored)), value);
  restored.books[0]!.chapters[0]!.note = '修改当前稿';
  assert.notEqual(restored.books[0]!.snapshots[0]!.chapters[0]!.note, '修改当前稿');
  assert.notEqual(restored.deletedBooks[0]!.chapters[0]!.note, '修改当前稿');
});

test('legacy storage remains readable and small workspaces keep their original representation', () => {
  const value = initialWorkspace();
  assert.equal(serializeWorkspace(value), JSON.stringify(value));
  assert.deepEqual(validateWorkspace(deserializeWorkspace(JSON.stringify(value))), value);
});

test('invalid packed references or unknown formats fail instead of loading an empty draft', () => {
  const value = JSON.parse(serializeWorkspace(largeWorkspace()));
  for (const index of [-1, 0.5, 999999, '0', null]) {
    value.workspace.books[0].chapters[0] = index;
    assert.throws(() => deserializeWorkspace(JSON.stringify(value)), /损坏/);
  }
  value.version = 99;
  assert.throws(() => deserializeWorkspace(JSON.stringify(value)), /损坏/);
});

test('blank detection ignores whitespace but retains punctuation, emoji and horizontal rules', () => {
  assert.equal(isBlankDocument(document('　 \n\t')), true);
  for (const text of ['。', '😀', 'a', '零']) assert.equal(isBlankDocument(document(text)), false);
  assert.equal(isBlankDocument({ type: 'doc', content: [{ type: 'horizontalRule' }] }), false);
});

test('a book with no remaining chapters preserves its notes and survives backup and reload', () => {
  const value = initialWorkspace(); value.books[0]!.chapters = []; value.position.chapterId = '';
  value.books[0]!.outline = document('保留大纲');
  value.books[0]!.snapshots.push(snapshot(value.books[0]!, '空目录'));
  assert.deepEqual(parseBackup(backup(value)), value);
  assert.deepEqual(validateWorkspace(deserializeWorkspace(serializeWorkspace(value))), value);
  value.position.chapterId = 'deleted'; assert.throws(() => validateWorkspace(value), /位置/);
});
