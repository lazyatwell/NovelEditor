import { test, expect, open } from 'nsh/test';
import { STORAGE_KEY, initialWorkspace, document } from './lib/model.ts';
import { nodeSize } from './lib/search.ts';

test('standalone editor retains the manuscript on a narrow and short screen', async () => {
  const value = initialWorkspace();
  value.books[0]!.chapters[0]!.doc = document('海风吹过山谷，远方的灯火渐渐亮起。\n她翻开笔记，继续写下今天的故事。');
  const app = await open('./App.tsx', { platform: 'windows', width: 390, height: 844, storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor');
  expect(app.shows('id:theme')).toBe(false);
  expect(app.shows('id:manuscript')).toBe(true);
  await app.screenshot('test-results/editor-phone.png');
  await app.setViewport(390, 360);
  expect(app.shows('id:manuscript')).toBe(true);
  expect(app.shows('id:editor-back')).toBe(true);
  await app.screenshot('test-results/editor-keyboard.png');
});

test('resizing a long manuscript keeps the saved caret visible', async () => {
  const value = initialWorkspace();
  const doc = document(Array.from({ length: 40 }, (_, i) => `第${i + 1}段，故事还在继续。`).join('\n') + '\n这里是正文结尾');
  value.books[0]!.chapters[0]!.doc = doc;
  const end = doc.content!.reduce((total, child) => total + nodeSize(child), 0) - 1;
  value.position.anchor = end; value.position.head = end;
  const app = await open('./App.tsx', { platform: 'windows', width: 390, height: 844, storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:resume'); await app.press('id:resume');
  await app.setViewport(390, 360);
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).position.head).toBe(end);
  await app.screenshot('test-results/editor-long-keyboard.png');
});
