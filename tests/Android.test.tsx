import { test, expect, open } from 'nsh/test';
import { STORAGE_KEY, initialWorkspace, document, plainText } from '../lib/model.ts';

test('the phone theme picker selects a palette and a legacy dark backup restores it to dark mode', async () => {
  const app = await open('./TestApp.tsx', { platform: 'android', width: 360, height: 740 });
  await app.waitFor('id:theme');
  await app.press('id:theme');
  await app.press('专业效率');
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).theme).toBe('light');
  const original = initialWorkspace();
  original.theme = 'dark';
  await app.press('label:书架');
  await app.press('id:import');
  await app.type('id:import-content', JSON.stringify({ format: 'novel-editor-backup', workspace: original }));
  await app.press('id:confirm-import');
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).theme).toBe('dark');
  await app.press('id:theme');
  await app.press('东方国风');
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).theme).toBe('oriental');
});

test('Android search replaces the current document in one undo step and preserves formatting', async () => {
  const value = initialWorkspace();
  const chapter = value.books[0]!.chapters[0]!;
  chapter.doc = document('海风与海风');
  chapter.doc.content![0]!.content![0]!.marks = [{ type: 'bold' }];
  chapter.note = '海风备注';
  // Headless defaults to 390x844; on a real Android target use the device viewport.
  const app = await open('./TestApp.tsx', {
    platform: 'android', clock: {}, storage: { [STORAGE_KEY]: JSON.stringify(value) },
  });
  await app.waitFor('id:open-editor');
  await app.press('id:open-editor');
  await app.press('id:search-replace');
  await app.type('id:find-text', '海风');
  await app.type('id:replace-text', '山雨');
  expect(app.texts()).toContain('1 / 2 处');
  await app.press('id:replace-all');
  await app.clock!.fastForward(60_000);
  const changed = JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0];
  expect(plainText(changed.doc)).toBe('　　山雨与山雨');
  expect(changed.doc.content[0].content.find((node: { text: string }) => node.text.trim()).marks).toEqual([{ type: 'bold' }]);
  expect(changed.note).toBe('海风备注');
  await app.press('label:撤销');
  await app.clock!.fastForward(60_000);
  expect(plainText(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0].doc)).toBe('　　海风与海风');
});

test('body editing opens a separate page, selects typed text, copies and persists across back navigation', async () => {
  const app = await open('./TestApp.tsx', { platform: 'android', clock: {} });
  await app.waitFor('id:open-editor');
  expect(app.shows('id:manuscript')).toBe(false);
  await app.press('id:open-editor');
  expect(app.shows('id:theme')).toBe(false);
  await app.type('id:manuscript', '海风吹过山谷');
  await app.press('id:select-all');
  await app.press('id:copy-selection');
  expect(app.clipboard()).toBe('　　海风吹过山谷');
  await app.clock!.fastForward(60_000);
  const selected = JSON.parse(app.storage()[STORAGE_KEY]!).position;
  expect(selected.anchor).toBe(1);
  expect(selected.head).toBe(9);
  await app.press('id:bold');
  await app.clock!.fastForward(60_000);
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0].doc.content[0].content.find((node: { text: string }) => node.text.trim()).marks).toEqual([{ type: 'bold' }]);
  await app.back();
  await app.waitFor('id:open-editor');
  expect(app.texts()).toContain('　　海风吹过山谷');
  await app.press('id:open-editor');
  await app.press('id:copy-selection');
  expect(app.clipboard()).toBe('　　海风吹过山谷');
  await app.press('label:撤销');
  // Returning creates a new session, so loading saved content must not create an undo step.
  expect(plainText(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0].doc)).toBe('　　海风吹过山谷');
});

test('long press selects a mobile word and keeps a usable selection after saving', async () => {
  const value = initialWorkspace();
  value.books[0]!.chapters[0]!.doc = document('hello world');
  const app = await open('./TestApp.tsx', { platform: 'android', clock: {}, storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:open-editor');
  await app.press('id:open-editor');
  await app.longPress('id:touch-manuscript');
  await app.waitFor('id:selection-head');
  expect(app.shows('id:writing-selection-menu')).toBe(true);
  await app.press('id:copy-selection');
  expect(app.clipboard()).toBe('hello');
  await app.press('id:editor-comment');
  await app.type('id:comment-text', '选区批注');
  await app.press('label:保存批注');
  const saved = JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0];
  expect(saved.comments[0].quote).toBe('hello');
  expect(saved.comments[0].text).toBe('选区批注');
  expect(plainText(saved.doc)).toBe('　　hello world');
  await app.drag('id:selection-head', { x: -24, y: 0 });
  await app.clock!.fastForward(60_000);
  const dragged = JSON.parse(app.storage()[STORAGE_KEY]!).position;
  expect(dragged.anchor).toBe(3);
  expect(dragged.head < 8).toBe(true);
  expect(plainText(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0].doc)).toBe('　　hello world');
});

test('editor remains usable with the reduced viewport of a software keyboard', async () => {
  const app = await open('./TestApp.tsx', { platform: 'android' });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor');
  await app.setViewport(390, 360);
  expect(app.shows('id:manuscript')).toBe(true);
  expect(app.shows('id:editor-back')).toBe(true);
  await app.type('id:manuscript', '小屏幕也能继续写作');
  await app.press('id:select-all'); await app.press('id:copy-selection');
  expect(app.clipboard()).toBe('　　小屏幕也能继续写作');
  await app.press('id:editor-back');
  await app.setViewport(390, 844);
  expect(app.texts()).toContain('　　小屏幕也能继续写作');
});
