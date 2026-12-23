import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { document, initialWorkspace, parseBackup, plainText, snapshot } from '../lib/model.ts';
import { deserializeWorkspace } from '../lib/workspace-storage.ts';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href : 'playwright');
const origin = 'http://127.0.0.1:' + (process.env.PORT || 4173);
const directory = resolve('test-results/mobile-backup');
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_BROWSER_EXECUTABLE });
const button = (page, name) => page.getByRole('button', { name, exact: true });
try {
  const desktop = await browser.newPage();
  await desktop.goto(origin + '/nsh.json');
  const source = initialWorkspace(), book = source.books[0];
  const text = '　　海风🌊 “引号” \\ ' + '风吹过海'.repeat(80000) + '尾声';
  book.title = '海风与星辰';
  book.chapters[0].doc = document(text);
  book.chapters[0].editableIndent = true;
  for (let i = 0; i < 10; i++) book.snapshots.push(snapshot(book, '历史 ' + i));
  await desktop.evaluate(async value => {
    const { createWorkspaceDB } = await import('/host.js');
    const { id } = await (await fetch('/nsh.json')).json();
    await createWorkspaceDB(id).write(value);
  }, JSON.stringify(source));
  await desktop.goto(origin);
  await button(desktop, '导出').click();
  const downloading = desktop.waitForEvent('download');
  await button(desktop, '下载完整备份 (.json)').click();
  const download = await downloading;
  const filename = resolve(directory, 'web-backup.json');
  await download.saveAs(filename);
  const bytes = await readFile(filename);
  assert.ok(bytes.length > 10 * 1024 * 1024);
  assert.ok(plainText(parseBackup(bytes.toString()).books[0].chapters[0].doc) === text);
  await desktop.close();

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  phone.setDefaultTimeout(10000);
  await phone.goto(origin);
  for (const [theme, label] of [['light', '专业效率'], ['dark', '暗色模式']]) {
    await phone.getByRole('combobox', { name: '主题' }).click();
    await phone.getByText(label, { exact: true }).click();
    await button(phone, '书架').click();
    await button(phone, '↓ 导入作品').click();
    const picking = phone.waitForEvent('filechooser');
    await button(phone, '选择备份文件').click();
    await (await picking).setFiles(filename);
    await phone.getByText('已从文件读取，等待校验').waitFor();
    await phone.screenshot({ path: resolve(directory, theme + '.png') });
    if (theme === 'light') {
      await button(phone, '关闭').click();
      await phone.reload();
    }
  }
  await button(phone, '校验并导入').click();
  await phone.getByText(/已导入 1 本作品/).waitFor();
  const saved = deserializeWorkspace(await phone.evaluate(async () => {
    const { createWorkspaceDB } = await import('/host.js');
    const { id } = await (await fetch('/nsh.json')).json();
    const db = createWorkspaceDB(id);
    for (let i = 0; i < 100; i++) {
      const raw = await db.read();
      if (raw?.includes('海风与星辰')) return raw;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('Imported book was not saved');
  }));
  assert.equal(saved.books.length, 2);
  assert.equal(saved.books[1].snapshots.length, 10);
  assert.ok(plainText(saved.books[1].chapters[0].doc) === text);
  assert.ok(saved.books[1].snapshots.every(s => plainText(s.chapters[0].doc) === text));
  console.log('Web download and mobile import passed:', bytes.length, 'bytes, 10 snapshots');
} finally { await browser.close(); }
