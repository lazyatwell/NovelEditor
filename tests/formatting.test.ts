import test from 'node:test';
import assert from 'node:assert/strict';
import { decorationSteps, documentForStorage, STRIKE_ATTRIBUTE } from '../lib/formatting.ts';
import type { RichNode } from '../lib/model.ts';

test('combined decorations use UTF-16 ranges inside lists and after hard breaks', () => {
  const doc: RichNode = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '🙂' }, { type: 'hardBreak' }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [
      { type: 'text', text: '𠮷海', marks: [{ type: 'underline' }, { type: 'strike' }] },
      { type: 'text', text: '风', marks: [{ type: 'underline' }] },
    ] }] }] },
  ] };
  assert.deepEqual(decorationSteps(doc), [{ stepType: 'addMark', from: 8, to: 11,
    mark: { type: 'underline', attrs: { [STRIKE_ATTRIBUTE]: true } } }]);
});

test('removing strike clears the combined style, and an already normalized document needs no transaction', () => {
  const doc: RichNode = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: '仅下划线', marks: [{ type: 'underline', attrs: { [STRIKE_ATTRIBUTE]: true } }] },
    { type: 'text', text: '双线', marks: [{ type: 'underline', attrs: { [STRIKE_ATTRIBUTE]: true } }, { type: 'strike' }] },
  ] }] };
  assert.deepEqual(decorationSteps(doc), [{ stepType: 'addMark', from: 1, to: 5,
    mark: { type: 'underline', attrs: { [STRIKE_ATTRIBUTE]: false } } }]);
  doc.content![0]!.content![0]!.marks![0]!.attrs![STRIKE_ATTRIBUTE] = false;
  assert.deepEqual(decorationSteps(doc), []);
});

test('saved documents retain formatting and annotations without derived attributes or source mutation', () => {
  const doc: RichNode = { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'right' }, content: [
    { type: 'text', text: '正文', marks: [{ type: 'underline', attrs: { [STRIKE_ATTRIBUTE]: true } },
      { type: 'strike' }, { type: 'annotation', attrs: { id: 'comment-a' } }] },
  ] }] };
  const original = JSON.stringify(doc);
  const saved = documentForStorage(doc);
  assert.deepEqual(saved.content![0]!.content![0]!.marks, [
    { type: 'underline' }, { type: 'strike' }, { type: 'annotation', attrs: { id: 'comment-a' } },
  ]);
  assert.equal(saved.content![0]!.attrs!.textAlign, 'right');
  assert.equal(JSON.stringify(doc), original);
  assert.deepEqual(documentForStorage(saved), saved);
});
