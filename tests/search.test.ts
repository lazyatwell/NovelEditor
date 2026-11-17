import test from 'node:test';
import assert from 'node:assert/strict';
import { document, plainText } from '../lib/model.ts';
import type { RichNode } from '../lib/model.ts';
import { findMatches, replacementSteps, replaceInDocument } from '../lib/search.ts';

test('literal search ignores regex syntax, empty queries and overlapping matches', () => {
  assert.equal(findMatches(document('a.b a+b [x] $1'), 'a.b').length, 1);
  assert.equal(findMatches(document('[x] [x]'), '[x]').length, 2);
  assert.equal(findMatches(document('aaaa'), 'aa').length, 2);
  assert.deepEqual(findMatches(document('文字'), ''), []);
  assert.deepEqual(findMatches(document('两\n段'), '两\n段'), []);
});

test('case matching preserves original UTF-16 positions after emoji and special letters', () => {
  const doc = document('🙂İ Sea sea SEA 𠮷海');
  assert.deepEqual(findMatches(doc, 'sea').map(({ from, to, text }) => ({ from, to, text })), [
    { from: 5, to: 8, text: 'Sea' }, { from: 9, to: 12, text: 'sea' }, { from: 13, to: 16, text: 'SEA' },
  ]);
  assert.equal(findMatches(doc, 'sea', true).length, 1);
  assert.deepEqual(findMatches(doc, '𠮷海').map(({ from, to }) => [from, to]), [[17, 20]]);
});

test('matches cross formatting boundaries and inherit the first character format without changing the source', () => {
  const doc: RichNode = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: '海', marks: [{ type: 'bold' }] },
    { type: 'text', text: '风', marks: [{ type: 'italic' }] },
  ] }] };
  const matches = findMatches(doc, '海风');
  assert.deepEqual(matches, [{ from: 1, to: 3, text: '海风', marks: [{ type: 'bold' }] }]);
  matches[0]!.marks[0]!.type = 'underline';
  assert.equal(doc.content![0]!.content![0]!.marks![0]!.type, 'bold');
});

test('search respects paragraph, hard break and nested list positions', () => {
  const doc: RichNode = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '海' }, { type: 'hardBreak' }, { type: 'text', text: '风' }] },
    { type: 'paragraph', content: [] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [
      { type: 'paragraph', content: [{ type: 'text', text: '海风' }] },
    ] }] },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '海风' }] },
    { type: 'codeBlock', content: [{ type: 'text', text: '海风' }] },
  ] };
  assert.deepEqual(findMatches(doc, '海风').map(({ from, to }) => [from, to]), [[10, 12], [16, 18], [20, 22]]);
  assert.deepEqual(findMatches(document('海\n风'), '海风'), []);
});

test('replacement preserves an annotation only when it covers the whole matched range', () => {
  const annotation = { type: 'annotation', attrs: { id: 'comment-a' } };
  const doc: RichNode = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: '海', marks: [annotation, { type: 'bold' }] },
    { type: 'text', text: '风', marks: [annotation] },
    { type: 'text', text: '来' },
  ] }] };
  assert.deepEqual(findMatches(doc, '海风')[0]!.marks, [annotation, { type: 'bold' }]);
  assert.deepEqual(findMatches(doc, '海风来')[0]!.marks, [{ type: 'bold' }]);
  assert.deepEqual(findMatches(doc, '风来')[0]!.marks, []);
});

test('all replacement steps keep original offsets valid for length changes and literal replacement text', () => {
  const doc = document('海风与海风');
  const matches = findMatches(doc, '海风');
  const steps = replacementSteps(matches, '$1山谷');
  let text = plainText(doc);
  for (const step of steps) text = text.slice(0, step.from - 1) + step.slice.content[0]!.text + text.slice(step.to - 1);
  assert.equal(text, '$1山谷与$1山谷');
  assert.deepEqual(matches.map((match) => match.from), [1, 4]);
  assert.equal(steps[0]!.from, 4);
});

test('empty replacement deletes matched text and newline replacement fails before producing steps', () => {
  const matches = findMatches(document('海风海风'), '海风');
  assert.deepEqual(replacementSteps(matches, '').map((step) => step.slice.content), [[], []]);
  assert.throws(() => replacementSteps(matches, '多\n行'), /不支持换行/);
});

test('unmounted chapter replacement spans marked runs and does not cascade', () => {
  const doc: RichNode={type:'doc',content:[{type:'paragraph',content:[
    {type:'text',text:'前海',marks:[{type:'bold'}]}, {type:'text',text:'风海风尾',marks:[{type:'italic'}]},
  ]},{type:'paragraph',content:[{type:'text',text:'Sea sea SEA 𠮷'}]}]};
  const original=structuredClone(doc), result=replaceInDocument(doc,{query:'海风',replacement:'海风风',caseSensitive:false});
  assert.equal(result.count,2); assert.equal(plainText(result.doc),'前海风风海风风尾\nSea sea SEA 𠮷');
  assert.deepEqual(result.doc.content![0]!.content!.map(n=>n.marks),[[{type:'bold'}],[{type:'bold'}],[{type:'italic'}],[{type:'italic'}]]);
  assert.deepEqual(doc,original);
  assert.equal(plainText(replaceInDocument(doc,{query:'海风',replacement:'',caseSensitive:false}).doc),'前尾\nSea sea SEA 𠮷');
  assert.equal(replaceInDocument(doc,{query:'sea',replacement:'天',caseSensitive:false}).count,3);
  assert.equal(replaceInDocument(doc,{query:'sea',replacement:'天',caseSensitive:true}).count,1);
  assert.throws(()=>replaceInDocument(doc,{query:'海风',replacement:'坏\n值',caseSensitive:false}),/不支持换行/);
});
