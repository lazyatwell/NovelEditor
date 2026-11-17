import { test, expect, open } from 'nsh/test';
import { initialWorkspace, STORAGE_KEY, createBook, createCharacter, createIdea, createChapter, document, plainText, validateWorkspace, backup } from '../lib/model.ts';

for (const platform of ['android', 'web'] as const) {
  test(`${platform}: selection menu moves only the selected rich text and preserves clipboard and other books`, async () => {
    const value = initialWorkspace(), book = value.books[0]!, chapter = book.chapters[0]!;
    chapter.doc = document('甲乙丙丁'); chapter.title = '不放入待定标题';
    chapter.doc.content![0]!.content![0]!.marks = [{ type: 'bold' }];
    const other = createBook('另一本'); other.chapters[0]!.doc = document('其他正文'); value.books.push(other);
    value.position.anchor = 2; value.position.head = 4;
    const app = await open('./TestApp.tsx', { platform, clock: {}, storage: { [STORAGE_KEY]: JSON.stringify(value) } });
    await app.waitFor('id:resume'); await app.press('id:resume');
    await app.waitFor('id:selection-move-to-ideas');
    for (const item of ['selection-copy', 'selection-cut', 'selection-all']) expect(app.shows(`id:${item}`)).toBe(true);
    await app.press('id:selection-copy'); expect(app.clipboard()).toBe('乙丙');
    await app.press('id:selection-move-to-ideas');
    const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!)), moved = saved.books[0]!.ideas[0]!;
    expect(plainText(saved.books[0]!.chapters[0]!.doc)).toBe('　　甲丁');
    expect(moved.title).toBe('第一章-1'); expect(plainText(moved.doc)).toBe('乙丙');
    expect(moved.doc.content![0]!.content![0]!.marks).toEqual([{ type: 'bold' }]);
    expect(saved.books[0]!.ideaMoveCounts[chapter.id]).toBe(1);
    expect(saved.position.section).toBe('writing'); expect(app.clipboard()).toBe('乙丙');
    expect(saved.books[1]).toEqual({ ...other, chapters: other.chapters.map(chapter => ({ ...chapter, doc: document('　　其他正文'), editableIndent: true })) }); expect(app.shows('id:selection-move-to-ideas')).toBe(false);
    await app.press('label:撤销');
    await app.clock!.fastForward(60_000);
    expect(plainText(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0].doc)).toBe('　　甲乙丙丁');
    await app.press('label:重做');
    await app.clock!.fastForward(60_000);
    expect(plainText(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0].doc)).toBe('　　甲丁');
    expect(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].ideas).toHaveLength(1);
  });
}

test('deleting every moved entry, reopening and importing a backup never reuse move numbers', async () => {
  const value = initialWorkspace(), book = value.books[0]!, chapter = book.chapters[0]!;
  chapter.doc = document('第一段');
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor');
  for (const text of ['', '第二段']) {
    if (text) await app.type('id:manuscript', text);
    await app.press('id:select-all'); await app.press('id:selection-move-to-ideas');
    await app.press('id:keep-empty-chapter');
  }
  let saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
  expect(saved.books[0]!.ideas.map((item) => item.title)).toEqual(['第一章-1', '第一章-2']);
  expect(plainText(saved.books[0]!.chapters[0]!.doc)).toBe('');
  await app.press('id:editor-back'); await app.press('label:书架'); await app.press('id:section-ideas');
  for (const item of saved.books[0]!.ideas) {
    await app.drag(`id:idea-${item.id}`, { x: -95, y: 0 });
    await app.press(`id:delete-idea-${item.id}`); await app.press('id:confirm-delete-entry');
  }
  await app.press('label:书架'); await app.press('id:section-writing');
  const again = await open('./TestApp.tsx', { platform: 'android', storage: app.storage() });
  await again.waitFor('id:open-editor'); await again.press('id:open-editor');
  await again.type('id:manuscript', '第三段'); await again.press('id:select-all'); await again.press('id:move-to-ideas'); await again.press('id:keep-empty-chapter');
  saved = validateWorkspace(JSON.parse(again.storage()[STORAGE_KEY]!));
  expect(saved.books[0]!.ideas[0]!.title).toBe('第一章-3');
  await again.press('id:editor-back'); await again.press('label:书架'); await again.press('id:import');
  await again.paste('id:import-content', { text: backup(saved) }); await again.press('id:confirm-import');
  const imported = validateWorkspace(JSON.parse(again.storage()[STORAGE_KEY]!));
  const importedChapterId = imported.books[1]!.chapters[0]!.id;
  expect(importedChapterId === chapter.id).toBe(false);
  expect(imported.books[1]!.ideaMoveCounts[importedChapterId]).toBe(3);
  await again.press('id:open-editor'); await again.type('id:manuscript', '第四段');
  await again.press('id:select-all'); await again.press('id:selection-move-to-ideas');
  expect(JSON.parse(again.storage()[STORAGE_KEY]!).books[1].ideas[1].title).toBe('第一章-4');
}, 90000);

test('move action stays out of outline, characters and ideas; empty writing does not create entries', async () => {
  for (const section of ['outline', 'characters', 'ideas', 'writing'] as const) {
    const value = initialWorkspace(), book = value.books[0]!, character = createCharacter('人物'), idea = createIdea('笔记');
    character.doc = document('人设正文'); idea.doc = document('待定正文'); book.outline = document('大纲正文');
    book.characters.push(character); book.ideas.push(idea);
    value.position = { ...value.position, section, characterId: section === 'characters' ? character.id : '', ideaId: section === 'ideas' ? idea.id : '' };
    const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
    await app.waitFor('id:resume'); await app.press('id:resume'); await app.press('id:select-all');
    expect(app.shows('id:writing-selection-menu')).toBe(false);
    expect(app.shows('id:move-to-ideas')).toBe(section === 'writing');
    if (section === 'writing') expect(app.enabled('id:move-to-ideas')).toBe(false);
    expect(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].ideas).toHaveLength(1);
  }
});

test('multi-paragraph whole-chapter moves preserve blocks and a different chapter starts at one', async () => {
  const value = initialWorkspace(), book = value.books[0]!;
  const chapter = createChapter(); book.chapters.push(chapter); chapter.doc = document('首段\n末段');
  chapter.doc.content![1]!.attrs = { textAlign: 'right' };
  value.position.chapterId = chapter.id;
  const app = await open('./TestApp.tsx', { platform: 'web', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume'); await app.press('id:select-all');
  await app.press('id:selection-move-to-ideas');
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
  expect(saved.books[0]!.ideas[0]!.title).toBe('第二章-1');
  expect(plainText(saved.books[0]!.ideas[0]!.doc)).toBe('　　首段\n　　末段');
  expect(saved.books[0]!.ideas[0]!.doc.content![1]!.attrs?.textAlign).toBe('right');
  expect(plainText(saved.books[0]!.chapters[1]!.doc)).toBe('');
});

test('reversed cross-paragraph selection moves only its range and leaves chapter comments in place', async () => {
  const value = initialWorkspace(), chapter = value.books[0]!.chapters[0]!;
  chapter.doc = document('甲乙\n丙丁');
  chapter.doc.content![0]!.content![0]!.marks = [{ type: 'italic' }, { type: 'annotation', attrs: { id: 'note' } }];
  chapter.comments.push({ id: 'note', quote: '甲乙', text: '批注内容', createdAt: new Date().toISOString() });
  value.position.anchor = 6; value.position.head = 2;
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume'); await app.press('id:selection-move-to-ideas');
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
  expect(plainText(saved.books[0]!.chapters[0]!.doc)).toBe('　　甲丁');
  expect(saved.books[0]!.chapters[0]!.comments).toEqual(chapter.comments);
  expect(plainText(saved.books[0]!.ideas[0]!.doc)).toBe('乙\n　　丙');
  expect(saved.books[0]!.ideas[0]!.doc.content![0]!.content![0]!.marks).toEqual([{ type: 'italic' }]);
});

test('selection menu copy, cut and select all keep working without allocating a move number', async () => {
  const value = initialWorkspace(); value.books[0]!.chapters[0]!.doc = document('甲乙丙丁');
  value.position.anchor = 2; value.position.head = 3;
  const app = await open('./TestApp.tsx', { platform: 'android', clock: {}, storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume'); await app.press('id:selection-copy');
  expect(app.clipboard()).toBe('乙'); await app.press('id:selection-all'); await app.press('id:selection-cut');
  expect(app.clipboard()).toBe('　　甲乙丙丁');
  await app.clock!.fastForward(60_000);
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
  expect(plainText(saved.books[0]!.chapters[0]!.doc)).toBe('');
  expect(saved.books[0]!.ideas).toHaveLength(0); expect(saved.books[0]!.ideaMoveCounts).toEqual({});
  await app.press('id:keep-empty-chapter');
  await app.press('label:撤销');
  await app.clock!.fastForward(60_000);
  expect(plainText(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0].doc)).toBe('　　甲乙丙丁');
});

test('a rejected move restores recently typed text without consuming a number or creating a note', async () => {
  const value = initialWorkspace(), book = value.books[0]!;
  book.ideaMoveCounts[book.chapters[0]!.id] = Number.MAX_SAFE_INTEGER;
  const app = await open('./TestApp.tsx', { platform: 'android', clock: {}, storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor');
  await app.type('id:manuscript', '刚输入的正文不能丢失'); await app.press('id:select-all'); await app.press('id:selection-move-to-ideas');
  expect(app.texts()).toContain('移入待定区失败：本章移入待定区的序号已达上限。');
  await app.clock!.fastForward(60_000);
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
  expect(plainText(saved.books[0]!.chapters[0]!.doc)).toBe('　　刚输入的正文不能丢失');
  expect(saved.books[0]!.ideas).toHaveLength(0);
  expect(saved.books[0]!.ideaMoveCounts[book.chapters[0]!.id]).toBe(Number.MAX_SAFE_INTEGER);
  await app.press('id:copy-selection'); expect(app.clipboard()).toBe('　　刚输入的正文不能丢失');
});
