import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clone, createBook, createChapter, createCharacter, createIdea, document, initialWorkspace, plainText } from '../lib/model.ts';
import { conflictPlan, preferLocal } from '../lib/sync-conflicts.ts';
import { emptyShelf, flatten, hydrate, previousValues } from '../lib/sync-model.ts';
import { mergeLines } from '../lib/conflict-diff.ts';

function drafts(text = '开头\n原稿甲\n中间\n原稿乙\n结尾') {
  const base = initialWorkspace();
  base.books[0].chapters[0].doc = document(text);
  const local = clone(base), cloud = clone(base);
  return { base, local, cloud, left: local.books[0].chapters[0], right: cloud.books[0].chapters[0] };
}

test('two separated conflicts require explicit decisions and retain the original rich paragraphs', () => {
  const { base, local, cloud, left, right } = drafts();
  left.doc = document('开头\n本地甲\n中间\n本地乙\n结尾');
  right.doc = document('开头\n云端甲\n中间\n云端乙\n结尾');
  left.doc.content![1].content![0].marks = [{ type: 'bold' }];
  right.doc.content![3].content![0].marks = [{ type: 'italic' }];
  const originals = JSON.stringify([local, cloud]);
  const plan = conflictPlan(base, local, cloud);
  assert.deepEqual(plan.blocks.map(b => [b.local, b.cloud]), [['本地甲', '云端甲'], ['本地乙', '云端乙']]);
  assert.throws(() => plan.finish(['both']), /所有冲突块/);
  assert.throws(() => plan.finish([, 'cloud']), /所有冲突块/);
  const mixed = plan.finish(['local', 'cloud']).books[0].chapters[0].doc;
  assert.equal(plainText(mixed), '开头\n本地甲\n中间\n云端乙\n结尾');
  assert.deepEqual(mixed.content![1], left.doc.content![1]);
  assert.deepEqual(mixed.content![3], right.doc.content![3]);
  assert.equal(plainText(plan.finish(['both', 'both']).books[0].chapters[0].doc),
    '开头\n本地甲\n云端甲\n中间\n本地乙\n云端乙\n结尾');
  assert.equal(JSON.stringify([local, cloud]), originals);
});

test('non-overlapping edits, common insertions and conflicting insertions at a gap', () => {
  const { base, local, cloud, left, right } = drafts('甲\n乙\n丙');
  left.doc = document('共同\n新甲\n乙\n丙');
  right.doc = document('共同\n甲\n乙\n新丙');
  const plan = conflictPlan(base, local, cloud);
  assert.equal(plan.blocks.length, 0);
  assert.equal(plainText(plan.finish([]).books[0].chapters[0].doc), '共同\n新甲\n乙\n新丙');
  const join = (a: string[], b: string[]) => a.concat(b);
  assert.deepEqual(mergeLines(['甲'], ['甲', '本地'], ['甲', '云端'], join), ['甲', '本地', '云端']);
  assert.deepEqual(mergeLines(['甲', '乙'], ['乙'], ['新甲', '乙'], join), ['新甲', '乙']);
  assert.deepEqual(mergeLines(['甲', '乙'], ['新甲', '乙'], ['甲', '新乙'], join), ['新甲', '新乙']);
});

test('annotation marks follow their chosen paragraphs, with no comments from discarded text', () => {
  const { base, local, cloud, left, right } = drafts('原稿');
  for (const [chapter, word] of [[left, '本地'], [right, '云端']] as const) {
    chapter.doc = document(word);
    chapter.doc.content![0].content![0].marks = [{ type: 'annotation', attrs: { id: word } }];
    chapter.comments = [{ id: word, quote: word, text: word, createdAt: base.books[0].updatedAt }];
  }
  const plan = conflictPlan(base, local, cloud);
  assert.deepEqual(plan.finish(['cloud']).books[0].chapters[0].comments, right.comments);
  assert.equal(plan.finish(['both']).books[0].chapters[0].comments.length, 2);
  assert.deepEqual(preferLocal(base, local, cloud).books[0].chapters[0], left);
});

test('format-only clashes identify each style and common repeated lines are not doubled', () => {
  const { base, local, cloud, left, right } = drafts('同一句');
  left.doc.content![0].content![0].marks = [{ type: 'bold' }];
  right.doc.content![0].content![0].marks = [{ type: 'italic' }];
  const plan = conflictPlan(base, local, cloud);
  assert.match(plan.blocks[0].local, /粗体/);
  assert.match(plan.blocks[0].cloud, /斜体/);
  assert.deepEqual(plan.finish(['cloud']).books[0].chapters[0].doc, right.doc);
  const blanks = Array<string>(500).fill('');
  const result = mergeLines(['旧一', ...blanks, '旧二'], ['甲一', ...blanks, '甲二'], ['乙一', ...blanks, '乙二'],
    (a, b) => a.concat(b));
  assert.deepEqual(result, ['甲一', '乙一', ...blanks, '甲二', '乙二']);
});

test('chapter and book delete vs. edit keep IDs, valid positions and both versions available', () => {
  const { base, local, cloud, left } = drafts();
  left.doc = document('未上传的段落');
  cloud.books[0].chapters = [];
  const plan = conflictPlan(base, local, cloud);
  assert.equal(plan.blocks.length, 1);
  assert.match(plan.blocks[0].cloud, /删除/);
  assert.deepEqual(plan.finish(['both']).books[0].chapters[0], left);
  assert.equal(plan.finish(['cloud']).position.chapterId, '');
  const deleted = emptyShelf();
  assert.equal(conflictPlan(base, local, deleted).finish(['cloud']).books.length, 0);
  assert.equal(preferLocal(base, deleted, local).books.length, 0);
  assert.equal(preferLocal(base, local, deleted).books[0].id, base.books[0].id);
});

test('retaining a chapter deleted on one device preserves its place in the directory', () => {
  const { base, local, cloud, left } = drafts();
  const start = createChapter(), end = createChapter();
  for (const version of [base, local, cloud]) {
    version.books[0].chapters.unshift(start);
    version.books[0].chapters.push(end);
  }
  left.doc = document('中间一章');
  cloud.books[0].chapters.splice(1, 1);
  const plan = conflictPlan(base, local, cloud);
  assert.deepEqual(plan.finish(['both']).books[0].chapters.map(ch => ch.id), [start.id, left.id, end.id]);
});

test('keep both new directories, preserve unrelated edits and resolve title, outline, characters and ideas', () => {
  const { base, local, cloud } = drafts();
  const author = createCharacter('人物'), idea = createIdea('伏笔');
  for (const w of [base, local, cloud]) {
    w.books[0].characters = [clone(author)];
    w.books[0].ideas = [clone(idea)];
  }
  for (const [book, name] of [[local.books[0], '甲'], [cloud.books[0], '乙']] as const) {
    book.title = name;
    book.outline = document(name);
    book.characters[0].name = name;
    book.ideas[0].doc = document(name);
    book.chapters.push({ ...createChapter(), title: name });
  }
  cloud.books.push(createBook('其他设备新增的作品'));
  const plan = conflictPlan(base, local, cloud);
  assert.equal(plan.blocks.length, 5);
  const merged = plan.finish(plan.blocks.map(() => 'both'));
  assert.deepEqual(merged.books[0].chapters.map(c => c.title), ['', '甲', '乙']);
  assert.equal(merged.books[0].characters[0].name, '甲 / 乙');
  assert.equal(plainText(merged.books[0].ideas[0].doc), '甲\n乙');
  assert.equal(plainText(merged.books[0].outline), '甲\n乙');
  assert.equal(merged.books[1].title, '其他设备新增的作品');
  const preferred = preferLocal(base, local, cloud);
  assert.deepEqual(preferred.books[0].chapters, local.books[0].chapters);
  assert.equal(preferred.books[1].id, cloud.books[1].id);
});

test('sparse ancestors restore deleted objects, and older drafts use a two-way diff', () => {
  const { base, local, cloud, left, right } = drafts('相同\n原稿');
  left.doc = document('相同\n本地');
  right.doc = document('相同\n云端');
  const versions = (ws: typeof base) => Object.fromEntries(Object.entries(flatten(ws, {}, 'device', '')).map(
    ([k, value]) => [k, { rev: 1, at: 0, value }]));
  const prior = versions(base), current = versions(emptyShelf());
  const restored = hydrate({ ...current, ...previousValues(prior, current) }, 'device');
  assert.deepEqual(restored, hydrate(prior, 'device'));
  assert.deepEqual(preferLocal(undefined, local, emptyShelf()), local);
  assert.deepEqual(conflictPlan(undefined, local, emptyShelf()).finish(['both']), local);
  const plan = conflictPlan(undefined, local, cloud);
  assert.equal(plan.blocks.length, 1);
  assert.equal(plainText(plan.finish(['both']).books[0].chapters[0].doc), '相同\n本地\n云端');
});
