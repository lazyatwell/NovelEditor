import { test, expect, open } from 'nsh/test';
import { STORAGE_KEY, initialWorkspace, createBook, createChapter, createCharacter, createIdea, document, plainText, backup, snapshot } from '../lib/model.ts';

test('writing normalizes pasted paragraph prefixes, typing, undo and reopening without duplicating indentation', async () => {
  const app = await open('./TestApp.tsx', { platform: 'android', clock: {} });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor');
  await app.press('id:select-all');
  await app.paste('id:manuscript', { text: '无缩进\n　一个\n　　两个\n　　　三个\n    空格\n\t制表符' });
  await app.clock!.fastForward(60_000);
  const text = () => plainText(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0].doc);
  const expected = '　　无缩进\n　　一个\n　　两个\n　　三个\n　　空格\n　　制表符';
  expect(text()).toBe(expected);
  await app.press('id:editor-back'); await app.press('id:open-editor');
  await app.type('id:manuscript', '\n新段落');
  await app.clock!.fastForward(60_000);
  expect(text()).toBe(expected + '\n　　新段落');
  await app.press('label:撤销'); await app.clock!.fastForward(60_000); expect(text()).toBe(expected);
  await app.press('label:重做'); await app.clock!.fastForward(60_000); expect(text()).toBe(expected + '\n　　新段落');
  await app.press('id:editor-back'); await app.press('id:open-editor');
  expect(text()).toBe(expected + '\n　　新段落');
});

test('import normalizes live manuscripts and preserves the original historical snapshot and annotations', async () => {
  const source = initialWorkspace(), book = source.books[0]!;
  book.chapters[0]!.doc = document('　　　旧正文\n　　已有缩进');
  book.chapters[0]!.doc.content![0]!.content![0]!.marks = [{ type: 'bold' }];
  book.snapshots.push(snapshot(book, '原始历史'));
  const app = await open('./TestApp.tsx', { platform: 'android' });
  await app.waitFor('label:书架'); await app.press('label:书架'); await app.press('id:import');
  await app.paste('id:import-content', { text: '\uFEFF' + backup(source) }); await app.press('id:confirm-import');
  const imported = JSON.parse(app.storage()[STORAGE_KEY]!).books[1];
  expect(plainText(imported.chapters[0].doc)).toBe('　　旧正文\n　　已有缩进');
  expect(imported.chapters[0].doc.content[0].content[0].marks).toEqual([{ type: 'bold' }]);
  expect(plainText(imported.snapshots[0].chapters[0].doc)).toBe('　　　旧正文\n　　已有缩进');
});

for (const accept of [false, true]) test(`whole-book replace ${accept ? 'yes' : 'no'} preserves scope, formatting and a recoverable history`, async () => {
  const value = initialWorkspace(), book = value.books[0]!, other = createBook('另一部');
  book.chapters[0]!.doc = document('sea Sea'); book.chapters[0]!.note = 'sea备注';
  const next = createChapter(); next.doc = document('sea sea Sea'); next.doc.content![0]!.content![0]!.marks = [{ type: 'italic' }];
  book.chapters.push(next, createChapter()); book.outline = document('sea大纲');
  other.chapters[0]!.doc = document('sea'); value.books.push(other);
  const app = await open('./TestApp.tsx', { platform: 'android', clock: {}, storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor'); await app.press('id:search-replace');
  await app.type('id:find-text', 'sea'); await app.type('id:replace-text', 'seaside'); await app.press('id:match-case');
  await app.press('id:replace-all');
  expect(app.texts()).toContain('是否对其他章节进行搜索替换');
  await app.press(accept ? 'id:replace-book-yes' : 'id:replace-book-no');
  await app.clock!.fastForward(60_000);
  const saved = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(plainText(saved.books[0].chapters[0].doc)).toBe('　　seaside Sea');
  expect(plainText(saved.books[0].chapters[1].doc)).toBe(accept ? '　　seaside seaside Sea' : '　　sea sea Sea');
  expect(saved.books[0].chapters[1].doc.content[0].content.every((node: any) => node.marks?.some((mark: any) => mark.type === 'italic'))).toBe(true);
  expect(saved.books[0].chapters[0].note).toBe('sea备注'); expect(plainText(saved.books[0].outline)).toBe('sea大纲');
  expect(plainText(saved.books[1].chapters[0].doc)).toBe('　　sea');
  expect(saved.books[0].snapshots).toHaveLength(accept ? 1 : 0);
  if (accept) expect(plainText(saved.books[0].snapshots[0].chapters[1].doc)).toBe('　　sea sea Sea');
  await app.press('id:close-search'); await app.press('id:editor-back'); await app.press('id:open-editor');
  expect(plainText(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0].doc)).toBe('　　seaside Sea');
});

test('whole-book replacement can continue when the current chapter has no matches', async () => {
  const value = initialWorkspace(); const next = createChapter(); next.doc = document('海风海风'); value.books[0]!.chapters.push(next);
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor'); await app.press('id:search-replace');
  await app.type('id:find-text', '海风'); await app.type('id:replace-text', '雨'); await app.press('id:replace-all'); await app.press('id:replace-book-yes');
  expect(plainText(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[1].doc)).toBe('　　雨雨');
});

test('finishing single replacements asks about other chapters', async () => {
  const value = initialWorkspace(); value.books[0]!.chapters[0]!.doc = document('海风');
  const next = createChapter(); next.doc = document('海风'); value.books[0]!.chapters.push(next);
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor'); await app.press('id:search-replace');
  await app.type('id:find-text', '海风'); await app.type('id:replace-text', '雨'); await app.press('id:replace-one'); await app.press('id:replace-book-yes');
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters.map((chapter: any) => plainText(chapter.doc))).toEqual(['　　雨', '　　雨']);
});

test('all four editing pages save the latest full manuscript as history using their toolbar button', async () => {
  for (const section of ['writing', 'outline', 'characters', 'ideas'] as const) {
    const value = initialWorkspace(), book = value.books[0]!, person = createCharacter('人物'), idea = createIdea('待定');
    book.characters.push(person); book.ideas.push(idea); book.chapters[0]!.doc = document('正文');
    value.position = { ...value.position, section, characterId: section === 'characters' ? person.id : '', ideaId: section === 'ideas' ? idea.id : '' };
    const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
    await app.waitFor('id:resume'); await app.press('id:resume'); await app.type('id:manuscript', '最新输入');
    await app.press('id:editor-save-history');
    const saved = JSON.parse(app.storage()[STORAGE_KEY]!).books[0];
    expect(saved.snapshots).toHaveLength(1); expect(saved.snapshots[0].chapters).toEqual(saved.chapters);
    expect(plainText(saved.chapters[0].doc)).toBe(section === 'writing' ? '　　最新输入正文' : '　　正文');
    if (section !== 'writing') expect(plainText(section === 'outline' ? saved.outline : saved[section][0].doc)).toBe('最新输入');
  }
});
