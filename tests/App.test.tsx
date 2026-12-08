import { test, expect, open } from 'nsh/test';
import { STORAGE_KEY, initialWorkspace, createCharacter, document, plainText, backup, validateWorkspace } from '../lib/model.ts';

test('desktop book selection waits for an explicit section choice', async () => {
  const app = await open('./TestApp.tsx', { width: 1440, height: 950, platform: 'windows' });
  await app.waitFor('label:打开作品 未命名作品'); await app.press('label:打开作品 未命名作品');
  expect(app.shows('id:choose-section')).toBe(true); expect(app.shows('id:open-editor')).toBe(false);
  await app.press('id:section-outline'); expect(app.shows('id:choose-section')).toBe(false);
  expect(app.shows('id:open-editor')).toBe(true); expect(app.texts()).toContain('大纲');
});

test('creates a book and inserts chapters with sequential numbering', async () => {
  const app = await open('./TestApp.tsx', { width: 1440, height: 950, platform: 'windows' });
  await app.waitFor('id:new-book'); await app.press('id:new-book');
  await app.type('id:new-book-title', '测试小说'); await app.press('id:create-book');
  await app.press('id:new-chapter'); await app.press('id:insert-before');
  const data = JSON.parse(app.storage()[STORAGE_KEY]!);
  expect(data.books).toHaveLength(2); expect(data.books[1].chapters).toHaveLength(3);
  expect(app.texts()).toContain('第3章');
});
test('each bookshelf theme can be selected directly and restored with the manuscript', async () => {
  const app = await open('./TestApp.tsx', { width: 1440, height: 950, platform: 'windows' });
  await app.waitFor('id:chapter-note'); await app.type('id:chapter-note', '这是目录备注');
  expect(app.texts()).toContain('东方国风');
  for (const [value, title] of [['light', '专业效率'], ['dark', '暗色模式'], ['oriental', '东方国风']] as const) {
    await app.press('id:theme');
    await app.press(title);
    expect(JSON.parse(app.storage()[STORAGE_KEY]!).theme).toBe(value);
    const again = await open('./TestApp.tsx', { width: 1440, height: 950, platform: 'windows', storage: app.storage() });
    await again.waitFor('id:resume');
    expect(again.texts()).toContain(title);
    expect(again.value('id:chapter-note')).toBe('这是目录备注');
  }
});
test('invalid backup is rejected without changing books', async () => {
  const app = await open('./TestApp.tsx', { width: 1440, height: 950, platform: 'windows' });
  await app.waitFor('id:import'); await app.press('id:import');
  await app.type('id:import-content', '{}'); await app.press('id:confirm-import');
  await app.waitFor('id:dialog-error'); expect(app.texts().join(' ')).toContain('不是 Novel Editor 备份文件');
});

test('characters require a name and open independent editable entries on a phone', async () => {
  const app = await open('./TestApp.tsx', { platform: 'windows', width: 390, height: 844 });
  await app.waitFor('label:书架'); await app.press('label:书架'); await app.press('id:section-characters');
  expect(app.shows('id:characters-empty')).toBe(true);
  await app.press('id:new-character'); await app.press('id:save-character');
  expect(app.texts()).toContain('请填写人物姓名。');
  await app.type('id:character-name', '　 '); await app.press('id:save-character');
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).books[0].characters).toHaveLength(0);
  await app.clear('id:character-name'); await app.type('id:character-name', ' 林舟 '); await app.press('id:save-character');
  await app.waitFor('id:manuscript'); expect(app.texts()).toContain('林舟');
  await app.type('id:manuscript', '来自海边的旅人');
  await app.press('id:select-all'); await app.press('id:bold');
  const first = JSON.parse(app.storage()[STORAGE_KEY]!).books[0].characters[0];
  expect(first.name).toBe('林舟'); expect(first.doc.content[0].content[0].marks).toEqual([{ type: 'bold' }]);
  await app.back(); await app.waitFor(`id:character-${first.id}`);
  await app.press('id:new-character'); await app.type('id:character-name', '沈月'); await app.press('id:save-character');
  await app.type('id:manuscript', '守护山谷的人');
  const second = JSON.parse(app.storage()[STORAGE_KEY]!).books[0].characters[1];
  await app.press('id:editor-back');
  expect(app.shows(`id:character-${first.id}`)).toBe(true); expect(app.shows(`id:character-${second.id}`)).toBe(true);
  await app.press(`id:character-${first.id}`); await app.press('id:select-all'); await app.press('id:copy-selection');
  expect(app.clipboard()).toBe('来自海边的旅人');
  await app.press('id:rename-character'); await app.clear('id:character-name'); await app.press('id:save-character');
  expect(app.texts()).toContain('请填写人物姓名。');
  await app.type('id:character-name', '林舟远'); await app.press('id:save-character');
  expect(app.texts()).toContain('林舟远');
  await app.press('id:search-replace'); await app.type('id:find-text', '海边'); await app.type('id:replace-text', '北方'); await app.press('id:replace-all');
  await app.press('id:editor-back');
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
  expect(saved.books[0]!.characters[0]!.name).toBe('林舟远');
  expect(plainText(saved.books[0]!.characters[0]!.doc)).toBe('来自北方的旅人');
  expect(plainText(saved.books[0]!.characters[1]!.doc)).toBe('守护山谷的人');
  const again = await open('./TestApp.tsx', { platform: 'windows', width: 390, height: 844, storage: app.storage() });
  await again.waitFor('id:resume'); await again.press('id:resume');
  expect(again.texts()).toContain('林舟远'); await again.press('id:select-all'); await again.press('id:copy-selection');
  expect(again.clipboard()).toBe('来自北方的旅人');
});

test('character lists belong to each book and imported IDs still resolve to the saved entry', async () => {
  const value = initialWorkspace(), one = createCharacter('甲'), two = createCharacter('乙');
  one.doc = document('甲的内容'); two.doc = document('乙的内容');
  value.books[0]!.characters.push(one, two);
  value.position = { ...value.position, section: 'characters', characterId: two.id, anchor: 2, head: 3 };
  const app = await open('./TestApp.tsx', { platform: 'windows', width: 1440, height: 950, storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('id:new-book'); await app.press('id:new-book'); await app.type('id:new-book-title', '第二本'); await app.press('id:create-book');
  await app.press('id:section-characters'); expect(app.shows('id:characters-empty')).toBe(true);
  await app.press('id:new-character'); await app.type('id:character-name', '丙'); await app.press('label:关闭');
  expect(JSON.parse(app.storage()[STORAGE_KEY]!).books[1].characters).toHaveLength(0);
  await app.press('label:打开作品 未命名作品'); await app.press('id:section-characters');
  expect(app.shows(`id:character-${one.id}`)).toBe(true); expect(app.shows(`id:character-${two.id}`)).toBe(true);
  await app.press('id:import');
  const legacyBackup = JSON.parse(backup(value));
  legacyBackup.workspace.theme = 'creative';
  await app.type('id:import-content', JSON.stringify(legacyBackup));
  await app.press('id:confirm-import');
  await app.waitFor('东方国风');
  const saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
  expect(saved.theme).toBe('oriental');
  const imported = saved.books[2]!;
  expect(saved.books).toHaveLength(3); expect(imported.id === value.books[0]!.id).toBe(false);
  expect(imported.characters[1]!.id === two.id).toBe(false);
  expect(saved.position.characterId).toBe(imported.characters[1]!.id);
  expect(saved.position.anchor).toBe(2);
  expect(saved.position.head).toBe(3);
  await app.press(`id:character-${imported.characters[1]!.id}`); await app.press('id:select-all'); await app.press('id:copy-selection');
  expect(app.clipboard()).toBe('乙的内容');
});

test('legacy character notes load as an editable entry and an empty list never opens an editor', async () => {
  const legacy: any = initialWorkspace(); legacy.version = 1; legacy.books[0].ideas = document(); delete legacy.position.ideaId; delete legacy.position.characterId;
  legacy.books[0].characters = document('旧版人设内容'); legacy.position.section = 'characters';
  const app = await open('./TestApp.tsx', { platform: 'windows', width: 1440, height: 950, storage: { [STORAGE_KEY]: JSON.stringify(legacy) } });
  await app.waitFor('label:打开人设 原有人设'); await app.press('label:打开人设 原有人设');
  await app.press('id:select-all'); await app.press('id:copy-selection'); expect(app.clipboard()).toBe('旧版人设内容');
  await app.press('id:editor-back');
  expect(validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!)).books[0]!.characters).toHaveLength(1);
  legacy.books[0].characters = document();
  const empty = await open('./TestApp.tsx', { platform: 'windows', width: 1440, height: 950, storage: { [STORAGE_KEY]: JSON.stringify(legacy) } });
  await empty.waitFor('id:characters-empty'); expect(empty.shows('id:resume')).toBe(false); expect(empty.shows('id:open-editor')).toBe(false);
});
