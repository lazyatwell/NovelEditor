import test from 'node:test';
import assert from 'node:assert/strict';
import { document, wordCount, type RichNode } from '../lib/model.ts';
import { textRangeAt, textBoundary, lastTextPosition, selectionWordCounter, textBoundaryResolver } from '../lib/selection.ts';

test('long press selects Chinese characters and words across formatting boundaries', () => {
  assert.deepEqual(textRangeAt(document('海风 hello world'), 2), { anchor: 2, head: 3 });
  const doc = document('hello world');
  doc.content![0]!.content = [{ type: 'text', text: 'hel', marks: [{ type: 'bold' }] }, { type: 'text', text: 'lo world' }];
  assert.deepEqual(textRangeAt(doc, 4), { anchor: 1, head: 6 });
  assert.deepEqual(textRangeAt(doc, 6), { anchor: 7, head: 12 });
});

test('selection count matches chapter rules across rich blocks, reverse ranges and astral letters', () => {
  const doc: RichNode = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '　甲A', marks: [{ type: 'bold' }] }, { type: 'text', text: '1，😀𠀀' }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: '乙' }, { type: 'hardBreak' }, { type: 'text', text: 'B' }] }] }] },
  ] };
  const count = selectionWordCounter(doc);
  assert.equal(count(0, Infinity), wordCount(doc));
  assert.equal(count(0, Infinity), 6);
  assert.equal(count(2, 5), 3);
  assert.equal(count(5, 2), 3);
  assert.equal(count(5, 8), 0);
  assert.equal(count(8, 10), 1);
  assert.equal(count(8, 9), 0); // half a surrogate pair is not a letter
  assert.equal(count(9, 10), 0);
  assert.equal(count(3, 3), 0);
  assert.equal(selectionWordCounter(document(''))(0, Infinity), 0);
});

test('cached boundary and count support a long chapter and do not reuse a stale document', () => {
  const doc = document(('甲𠀀😀，\n').repeat(5000)), end = lastTextPosition(doc);
  const count = selectionWordCounter(doc), boundary = textBoundaryResolver(doc);
  assert.equal(count(0, end), 10000);
  for (let offset = 0; offset < 40000; offset += 8) {
    assert.equal(count(offset + 1, offset + 7), 2);
    assert.equal(boundary(offset + 3), offset + 4);
    assert.equal(boundary(offset + 5), offset + 6);
  }
  assert.equal(selectionWordCounter(document('新文'))(0, Infinity), 2);
  assert.equal(count(0, end), 10000);
});

test('selection respects paragraph boundaries and UTF-16 symbols', () => {
  const doc = document('风😀雨\n第二段');
  assert.deepEqual(textRangeAt(doc, 3), { anchor: 2, head: 4 });
  assert.equal(textBoundary(doc, 3), 4);
  assert.equal(textBoundary(doc, 4), 4);
  assert.deepEqual(textRangeAt(doc, 8), { anchor: 8, head: 9 });
  assert.equal(textRangeAt(document(''), 1), null);
  assert.equal(lastTextPosition(doc), 10);
  assert.equal(lastTextPosition({ type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: '末尾' }] }] }] }] }), 5);
});
