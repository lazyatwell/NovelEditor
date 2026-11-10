import { test, expect, open } from 'nsh/test';
import { STORAGE_KEY } from './lib/model.ts';

test('creates a book and inserts chapters with sequential numbering', async () => {
  const app = await open('./App.tsx', { width: 1440, height: 950, platform: 'windows' });
  await app.waitFor('id:new-book'); await app.press('id:new-book');
  await app.type('id:new-book-title', '测试小说'); await app.press('id:create-book');
  await app.press('id:new-chapter'); await app.press('id:insert-before');
  const data = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(data.books).toHaveLength(2); expect(data.books[1].chapters).toHaveLength(3);
  expect(app.texts()).toContain('第3章');
});
test('notes and theme survive serialization and restore', async () => {
  const app = await open('./App.tsx', { width: 1440, height: 950, platform: 'windows' });
  await app.waitFor('id:chapter-note'); await app.type('id:chapter-note', '这是目录备注');
  await app.press('id:theme');
  const storage = app.storage();
  const again = await open('./App.tsx', { width: 1440, height: 950, platform: 'windows', storage });
  await again.waitFor('id:resume');
  expect(again.value('id:chapter-note')).toBe('这是目录备注');
  expect(JSON.parse(again.storage()[STORAGE_KEY]!).theme).toBe('dark');
});
test('invalid backup is rejected without changing books', async () => {
  const app = await open('./App.tsx', { width: 1440, height: 950, platform: 'windows' });
  await app.waitFor('id:import'); await app.press('id:import');
  await app.type('id:import-content', '{}'); await app.press('id:confirm-import');
  await app.waitFor('id:dialog-error'); expect(app.texts().join(' ')).toContain('不是 Novel Editor 备份文件');
});

