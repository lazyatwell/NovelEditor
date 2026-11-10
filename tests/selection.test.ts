import test from 'node:test';
import assert from 'node:assert/strict';
import { document } from '../lib/model.ts';
import { textRangeAt, textBoundary, lastTextPosition } from '../lib/selection.ts';

test('long press selects Chinese characters and words across formatting boundaries', () => {
  assert.deepEqual(textRangeAt(document('海风 hello world'), 2), { anchor: 2, head: 3 });
  const doc = document('hello world');
  doc.content![0]!.content = [{ type: 'text', text: 'hel', marks: [{ type: 'bold' }] }, { type: 'text', text: 'lo world' }];
  assert.deepEqual(textRangeAt(doc, 4), { anchor: 1, head: 6 });
  assert.deepEqual(textRangeAt(doc, 6), { anchor: 7, head: 12 });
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
