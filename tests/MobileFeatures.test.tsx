import { normalizeManuscript } from '../lib/indentation.ts';
import { test, expect, open } from 'nsh/test';
import { initialWorkspace, STORAGE_KEY, document, createBook, createCharacter, createIdea, validateWorkspace } from '../lib/model.ts';

test('tapping annotated text opens its comment and an outside press dismisses it', async () => {
  const value = initialWorkspace(), chapter = value.books[0]!.chapters[0]!;
  chapter.doc = document('普通正文位置\n带批注正文\n另一段批注');
  // Native text selectors press the center of the whole rendered line box.
  chapter.doc.content!.forEach((paragraph) => { paragraph.attrs = { textAlign: 'center' }; });
  chapter.doc.content![1]!.content![0]!.marks = [{ type: 'annotation', attrs: { id: 'note-a' } }];
  chapter.comments.push({ id: 'note-a', quote: '带批注正文', text: '这里补充人物动机。', createdAt: new Date().toISOString() });
  chapter.doc.content![2]!.content![0]!.marks = [{ type: 'annotation', attrs: { id: 'note-b' } }];
  chapter.comments.push({ id: 'note-b', quote: '另一段批注', text: '核对故事时间线。', createdAt: new Date().toISOString() });
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor');
  await app.press('text:带批注正文'); await app.waitFor('id:annotation-popup');
  expect(app.texts()).toContain('这里补充人物动机。');
  await app.screenshot('test-results/android/annotation-popup.png');
  await app.press('id:hide-keyboard'); expect(app.shows('id:annotation-popup')).toBe(false);
  await app.press('text:带批注正文'); await app.waitFor('id:annotation-popup');
  await app.press('text:普通正文位置'); expect(app.shows('id:annotation-popup')).toBe(false);
  await app.press('text:另一段批注'); await app.waitFor('id:annotation-popup');
  expect(app.texts()).toContain('核对故事时间线。');
  await app.press('id:close-annotation'); expect(app.shows('id:annotation-popup')).toBe(false);
  await app.press('text:另一段批注'); await app.waitFor('id:annotation-popup');
  await app.press('id:editor-back'); await app.press('label:备注 / 批注'); await app.press('label:隐藏');
  await app.press('id:add-comment'); await app.press('text:带批注正文');
  expect(app.shows('id:annotation-popup')).toBe(false);
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0].doc).toEqual(normalizeManuscript(chapter.doc).doc);
}, 90000);

test('native entry lists show swipe actions and a readable delete confirmation', async () => {
  const value = initialWorkspace(), book = value.books[0]!;
  book.characters.push(createCharacter('林舟'), createCharacter('沈月'));
  book.ideas.push(createIdea('山谷里的重逢'), createIdea('另一种结局'));
  value.position.section = 'characters';
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  const character = book.characters[0]!, idea = book.ideas[0]!;
  await app.waitFor(`id:character-${character.id}`); await app.drag(`id:character-${character.id}`, { x: -95, y: 0 });
  await app.screenshot('test-results/android/character-swipe.png');
  await app.press(`id:delete-character-${character.id}`); await app.waitFor('id:confirm-delete-entry');
  await app.screenshot('test-results/android/delete-confirmation.png');
  await app.press('id:cancel-delete-entry');
  await app.press('label:书架'); await app.press('id:section-ideas');
  await app.drag(`id:idea-${idea.id}`, { x: -95, y: 0 });
  await app.screenshot('test-results/android/idea-swipe.png');
  expect(app.shows(`id:delete-idea-${idea.id}`)).toBe(true);
});

test('short bookshelf scrolls to all sections and history/import without confusing vertical gestures with deletion', async () => {
  const value = initialWorkspace(), book = value.books[0]!;
  book.title = '第一部作品'; value.books.push(...Array.from({ length: 7 }, (_, i) => createBook(`第${i + 2}部作品`)));
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('label:书架'); await app.press('label:书架');
  await app.scroll('id:book-list-scroll', 160);
  expect(app.shows('id:confirm-delete-book')).toBe(false); expect(app.shows('id:manuscript')).toBe(false);
  await app.scroll('id:book-list-scroll', -2000);
  await app.press(`id:book-${book.id}`);
  for (const section of ['writing', 'outline', 'characters', 'ideas']) {
    await app.scroll('id:bookshelf-scroll', 220);
    await app.press(`id:section-${section}`);
    expect(validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!)).position.section).toBe(section);
    await app.press('label:书架');
  }
  await app.scroll('id:bookshelf-scroll', 2000);
  await app.screenshot('test-results/android/bookshelf-bottom.png');
  await app.press('id:history'); expect(app.texts()).toContain('历史记录'); await app.press('label:关闭');
  await app.press('id:import'); expect(app.shows('id:import-content')).toBe(true); await app.press('label:关闭');
  await app.scroll('id:bookshelf-scroll', -2000);
  await app.press('id:new-book'); await app.type('id:new-book-title', '横屏新作品'); await app.press('id:create-book');
  expect(validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!)).books).toHaveLength(9);
});

test('long annotation scrolls inside its popup, closes explicitly or outside, and preserves editing and selection', async () => {
  const value = initialWorkspace(), chapter = value.books[0]!.chapters[0]!;
  chapter.doc = document('带批注的正文'); chapter.doc.content![0]!.attrs = { textAlign: 'center' };
  chapter.doc.content![0]!.content![0]!.marks = [{ type: 'annotation', attrs: { id: 'long-note' } }];
  chapter.comments.push({ id: 'long-note', quote: '带批注的正文', text: Array.from({ length: 18 }, (_, i) => `第${i + 1}条修改建议，请保留完整内容。`).join('\n'), createdAt: new Date().toISOString() });
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor');
  await app.press('text:带批注的正文'); await app.waitFor('id:annotation-popup');
  await app.scroll('id:annotation-popup-scroll', 2000); expect(app.shows('id:annotation-popup')).toBe(true);
  await app.screenshot('test-results/android/annotation-long.png');
  await app.press('id:close-annotation'); expect(app.shows('id:annotation-popup')).toBe(false);
  await app.press('text:带批注的正文'); await app.waitFor('id:annotation-popup');
  await app.press('id:hide-keyboard'); expect(app.shows('id:annotation-popup')).toBe(false);
  await app.longPress('text:带批注的正文'); expect(app.shows('id:annotation-popup')).toBe(false);
  await app.press('id:select-all'); await app.press('id:copy-selection'); expect(app.clipboard()).toBe('　　带批注的正文');
  await app.press('id:bold'); await app.press('id:editor-back');
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
  expect(saved.books[0]!.chapters[0]!.comments).toEqual(chapter.comments);
  expect(saved.books[0]!.chapters[0]!.doc.content![0]!.content!.find(node => node.text?.trim())!.marks!.some((mark) => mark.type === 'bold')).toBe(true);
}, 90000);

test('native bookshelf deletion keeps the complete manuscript readable in independent history', async () => {
  const value = initialWorkspace(), book = value.books[0]!;
  book.title = '山海之间：一封来自远方的信'; book.chapters[0]!.doc = document('手机上保留的完整正文。');
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('label:书架'); await app.press('label:书架');
  await app.drag(`id:book-${book.id}`, { x: -95, y: 0 });
  await app.screenshot('test-results/android/book-swipe.png');
  await app.press(`id:delete-book-${book.id}`); await app.waitFor('id:confirm-delete-book');
  await app.screenshot('test-results/android/book-delete-confirmation.png');
  await app.press('id:cancel-delete-book'); expect(app.shows(`id:delete-book-${book.id}`)).toBe(false);
  await app.drag(`id:book-${book.id}`, { x: -95, y: 0 }); await app.press(`id:delete-book-${book.id}`); await app.press('id:confirm-delete-book');
  await app.waitFor('id:books-empty');
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
  expect(saved.books).toHaveLength(0); expect(saved.deletedBooks[0]!.chapters).toEqual(book.chapters.map(chapter => ({ ...chapter, doc: normalizeManuscript(chapter.doc).doc })));
  await app.press('id:history'); await app.press(`id:preview-archive-${saved.deletedBooks[0]!.id}`);
  await app.screenshot('test-results/android/deleted-book-history.png');
  expect(app.texts()).toContain('　　手机上保留的完整正文。');
});
