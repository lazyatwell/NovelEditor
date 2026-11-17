import { test, expect, open } from 'nsh/test';
import { initialWorkspace, STORAGE_KEY, document, validateWorkspace } from '../lib/model.ts';

test('live rotation closes stale popups and preserves the manuscript in both directions', async () => {
  const value = initialWorkspace(), chapter = value.books[0]!.chapters[0]!;
  chapter.editableIndent = true;
  chapter.doc = document('旋转前后的正文'); chapter.doc.content![0]!.attrs = { textAlign: 'center' };
  chapter.doc.content![0]!.content![0]!.marks = [{ type: 'bold' }, { type: 'annotation', attrs: { id: 'rotation' } }];
  chapter.comments.push({ id: 'rotation', quote: '旋转前后的正文', text: '旋转后仍能正确查看的批注', createdAt: new Date().toISOString() });
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:open-editor'); await app.press('id:open-editor');
  await app.press('text:旋转前后的正文'); await app.waitFor('id:annotation-popup');
  console.log('ROTATION_TO_LANDSCAPE_READY');
  await app.waitUntil(() => !app.shows('id:annotation-popup'), { timeout: 60000 });
  await app.press('text:旋转前后的正文'); await app.waitFor('id:annotation-popup');
  expect(app.texts()).toContain('旋转后仍能正确查看的批注');
  await app.screenshot('test-results/android/rotation-landscape.png');
  console.log('ROTATION_TO_PORTRAIT_READY');
  await app.waitUntil(() => !app.shows('id:annotation-popup'), { timeout: 60000 });
  await app.press('text:旋转前后的正文'); await app.waitFor('id:annotation-popup');
  expect(app.texts()).toContain('旋转后仍能正确查看的批注');
  await app.screenshot('test-results/android/rotation-portrait.png');
  await app.press('id:close-annotation'); await app.press('id:select-all'); await app.press('id:copy-selection');
  expect(app.clipboard()).toBe('旋转前后的正文');
  expect(validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!)).books[0]!.chapters[0]).toEqual(chapter);
}, 150000);
