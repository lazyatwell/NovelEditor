import { test, expect, open } from 'nsh/test';
import { STORAGE_KEY, initialWorkspace, plainText } from '../lib/model.ts';

function fixture() {
  const value = initialWorkspace();
  value.books[0]!.chapters[0]!.doc = { type: 'doc', content: [
    { type: 'paragraph', attrs: { textAlign: null }, content: [{ type: 'text', text: '　　原稿' }] },
  ] };
  value.books[0]!.chapters[0]!.editableIndent = true;
  value.position.anchor = value.position.head = 5;
  return { [STORAGE_KEY]: JSON.stringify(value) };
}

test('body edits stay live but persist on a fixed 60-second deadline, including formatting and selection', async () => {
  const app = await open('./TestApp.tsx', { platform: 'android', clock: {}, storage: fixture() });
  await app.waitFor('id:resume'); await app.press('id:resume');
  const before = app.storage()[STORAGE_KEY];
  await app.type('id:manuscript', 'A');
  expect(app.texts()).toContain('　　原稿A');
  expect(app.texts()).toContain('待保存');
  expect(app.texts()).toContain('待同步');
  expect(app.storage()[STORAGE_KEY]).toBe(before);
  await app.clock!.fastForward(58_000);
  await app.type('id:manuscript', 'B'); await app.press('id:select-all'); await app.press('id:bold');
  expect(app.storage()[STORAGE_KEY]).toBe(before);
  await app.clock!.fastForward(2_000);
  const saved = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(plainText(saved.books[0].chapters[0].doc)).toBe('　　原稿AB');
  expect(saved.books[0].chapters[0].doc.content[0].content.find((node: any) => node.text.trim()).marks).toEqual([{ type: 'bold' }]);
  expect(saved.position.anchor).toBe(1); expect(saved.position.head).toBe(7);
  expect(app.texts()).toContain('已保存');
  expect(app.texts()).toContain('待同步');
  expect(app.shows('已同步')).toBe(false);
  await app.press('id:copy-selection'); expect(app.clipboard()).toBe('　　原稿AB');
  const idle = app.storage()[STORAGE_KEY];
  await app.clock!.fastForward(120_000); expect(app.storage()[STORAGE_KEY]).toBe(idle);
  await app.type('id:manuscript', '下一轮'); expect(app.storage()[STORAGE_KEY]).toBe(idle);
  await app.clock!.fastForward(60_000);
  expect(plainText(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0].doc)).toBe('下一轮');
  await app.press('label:撤销');
  expect(app.texts()).toContain('　　原稿AB');
  expect(app.spanStyle('id:manuscript >> text:原稿').fontWeight).toBe(700);
});

for (const exit of ['header', 'system'] as const) test(`${exit} back saves pending edits immediately and restores them after reopening`, async () => {
  const app = await open('./TestApp.tsx', { platform: 'android', clock: {}, storage: fixture() });
  await app.waitFor('id:resume'); await app.press('id:resume');
  const before = app.storage()[STORAGE_KEY];
  await app.type('id:manuscript', '未满一分钟'); await app.press('id:select-all'); await app.press('id:bold');
  expect(app.storage()[STORAGE_KEY]).toBe(before);
  if (exit === 'header') await app.press('id:editor-back'); else await app.back();
  await app.waitFor('id:open-editor');
  const saved = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(plainText(saved.books[0].chapters[0].doc)).toBe('　　原稿未满一分钟');
  expect(saved.books[0].chapters[0].doc.content[0].content.find((node: any) => node.text.trim()).marks).toEqual([{ type: 'bold' }]);
  expect(saved.position.anchor).toBe(1); expect(saved.position.head).toBe(10);
  const again = await open('./TestApp.tsx', { platform: 'android', clock: {}, storage: app.storage() });
  await again.waitFor('id:resume'); await again.press('id:resume');
  await again.press('id:copy-selection'); expect(again.clipboard()).toBe('　　原稿未满一分钟');
  expect(again.spanStyle('id:manuscript >> text:原稿').fontWeight).toBe(700);
  // Re-entering must start a fresh deadline, without the previous page's timer firing early.
  await again.type('id:manuscript', '重新编辑');
  const previous = again.storage()[STORAGE_KEY];
  await again.clock!.fastForward(30_000); expect(again.storage()[STORAGE_KEY]).toBe(previous);
  await again.press('id:editor-back');
  expect(plainText(JSON.parse(again.storage()[STORAGE_KEY]!).books[0].chapters[0].doc)).toBe('重新编辑');
});

test('cursor-only selection changes wait for autosave and are flushed when leaving', async () => {
  const app = await open('./TestApp.tsx', { platform: 'android', clock: {}, storage: fixture() });
  await app.waitFor('id:resume'); await app.press('id:resume');
  const before = JSON.parse(app.storage()[STORAGE_KEY]!);
  await app.press('id:select-all');
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).position).toEqual(before.position);
  expect(app.texts()).toContain('选中 2 字');
  await app.press('id:editor-back');
  const saved = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(saved.position.anchor).toBe(1); expect(saved.position.head).toBe(5);
  expect(saved.books).toEqual(before.books);
});
