import { test, expect, open } from 'nsh/test';
import { STORAGE_KEY, initialWorkspace, document } from '../lib/model.ts';
import { nodeSize } from '../lib/search.ts';

test('the native shelf repaints for every theme, including consecutive light palettes', async () => {
  const app = await open('./TestApp.tsx', { platform: 'windows', width: 1200, height: 800 });
  await app.waitFor('东方国风');
  await app.screenshot('test-results/themes/windows-default-oriental.png');
  for (const [slug, name] of [['light', '专业效率'], ['dark', '暗色模式'], ['oriental', '东方国风']] as const) {
    await app.press('id:theme');
    await app.waitFor(name);
    await app.press(name);
    await app.waitFor('当前', { state: 'gone' });
    expect(app.texts()).toContain(name);
    await app.screenshot('test-results/themes/windows-' + slug + '.png');
  }
});

test('standalone editor retains the manuscript on a narrow and short screen', async () => {
  const value = initialWorkspace();
  value.books[0]!.chapters[0]!.doc = document('海风吹过山谷，远方的灯火渐渐亮起。\n她翻开笔记，继续写下今天的故事。');
  const app = await open('./TestApp.tsx', { platform: 'windows', width: 390, height: 844, storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor');
  await app.waitFor('id:manuscript');
  expect(app.shows('id:theme')).toBe(false);
  expect(app.shows('id:manuscript')).toBe(true);
  await app.screenshot('test-results/editor-phone.png');
  await app.press('id:select-all');
  expect(app.texts()).toContain('选中 29 字');
  expect(app.texts()).toContain('待保存');
  expect(app.texts()).toContain('待同步');
  await app.screenshot('test-results/editor-selection-phone.png');
  await app.setViewport(390, 360);
  expect(app.shows('id:manuscript')).toBe(true);
  expect(app.shows('id:editor-back')).toBe(true);
  expect(app.texts()).toContain('选中 29 字');
  await app.screenshot('test-results/editor-keyboard.png');
});

test('wide preview has one status row and a narrow dark editor keeps both statuses', async () => {
  const value = initialWorkspace();
  value.theme = 'dark';
  const app = await open('./TestApp.tsx', { platform: 'windows', width: 1200, height: 700,
    storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:editor-save-status');
  expect(app.shows('id:save-status')).toBe(false);
  expect(app.count('已保存')).toBe(1);
  await app.setViewport(320, 560);
  await app.press('id:open-editor');
  await app.waitFor('id:editor-sync-status');
  expect(app.shows('id:word-count')).toBe(true);
  expect(app.shows('id:selection-word-count')).toBe(true);
  await app.screenshot('test-results/editor-footer-dark.png');
});

test('resizing a long manuscript keeps the saved caret visible', async () => {
  const value = initialWorkspace();
  const doc = document(Array.from({ length: 40 }, (_, i) => `第${i + 1}段，故事还在继续。`).join('\n') + '\n这里是正文结尾');
  value.books[0]!.chapters[0]!.doc = doc;
  const end = doc.content!.reduce((total, child) => total + nodeSize(child), 0) - 1;
  value.position.anchor = end; value.position.head = end;
  const app = await open('./TestApp.tsx', { platform: 'windows', width: 390, height: 844, storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume');
  await app.setViewport(390, 360);
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).position.head).toBe(end);
  await app.screenshot('test-results/editor-long-keyboard.png');
});
