import { test, open, expect } from 'nsh/test';
import { initialWorkspace, STORAGE_KEY, snapshot, document } from '../../lib/model.ts';

test('native file backend migrates legacy history and replaces/reloads more than 8 MiB', async () => {
  const value = initialWorkspace();
  delete value.manuscriptIndentRepair;
  value.books[0]!.chapters[0]!.doc = document('旧稿缺少缩进');
  value.books[0]!.chapters[0]!.editableIndent = true;
  for (let i = 0; i < 12; i++) value.books[0]!.snapshots.unshift(snapshot(value.books[0]!, `${i}`));
  const app = await open('./App.tsx', { storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.press('id:run');
  await app.waitUntil(() => app.texts().some(text => text.includes('通过') || text.startsWith('FAIL:')), { timeout: 60000 });
  expect(app.texts()).toContain('超过 8 MiB 写入、再次替换、磁盘回读及旧数据迁移通过');
}, 90000);
