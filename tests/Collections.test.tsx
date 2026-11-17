import { test, expect, open } from 'nsh/test';
import { STORAGE_KEY, initialWorkspace, createBook, createCharacter, createIdea, document, plainText, backup, validateWorkspace } from '../lib/model.ts';

test('switching books keeps the section choices visible until a section is chosen', async () => {
  const value = initialWorkspace(), other = createBook('第二本作品');
  value.books[0]!.chapters[0]!.doc = document('第一本正文'); other.chapters[0]!.doc = document('第二本正文');
  value.books.push(other);
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
  await app.waitFor('label:书架'); await app.press('label:书架'); await app.press('label:打开作品 第二本作品');
  for (const section of ['writing', 'outline', 'characters', 'ideas']) expect(app.shows(`id:section-${section}`)).toBe(true);
  expect(app.shows('id:open-editor')).toBe(false); expect(app.shows('id:manuscript')).toBe(false);
  await app.press('id:section-ideas'); expect(app.shows('id:ideas-empty')).toBe(true);
  await app.press('label:书架'); await app.press('label:打开作品 未命名作品');
  expect(app.shows('id:section-writing')).toBe(true); expect(app.shows('id:open-editor')).toBe(false);
  await app.press('id:section-writing'); expect(app.texts()).toContain('　　第一本正文');
  expect(plainText(validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!)).books[1]!.chapters[0]!.doc)).toBe('　　第二本正文');
});

test('ideas have required titles, independent rich documents, renaming, saved positions and backup import', async () => {
  const app = await open('./TestApp.tsx', { platform: 'android' });
  await app.waitFor('label:书架'); await app.press('label:书架'); await app.press('id:section-ideas');
  await app.press('id:new-idea'); await app.type('id:idea-title', '　 '); await app.press('id:save-idea');
  expect(app.texts()).toContain('请填写内容标题。');
  await app.clear('id:idea-title'); await app.type('id:idea-title', ' 海边相遇 '); await app.press('id:save-idea');
  await app.type('id:manuscript', '海风吹过山谷'); await app.press('id:select-all'); await app.press('id:bold');
  await app.press('id:editor-back');
  await app.press('id:new-idea'); await app.type('id:idea-title', '备用结局'); await app.press('id:save-idea');
  await app.type('id:manuscript', '灯火依旧');
  await app.press('id:rename-idea'); await app.clear('id:idea-title'); await app.press('id:save-idea');
  expect(app.texts()).toContain('请填写内容标题。');
  await app.type('id:idea-title', '新的结局'); await app.press('id:save-idea');
  await app.press('id:search-replace'); await app.type('id:find-text', '灯火'); await app.type('id:replace-text', '星光'); await app.press('id:replace-all');
  await app.press('id:editor-back');
  const value = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!)), entries = value.books[0]!.ideas;
  expect(entries).toHaveLength(2); expect(entries[0]!.title).toBe('海边相遇'); expect(entries[1]!.title).toBe('新的结局');
  expect(entries[0]!.doc.content![0]!.content![0]!.marks).toEqual([{ type: 'bold' }]);
  expect(plainText(entries[1]!.doc)).toBe('星光依旧');
  expect(value.books[0]!.chapters[0]!.doc).toEqual(document('　　'));
  const again = await open('./TestApp.tsx', { platform: 'android', storage: app.storage() });
  await again.waitFor('id:resume'); await again.press('id:resume');
  expect(again.texts()).toContain('新的结局'); await again.press('id:select-all'); await again.press('id:copy-selection');
  expect(again.clipboard()).toBe('星光依旧'); await again.press('id:editor-back');
  await again.press('id:export'); await again.press('label:复制完整备份');
  await again.waitUntil(() => (again.clipboard() ?? '').includes('novel-editor-backup')); await again.press('label:关闭');
  await again.press('label:书架'); await again.press('id:import'); await again.press('label:粘贴备份');
  await again.waitUntil(() => (again.value('id:import-content') ?? '').includes('novel-editor-backup')); await again.press('id:confirm-import');
  const imported = validateWorkspace(JSON.parse(again.storage()[STORAGE_KEY]!));
  expect(imported.books).toHaveLength(2); expect(imported.position.ideaId).toBe(imported.books[1]!.ideas[1]!.id);
  expect(imported.position.ideaId === entries[1]!.id).toBe(false);
  await again.press(`id:idea-${imported.position.ideaId}`); await again.press('id:select-all'); await again.press('id:copy-selection');
  expect(again.clipboard()).toBe('星光依旧');
}, 90000);

for (const section of ['characters', 'ideas'] as const) {
  test(`${section}: swipe reveals only one delete action, no cancels, yes removes only that entry`, async () => {
    const value = initialWorkspace(), book = value.books[0]!, other = createBook('另一部作品');
    if (section === 'characters') {
      book.characters.push(createCharacter('甲'), createCharacter('乙')); other.characters.push(createCharacter('甲'));
    } else { book.ideas.push(createIdea('甲'), createIdea('乙')); other.ideas.push(createIdea('甲')); }
    const [one, two] = book[section]; one!.doc = document('甲的内容'); two!.doc = document('乙的内容');
    value.books.push(other);
    const key = section === 'characters' ? 'characterId' : 'ideaId', prefix = section === 'characters' ? 'character' : 'idea';
    value.position = { ...value.position, section, [key]: one!.id, anchor: 2, head: 3 };
    const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(value) } });
    await app.waitFor(`id:${prefix}-${one!.id}`);
    await app.drag(`id:${prefix}-${one!.id}`, { x: 0, y: -30 });
    expect(app.shows(`id:delete-${prefix}-${one!.id}`)).toBe(false);
    await app.drag(`id:${prefix}-${one!.id}`, { x: -95, y: 0 });
    expect(app.shows(`id:delete-${prefix}-${one!.id}`)).toBe(true); expect(app.shows('id:manuscript')).toBe(false);
    await app.drag(`id:${prefix}-${one!.id}`, { x: 95, y: 0 });
    expect(app.shows(`id:delete-${prefix}-${one!.id}`)).toBe(false); expect(app.shows('id:manuscript')).toBe(false);
    await app.drag(`id:${prefix}-${one!.id}`, { x: -95, y: 0 });
    await app.drag(`id:${prefix}-${two!.id}`, { x: -95, y: 0 });
    expect(app.shows(`id:delete-${prefix}-${one!.id}`)).toBe(false);
    await app.press(`id:delete-${prefix}-${two!.id}`); await app.press('id:cancel-delete-entry');
    expect(JSON.parse(app.storage()[STORAGE_KEY]!).books[0][section]).toHaveLength(2);
    await app.press(`id:delete-${prefix}-${two!.id}`); await app.press('id:confirm-delete-entry');
    let saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
    expect(saved.books[0]![section]).toHaveLength(1); expect(saved.position[key]).toBe(one!.id); expect(saved.position.head).toBe(3);
    expect(saved.books[1]![section]).toHaveLength(1);
    await app.drag(`id:${prefix}-${one!.id}`, { x: -95, y: 0 });
    await app.press(`id:delete-${prefix}-${one!.id}`); await app.press('id:confirm-delete-entry');
    saved = validateWorkspace(JSON.parse(app.storage()[STORAGE_KEY]!));
    expect(saved.position[key]).toBe(''); expect(saved.position.head).toBe(1); expect(saved.books[0]![section]).toHaveLength(0);
    const again = await open('./TestApp.tsx', { platform: 'android', storage: app.storage() });
    await again.waitFor(`id:${section}-empty`); expect(again.shows('id:resume')).toBe(false); expect(again.shows('id:open-editor')).toBe(false);
  });
}

test('legacy pending notes migrate to an editable entry, including its saved cursor', async () => {
  const legacy: any = initialWorkspace(); legacy.version = 2; delete legacy.position.ideaId;
  legacy.books[0].ideas = document('旧版待定内容'); legacy.position.section = 'ideas'; legacy.position.anchor = 2; legacy.position.head = 4;
  const app = await open('./TestApp.tsx', { platform: 'android', storage: { [STORAGE_KEY]: JSON.stringify(legacy) } });
  await app.waitFor('label:打开待定内容 原有待定内容'); await app.press('id:resume');
  await app.press('id:copy-selection'); expect(app.clipboard()).toBe('版待');
  await app.press('id:select-all'); await app.press('id:copy-selection'); expect(app.clipboard()).toBe('旧版待定内容');
});
