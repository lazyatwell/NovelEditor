import { test, expect, open } from 'nsh/test';
import { initialWorkspace, createChapter, createBook, document, plainText, STORAGE_KEY, backup, validateWorkspace } from '../lib/model.ts';

function fixture() {
  const value = initialWorkspace(), book = value.books[0]!;
  book.chapters.push(createChapter(), createChapter());
  book.chapters.forEach((chapter, i) => { chapter.doc = document(['　　前章', '　　甲乙\n　　丙丁', '　　后章'][i]!); chapter.editableIndent = true; });
  value.position.chapterId = book.chapters[1]!.id;
  return value;
}

test('new chapter always appends while insert-before follows the selected chapter', async () => {
  const value = fixture(), original = value.books[0]!.chapters.map(c => c.id);
  value.position.chapterId = original[0]!;
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('label:目录'); await app.press('label:目录'); await app.press('id:new-chapter');
  let saved = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(saved.books[0].chapters.slice(0,3).map((c:any)=>c.id)).toEqual(original);
  expect(saved.position.chapterId).toBe(saved.books[0].chapters[3].id);
  await app.press('label:目录'); await app.press(`id:chapter-${original[1]}`);
  await app.press('label:目录'); await app.press('id:insert-before');
  saved = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(saved.books[0].chapters[1].id).toBe(saved.position.chapterId);
  expect(saved.books[0].chapters[2].id).toBe(original[1]);
});

test('backspace deletes both indentation characters, joins the previous paragraph, and survives reopening and import', async () => {
  const value = fixture(); value.position.anchor = value.position.head = 9;
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume'); await app.type('id:manuscript', '');
  // Inspect live paragraphs without advancing time between keys, preserving undo grouping.
  await app.keyboard.press('backspace'); expect(app.texts()).toContain('　丙丁');
  await app.keyboard.press('backspace'); expect(app.texts()).toContain('丙丁');
  await app.press('id:editor-save-history');
  await app.keyboard.press('backspace'); expect(app.texts()).toContain('　　甲乙丙丁');
  await app.press('label:撤销'); expect(app.texts()).toContain('　　甲乙'); expect(app.texts()).toContain('　　丙丁');
  await app.press('label:重做'); expect(app.texts()).toContain('　　甲乙丙丁');
  await app.press('id:editor-back'); await app.press('id:open-editor');
  expect(plainText(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[1].doc)).toBe('　　甲乙丙丁');
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
  saved.books[0]!.chapters[1]!.doc = document('无缩进\n　一个空格');
  const again = await open('./TestApp.tsx', { platform:'android',storage:{[STORAGE_KEY]:JSON.stringify(saved)} });
  await again.waitFor('label:书架'); await again.press('label:书架'); await again.press('id:import');
  await again.paste('id:import-content',{text:backup(saved)}); await again.press('id:confirm-import');
  expect(plainText(JSON.parse(again.storage()[STORAGE_KEY]!).books[1].chapters[1].doc)).toBe('无缩进\n　一个空格');
});

for (const direction of ['previous','next'] as const) test(`move ${direction} is atomic, preserves rich text/comments, and cannot be half-undone`, async () => {
  const value = fixture(), source = value.books[0]!.chapters[1]!;
  source.doc.content![0]!.content![0]!.marks = [{type:'bold'}, {type:'annotation',attrs:{id:'comment'}}];
  source.comments.push({id:'comment',quote:'甲乙',text:'保留批注',createdAt:new Date().toISOString()});
  const other = createBook('别的作品'); other.chapters[0]!.editableIndent=true; value.books.push(other);
  value.position.anchor = direction === 'previous' ? 5 : 1;
  value.position.head = direction === 'previous' ? 3 : 11;
  const app = await open('./TestApp.tsx',{platform:'android',storage:{[STORAGE_KEY]:JSON.stringify(value)}});
  await app.waitFor('id:resume'); await app.press('id:resume');
  expect(app.shows('id:selection-move-previous')).toBe(true);
  expect(app.shows('id:selection-move-next')).toBe(direction === 'next');
  await app.press(`id:selection-move-${direction}`);
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!)), book=saved.books[0]!;
  expect(plainText(book.chapters[1]!.doc)).toBe(direction==='previous'?'　　\n　　丙丁':'');
  expect(plainText(book.chapters[direction==='previous'?0:2]!.doc)).toBe(direction==='previous'?'　　前章\n　　甲乙':'　　甲乙\n　　丙丁\n　　后章');
  expect(book.snapshots).toHaveLength(1); expect(book.snapshots[0]!.chapters[1]!.comments).toEqual(source.comments);
  const target=book.chapters[direction==='previous'?0:2]!;
  expect(target.comments[0]!.text).toBe('保留批注'); expect(target.comments[0]!.id === 'comment').toBe(false);
  expect(saved.books[1]).toEqual(other);
  if (direction === 'next') await app.press('id:keep-empty-chapter');
  await app.press('label:撤销');
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters).toEqual(book.chapters);
  const again=await open('./TestApp.tsx',{platform:'android',storage:app.storage()});
  await again.waitFor('id:resume'); await again.press('id:resume');
  expect(JSON.parse(again.storage()[STORAGE_KEY]!).books[0].chapters).toEqual(book.chapters);
});

test('middle selections and missing adjacent chapters never offer an invalid move', async()=>{
  for (const [index,anchor,head,previous,next] of [[1,4,8,false,false],[0,1,5,false,true],[2,1,5,true,false]] as const) {
    const value=fixture(); value.position.chapterId=value.books[0]!.chapters[index]!.id;
    value.position.anchor=anchor;value.position.head=head;
    const app=await open('./TestApp.tsx',{platform:'android',storage:{[STORAGE_KEY]:JSON.stringify(value)}});
    await app.waitFor('id:resume');await app.press('id:resume');
    expect(app.shows('id:selection-move-previous')).toBe(previous); expect(app.shows('id:selection-move-next')).toBe(next);
  }
});

test('a tail selected inside a paragraph moves to the next chapter with two leading spaces', async () => {
  const value = fixture(); value.position.anchor = 10; value.position.head = 11;
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume'); await app.press('id:selection-move-next');
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
  expect(plainText(saved.books[0]!.chapters[2]!.doc)).toBe('　　丁\n　　后章');
  expect(plainText(saved.books[0]!.chapters[1]!.doc)).toBe('　　甲乙\n　　丙');
  const again = await open('./TestApp.tsx', { platform: 'android', storage: app.storage() });
  await again.waitFor('id:resume'); await again.press('id:resume');
  expect(JSON.parse(again.storage()[STORAGE_KEY]!).books).toEqual(saved.books);
});

test('existing editable chapters get a one-time repair without an empty-chapter prompt or repeated reindent', async () => {
  const value = fixture(); delete value.manuscriptIndentRepair;
  value.books[0]!.chapters[1]!.doc = document('缺少缩进\n　一格'); value.position.anchor = value.position.head = 1;
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume');
  expect(app.texts()).toContain('　　缺少缩进'); expect(app.texts()).toContain('　　一格');
  expect(app.shows('id:keep-empty-chapter')).toBe(false);
  await app.type('id:manuscript', ''); await app.keyboard.press('backspace'); await app.keyboard.press('backspace');
  await app.press('id:editor-back');
  const saved = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(saved.manuscriptIndentRepair).toBe(1);
  expect(plainText(saved.books[0].chapters[1].doc)).toBe('缺少缩进\n　　一格');
  const again = await open('./TestApp.tsx', { platform: 'android', storage: app.storage() });
  await again.waitFor('id:resume'); await again.press('id:resume');
  expect(again.texts()).toContain('缺少缩进');
  expect(JSON.parse(again.storage()[STORAGE_KEY]!).books).toEqual(saved.books);
});

test('the single toolbar preserves copy, cut, selection paste and caret paste', async()=>{
  const value=fixture(); value.position.anchor=3; value.position.head=5;
  const app=await open('./TestApp.tsx',{platform:'android',storage:{[STORAGE_KEY]:JSON.stringify(value)}});
  await app.waitFor('id:resume'); await app.press('id:resume');
  await app.press('id:selection-copy'); expect(app.clipboard()).toBe('甲乙');
  await app.press('id:selection-all'); await app.press('id:selection-paste');
  expect(app.texts()).toContain('甲乙');
  await app.press('id:select-all'); await app.press('id:selection-cut');
  expect(app.texts()).toContain('本章 0 字　/　全书 4 字');
  await app.press('id:keep-empty-chapter');
  await app.press('id:paste-at-cursor');
  expect(app.texts()).toContain('甲乙');
  await app.press('id:editor-back');
  expect(plainText(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[1].doc)).toBe('甲乙');
});

test('selected word count follows reverse selection, select-all, edits and a collapsed caret', async () => {
  const value = fixture();
  value.books[0]!.chapters[1]!.doc = document('　　甲A1，😀𠀀\n　乙B');
  value.position.anchor = 11; value.position.head = 3;
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume');
  expect(app.texts()).toContain('选中 4 字');
  await app.press('id:select-all'); expect(app.texts()).toContain('选中 6 字');
  await app.paste('id:manuscript', { text: '新 2！' }); expect(app.texts()).toContain('选中 0 字');
  await app.press('id:select-all'); expect(app.texts()).toContain('选中 2 字');
  await app.press('id:editor-back'); expect(app.shows('id:selection-word-count')).toBe(false);
});

test('keyboard bridge preserves the reversed range, search panel, menu and rich text', async () => {
  const value = fixture(); value.position.anchor = 5; value.position.head = 3;
  value.books[0]!.chapters[1]!.doc.content![0]!.content![0]!.marks = [{ type: 'bold' }];
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) },
    host: { handlers: { 'editor.keepKeyboard': true, 'editor.keyboard': true } } });
  await app.waitFor('id:resume'); await app.press('id:resume');
  await app.press('id:search-replace');
  const before = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(app.texts()).toContain('打开键盘');
  await app.press('id:hide-keyboard');
  expect(app.host.calls().filter(call => call.name === 'editor.keyboard').map(call => call.data)).toEqual([{ visible: true }]);
  expect(JSON.parse(app.storage()[STORAGE_KEY]!)).toEqual(before);
  expect(app.shows('id:find-text')).toBe(true);
  expect(app.shows('id:writing-selection-menu')).toBe(true);
  await app.press('id:selection-copy'); expect(app.clipboard()).toBe('甲乙');
  await app.press('id:selection-cut');
  await app.press('id:editor-back');
  expect(plainText(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[1].doc)).toBe('　　\n　　丙丁');
});

test('backspace deletes one grapheme or the range, with no delayed deletion after release', async () => {
  const value = fixture(); value.books[0]!.chapters[1]!.doc = document('　　甲𠀀👩‍💻乙');
  value.position.anchor = value.position.head = 12;
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume'); await app.type('id:manuscript', '');
  await app.keyboard.press('backspace'); expect(app.texts()).toContain('　　甲𠀀👩‍💻');
  await app.keyboard.press('backspace'); expect(app.texts()).toContain('　　甲𠀀');
  await app.keyboard.press('backspace'); expect(app.texts()).toContain('　　甲');
  await app.wait(180); expect(app.texts()).toContain('　　甲');
  await app.press('id:select-all'); await app.keyboard.press('backspace'); expect(app.texts()).toContain('本章 0 字　/　全书 4 字');
  await app.press('id:keep-empty-chapter');
  await app.press('label:撤销'); expect(app.texts()).toContain('　　甲𠀀👩‍💻乙');
  await app.press('id:editor-back');
  expect(plainText(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[1].doc)).toBe('　　甲𠀀👩‍💻乙');
});

test('handle dragging keeps the menu and saves the released position at the autosave deadline', async () => {
  const value = fixture();
  value.books[0]!.chapters[1]!.doc = document(Array.from({ length: 30 }, (_, i) => `　　第${i}行甲乙丙丁`).join('\n'));
  value.position.anchor = 3; value.position.head = 5;
  const app = await open('./TestApp.tsx', { platform: 'android', clock: {}, storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume'); await app.waitFor('id:selection-head');
  const before = JSON.parse(app.storage()[STORAGE_KEY]!);
  await app.dragAndHold('id:selection-head', { y: 110 });
  expect(app.shows('id:writing-selection-menu')).toBe(false);
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).position).toEqual(before.position);
  await app.drop();
  expect(app.shows('id:writing-selection-menu')).toBe(true);
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).position).toEqual(before.position);
  await app.clock!.fastForward(60_000);
  const saved = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(saved.position.head > before.position.head).toBe(true);
  expect(saved.position.anchor).toBe(before.position.anchor);
  expect(saved.books).toEqual(before.books);
  await app.wait(120); expect(JSON.parse(app.storage()[STORAGE_KEY]!).position).toEqual(saved.position);
});
