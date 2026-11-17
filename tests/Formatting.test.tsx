import { test, expect, open } from 'nsh/test';
import { STORAGE_KEY, initialWorkspace, document } from '../lib/model.ts';

test('underline and strike render together, toggle independently and survive reopening', async () => {
  const value = initialWorkspace();
  value.books[0]!.chapters[0]!.doc = document('格式组合测试');
  const app = await open('./TestApp.tsx', { platform: 'web', clock: {}, storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor');
  await app.press('id:select-all');
  await app.press('label:下划线'); await app.press('label:删除线');
  await app.clock!.fastForward(60_000);
  const style = () => app.spanStyle('id:manuscript >> text:格式组合测试');
  const marks = () => JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0].doc.content[0].content.find((node: { text: string }) => node.text.includes('格式组合测试')).marks.map((m: { type: string }) => m.type);
  expect(marks()).toContain('strike'); expect(marks()).toContain('underline');
  expect(app.storage()[STORAGE_KEY]!.includes('novelStrike')).toBe(false);
  expect(style().underline).toBe(true); expect(style().lineThrough).toBe(true);
  await app.press('label:删除线');
  expect(style().underline).toBe(true); expect(style().lineThrough).toBe(false);
  await app.press('label:撤销');
  expect(style().underline).toBe(true); expect(style().lineThrough).toBe(true);
  await app.press('id:editor-back'); await app.press('id:open-editor');
  expect(style().underline).toBe(true); expect(style().lineThrough).toBe(true);
  await app.press('id:select-all'); await app.press('label:下划线');
  expect(style().underline).toBe(false); expect(style().lineThrough).toBe(true);
});

test('typing with both marks and replacing text keeps the combined decoration', async () => {
  const app = await open('./TestApp.tsx', { platform: 'web', clock: {} });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor');
  await app.press('label:删除线'); await app.press('label:下划线');
  await app.type('id:manuscript', '海风');
  expect(app.spanStyle('id:manuscript >> text:海风').underline).toBe(true);
  expect(app.spanStyle('id:manuscript >> text:海风').lineThrough).toBe(true);
  await app.press('id:search-replace'); await app.type('id:find-text', '海风');
  await app.type('id:replace-text', '山雨'); await app.press('id:replace-all');
  await app.clock!.fastForward(60_000);
  expect(app.spanStyle('id:manuscript >> text:山雨').underline).toBe(true);
  expect(app.spanStyle('id:manuscript >> text:山雨').lineThrough).toBe(true);
  expect(app.storage()[STORAGE_KEY]!.includes('novelStrike')).toBe(false);
});

test('alignment buttons save every selected paragraph and heading and support undo', async () => {
  const value = initialWorkspace();
  value.books[0]!.chapters[0]!.doc = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '第一段' }] },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '第二段标题' }] },
  ] };
  const app = await open('./TestApp.tsx', { platform: 'web', clock: {}, storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor'); await app.press('id:select-all');
  const alignment = () => JSON.parse(app.storage()[STORAGE_KEY]!).books[0].chapters[0].doc.content.slice(0, 2).map((n: { attrs: { textAlign: string } }) => n.attrs.textAlign);
  for (const [label, expected] of [['居中', 'center'], ['右对齐', 'right'], ['左对齐', 'left']]) {
    await app.press(`label:${label}`);
    await app.clock!.fastForward(60_000);
    expect(alignment()).toEqual([expected, expected]);
  }
  await app.press('label:撤销'); await app.clock!.fastForward(60_000); expect(alignment()).toEqual(['right', 'right']);
  await app.press('label:重做'); await app.clock!.fastForward(60_000); expect(alignment()).toEqual(['left', 'left']);
  await app.press('id:editor-back'); await app.press('id:open-editor');
  expect(alignment()).toEqual(['left', 'left']);
});
