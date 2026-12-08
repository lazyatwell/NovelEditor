import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href : 'playwright');
const output = resolve('test-results/themes');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_BROWSER_EXECUTABLE });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const url = process.argv[2] ?? 'http://127.0.0.1:4173';
  await page.goto(url);
  const picker = page.getByRole('combobox', { name: '主题', exact: true });
  const choose = title => page.getByRole('option', { name: title, exact: true });
  const exportButton = page.getByRole('button', { name: '导出', exact: true });
  const palettes = [
    ['oriental', '东方国风', '#F7F4EC', 'rgb(46, 111, 74)'],
    ['light', '专业效率', '#F8FAFC', 'rgb(37, 99, 235)'],
    ['dark', '暗色模式', '#0F172A', 'rgb(155, 181, 218)'],
  ];
  await picker.waitFor();
  assert.equal(await picker.innerText(), '东方国风');
  await page.getByPlaceholder('作品名称').fill('主题切换测试稿');
  for (const [slug, title, background, primary] of palettes) {
    await picker.click();
    const names = await page.getByRole('option').evaluateAll(items => items.map(item => item.getAttribute('aria-label')));
    assert.deepEqual(names, palettes.map(([, name]) => name));
    await choose(title).click();
    await page.waitForFunction(expected => document.querySelector('meta[name="theme-color"]').content === expected, background);
    assert.equal(await exportButton.evaluate(el => getComputedStyle(el).backgroundColor), primary);
    assert.equal(await picker.innerText(), title);
    await page.screenshot({ path: join(output, 'web-' + slug + '.png') });
    await page.reload();
    await picker.waitFor();
    assert.equal(await picker.innerText(), title);
    assert.equal(await page.getByPlaceholder('作品名称').inputValue(), '主题切换测试稿');
  }
  await picker.press('Space');
  await choose('东方国风').waitFor();
  await page.keyboard.press('Escape');
  await choose('东方国风').waitFor({ state: 'hidden' });
  assert.equal(await picker.innerText(), '暗色模式');
  await picker.press('Space');
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await page.getByText('东方国风', { exact: true }).waitFor();
  await page.setViewportSize({ width: 360, height: 740 });
  assert.equal(await page.getByRole('button', { name: '账号', exact: true }).innerText(), '账号');
  await picker.click();
  await choose('专业效率').waitFor();
  await page.screenshot({ path: join(output, 'web-three-picker-360.png') });
  await choose('专业效率').click();
  await page.getByRole('button', { name: '账号', exact: true }).click();
  const accountTitle = page.getByText('账号与同步', { exact: true });
  await accountTitle.waitFor();
  assert.equal(await accountTitle.evaluate(el => getComputedStyle(el).color), 'rgb(15, 23, 42)');
  const phone = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 360, height: 740 } });
  await phone.goto(url);
  const mobilePicker = phone.getByRole('combobox', { name: '主题', exact: true });
  await mobilePicker.tap();
  const darkOption = phone.getByRole('option', { name: '暗色模式', exact: true });
  await darkOption.tap({ trial: true });
  await phone.screenshot({ path: join(output, 'web-three-touch-picker.png') });
  await darkOption.tap();
  await darkOption.waitFor({ state: 'hidden' });
  assert.equal(await phone.getByRole('button', { name: '导出', exact: true }).evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(155, 181, 218)');
  assert.deepEqual(errors, []);
  console.log('Three ordered palettes, Oriental default, rendered colors, reload, keyboard and 360px pointer/touch layouts passed.');
} finally {
  await browser.close();
}
