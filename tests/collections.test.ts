import test from 'node:test';
import assert from 'node:assert/strict';
import { initialWorkspace, createIdea, document, validateWorkspace, parseBackup, backup, clone } from '../lib/model.ts';
import { exportHTML } from '../lib/export.ts';
import { annotationAtPoint } from '../lib/annotations.ts';

test('v1 and v2 pending notes migrate losslessly without changing input or losing cursor', () => {
  for (const version of [1, 2]) {
    const legacy: any = initialWorkspace(); legacy.version = version; delete legacy.position.ideaId;
    if (version === 1) { legacy.books[0].characters = document(); delete legacy.position.characterId; }
    const doc = document('旧版灵感'); doc.content![0]!.content![0]!.marks = [{ type: 'bold' }];
    legacy.books[0].ideas = doc; legacy.position.section = 'ideas'; legacy.position.head = 3;
    const before = clone(legacy), migrated = validateWorkspace(legacy), item = migrated.books[0]!.ideas[0]!;
    assert.equal(migrated.version, 4); assert.equal(item.title, '原有待定内容'); assert.deepEqual(item.doc, doc);
    assert.equal(migrated.position.ideaId, item.id); assert.equal(migrated.position.head, 3); assert.deepEqual(legacy, before);
    assert.deepEqual(validateWorkspace(migrated), migrated);
    legacy.books[0].ideas = document();
    const empty = validateWorkspace(legacy); assert.deepEqual(empty.books[0]!.ideas, []); assert.equal(empty.position.ideaId, '');
    legacy.books[0].ideas = { type: 'doc', content: [{ type: 'horizontalRule' }] };
    assert.equal(validateWorkspace(legacy).books[0]!.ideas.length, 1);
  }
});

test('pending entry backup and export include all titles, formatting and active position', () => {
  const value = initialWorkspace(), a = createIdea(' 海边<script> '), b = createIdea('结尾');
  a.doc = document('灵感内容'); a.doc.content![0]!.content![0]!.marks = [{ type: 'italic' }];
  b.doc = document('另一条内容'); value.books[0]!.ideas.push(a, b);
  value.position = { ...value.position, section: 'ideas', ideaId: b.id, head: 2 };
  assert.equal(a.title, '海边<script>'); assert.deepEqual(parseBackup(backup(value)), value);
  const html = exportHTML(value.books[0]!, 'ideas', false);
  assert.match(html, /<h1>海边&lt;script&gt;<\/h1><p><em>灵感内容<\/em><\/p>/);
  assert.match(html, /<h1>结尾<\/h1><p>另一条内容<\/p>/); assert.doesNotMatch(html, /<script>/);
});

test('pending entries reject blank titles, invalid documents, duplicate and dangling IDs', () => {
  for (const title of ['', '　 ', '\n\t']) assert.throws(() => createIdea(title), /标题/);
  for (const mutate of [
    (v: any) => { v.books[0].ideas[0].title = ' '; },
    (v: any) => { v.books[0].ideas[0].id = ''; },
    (v: any) => { v.books[0].ideas[0].doc = {}; },
    (v: any) => { v.books[0].ideas.push(v.books[0].ideas[0]); },
    (v: any) => { v.books[0].ideas = document(); },
    (v: any) => { v.position.ideaId = 'missing'; },
  ]) {
    const value = initialWorkspace(); value.books[0]!.ideas.push(createIdea('片段'));
    mutate(value); assert.throws(() => validateWorkspace(value));
  }
});

test('annotation hit testing distinguishes adjacent marks, plain text and blank space', () => {
  const doc = document(); doc.content![0]!.content = [
    { type: 'text', text: '无' },
    { type: 'text', text: '甲乙', marks: [{ type: 'annotation', attrs: { id: 'a' } }] },
    { type: 'text', text: '丙', marks: [{ type: 'annotation', attrs: { id: 'b' } }] },
  ];
  const rect = (pos: number) => ({ x: (pos - 1) * 16, y: 10, width: 1, height: 20 });
  assert.equal(annotationAtPoint(doc, 2, { x: 20, y: 15 }, rect), 'a');
  assert.equal(annotationAtPoint(doc, 4, { x: 46, y: 15 }, rect), 'a');
  assert.equal(annotationAtPoint(doc, 4, { x: 52, y: 15 }, rect), 'b');
  assert.equal(annotationAtPoint(doc, 2, { x: 14, y: 15 }, rect), null);
  assert.equal(annotationAtPoint(doc, 5, { x: 150, y: 15 }, rect), null);
  assert.equal(annotationAtPoint(doc, 3, { x: 35, y: 50 }, rect), null);
  assert.equal(annotationAtPoint(doc, 3, { x: 35, y: 15 }, () => null), null);
});

test('annotation hits respect UTF-16 positions and nested text blocks', () => {
  const doc = { type: 'doc', content: [{ type: 'blockquote', content: [{ type: 'paragraph', content: [
    { type: 'text', text: '𠮷🙂', marks: [{ type: 'annotation', attrs: { id: 'nested' } }] },
  ] }] }] };
  const rect = (pos: number) => ({ x: (pos - 2) * 8, y: 10, width: 1, height: 20 });
  assert.equal(annotationAtPoint(doc, 4, { x: 20, y: 15 }, rect), 'nested');
  assert.equal(annotationAtPoint(doc, 6, { x: 30, y: 15 }, rect), 'nested');
});
