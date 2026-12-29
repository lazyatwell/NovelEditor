import { View, Text, Scroll, signal, computed, effect, untracked, windowSize, platform, Clipboard, Keyboard, keyboardFrame } from 'nsh';
import { Button, createNavStack, NavStack, NavPage } from 'nsh/base';
import { Action, Field, Label, Rule, StatusIndicator, ThemeSelect, UpdateBadge } from '../components/ui.tsx';
import { availableUpdate, openingUpdate, openUpdate, updateHint, versionLabel } from '../lib/updates.ts';
import { Writer, flushEditor, selectedQuote, markComment, editorSelectionCount, toggleEditorKeyboard } from '../components/Writer.tsx';
import { SwipeEntry } from '../components/SwipeEntry.tsx';
import { HistoryRecords } from '../components/HistoryRecords.tsx';
import { AccountPage } from './Account.tsx';
import { ManualConflictPage } from './ManualConflict.tsx';
import type { ManualConflict } from '../lib/account-controller.ts';
import * as store from '../store.ts';
import { sections, chapterLabel, wordCount, bookWordCount, backup, id, now, removeAnnotation, plainText, document } from '../lib/model.ts';
import { exportHTML, safeFilename } from '../lib/export.ts';
import { saveFile, openBackup } from '../lib/files.ts';

type Modal = 'none' | 'book' | 'delete-book' | 'character' | 'rename-character' | 'idea' | 'rename-idea' | 'delete-entry' | 'history' | 'export' | 'import' | 'comment' | 'delete';
export function WorkspacePage() {
  const nav = createNavStack<'workspace' | 'editor' | 'account' | ManualConflict>(['workspace']);
  const directoryRequest = signal(0);
  const leave = () => { flushEditor(); store.editorOpen.set(false); store.dismissEmptyChapter(); Keyboard.dismiss(); };
  const back = () => { leave(); nav.pop(); };
  const directory = () => { back(); directoryRequest.update(value => value + 1); };
  return <NavStack state={nav} class="flex-1">{(route) => typeof route === 'object'
    ? <ManualConflictPage plan={route} onBack={back} />
    : <NavPage headerVisible={false} onBackPress={leave}
        popOnBack={route !== 'account' || !store.account.conflicts().length || !store.account.syncing()}>
      <If when={route === 'account'}><AccountPage onBack={back} onManual={plan => nav.push(plan)} /></If>
      <If when={route !== 'account'}><WorkspaceContent editing={route === 'editor'} openEditor={() => { store.editorOpen.set(true); nav.push('editor'); }} openAccount={() => { flushEditor(); nav.push('account'); }} onBack={back} onDirectory={directory} directoryRequest={directoryRequest} /></If>
    </NavPage>
  }</NavStack>;
}
function WorkspaceContent(props: { editing: boolean; openEditor: () => void; openAccount: () => void; onBack: () => void; onDirectory: () => void; directoryRequest: () => number }) {
  const modal = signal<Modal>('none');
  const bookTitle = signal('');
  const characterName = signal('');
  const ideaTitle = signal('');
  const revealed = signal('');
  const deletion = signal<{ bookId: string; section: 'characters' | 'ideas'; id: string; title: string } | null>(null);
  const deletingBook = signal<{ id: string; title: string } | null>(null);
  const commentText = signal('');
  const selected = signal<ReturnType<typeof selectedQuote>>(null);
  const importText = signal('');
  const loadedBackup = signal<{ source: '文件' | '剪贴板'; text: string } | null>(null);
  const includeComments = signal(true);
  const side = signal<'books' | 'chapters' | 'notes' | 'none'>('none');
  const choosingSection = signal(false);
  const search = signal('');
  effect(() => { if (props.directoryRequest() && !props.editing) untracked(() => { choosingSection.set(false); side.set('chapters'); search.set(''); }); });
  const busy = signal(false);
  const error = signal('');
  const clearImport = () => { importText.set(''); loadedBackup.set(null); error.set(''); };
  let operation = 0;
  const wide = () => windowSize().width >= 1100;
  const desktop = () => windowSize().width >= 820;
  const mobileFooter = () => !desktop() || platform.os === 'android' || platform.os === 'ios';
  const saveLabels = { saved: '已保存', pending: '待保存', saving: '正在保存…', error: '保存失败' };
  const accountName = () => store.account.expired() ? '' : store.account.username();
  const book = store.activeBook;
  const hasBook = () => !!book();
  const chapter = store.activeChapter;
  const character = store.activeCharacter;
  const idea = store.activeIdea;
  const position = () => store.workspace().position;
  const entrySection = () => position().section === 'characters' || position().section === 'ideas';
  const canEdit = () => hasBook() && (position().section === 'characters' ? !!character() : position().section === 'ideas' ? !!idea() : position().section === 'writing' ? !!chapter() : true);
  const currentDocument = () => position().section === 'writing' ? chapter()?.doc ?? document() : position().section === 'characters' ? character()?.doc ?? document() : position().section === 'ideas' ? idea()?.doc ?? document() : book().outline;
  const visibleChapters = computed(() => book()?.chapters.filter((c) => `${chapterLabel(book(), c)} ${c.note}`.includes(search())) ?? []);
  const editorKey = computed(() => `${position().bookId}/${position().section}/${position().chapterId}/${position().characterId}/${position().ideaId}/${store.editorGeneration()}`);
  const open = (type: Modal) => { flushEditor(); error.set(''); modal.set(type); };
  const navigate = (action: () => void) => { flushEditor(); store.dismissResume(); revealed.set(''); choosingSection.set(false); action(); side.set('none'); };
  const selectBook = (bookId: string) => { flushEditor(); store.dismissResume(); revealed.set(''); store.selectBook(bookId); choosingSection.set(true); side.set('books'); };
  const requestDelete = (section: 'characters' | 'ideas', entry: { id: string }, title: string) => {
    deletion.set({ bookId: book().id, section, id: entry.id, title }); open('delete-entry');
  };
  const attempt = async (action: () => Promise<void>) => {
    if (busy()) return;
    const ticket = ++operation;
    busy.set(true); error.set('');
    try { await action(); } catch (e) { if (ticket === operation) error.set(e instanceof Error ? e.message : String(e)); }
    finally { if (ticket === operation) busy.set(false); }
  };
  const close = () => {
    const importing = modal() === 'import';
    if (modal() === 'delete-book') { revealed.set(''); deletingBook.set(null); side.set('books'); }
    operation++; busy.set(false); error.set(''); modal.set('none');
    if (importing) clearImport();
  };
  const saveCharacter = () => {
    try {
      if (modal() === 'rename-character') { store.renameCharacter(position().characterId, characterName()); close(); }
      else { store.addCharacter(characterName()); store.dismissResume(); close(); props.openEditor(); }
    } catch (e) { error.set(e instanceof Error ? e.message : String(e)); }
  };
  const saveIdea = () => {
    try {
      if (modal() === 'rename-idea') { store.renameIdea(position().ideaId, ideaTitle()); close(); }
      else { store.addIdea(ideaTitle()); store.dismissResume(); revealed.set(''); close(); props.openEditor(); }
    } catch (e) { error.set(e instanceof Error ? e.message : String(e)); }
  };
  const readBackup = async (source: '文件' | '剪贴板') => {
    const ticket = operation;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const text = source === '文件' ? await openBackup() : await Promise.race([Clipboard.readText(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('剪贴板读取未完成，请使用系统粘贴或选择备份文件。')), 8000);
      })]);
      if (ticket !== operation || modal() !== 'import' || text === null) return;
      if (!text.trim()) throw new Error('没有读取到备份内容，请重新选择文件或粘贴完整备份。');
      // Keep files and long clipboard payloads out of native text layout and IME edits.
      if (source === '文件' || text.length > 64 * 1024) {
        loadedBackup.set({ source, text });
        importText.set('');
      } else {
        importText.set(text);
        loadedBackup.set(null);
      }
    } catch (e) {
      if (ticket === operation) loadedBackup.set(null);
      throw e;
    } finally { if (timer) clearTimeout(timer); }
  };
  const download = async () => {
    flushEditor();
    const content = exportHTML(book(), position().section, includeComments());
    const path = await saveFile(`${safeFilename(book().title)}-${sections.find((s) => s.id === position().section)!.label}.html`, content, 'text/html;charset=utf-8');
    if (path !== null) store.notify(`文档已导出：${path}`);
  };
  const addAnnotation = () => {
    const selection = selectedQuote();
    if (!selection || !selection.quote.trim()) { store.notify('请先在正文中选中需要批注的文字。'); return; }
    selected.set(selection); commentText.set(''); open('comment');
  };
  return <View class="flex-1 min-h-0 bg-background" style={{
    paddingTop: 'env(safe-area-inset-top)', paddingLeft: 'env(safe-area-inset-left)', paddingRight: 'env(safe-area-inset-right)',
    paddingBottom: keyboardFrame().height > 0 ? 'env(keyboard-inset-height)' : 'env(safe-area-inset-bottom)',
  }}>
    <If when={!props.editing}>
    <View class="h-16 flex-row items-center justify-between px-3 sm:px-5 border-b border-border bg-card">
      <View class="flex-row items-center gap-3">
        <View class="w-9 h-9 rounded-xl items-center justify-center bg-primary"><Text class="text-primary-foreground text-xl">墨</Text></View>
        <View><Text class="text-lg font-semibold text-foreground">拾墨</Text><If when={windowSize().width >= 440 || (windowSize().width >= 390 && !accountName())}><Text class="text-[10px] text-muted-foreground tracking-widest">NOVEL EDITOR</Text></If></View>
        <If when={desktop()}><View class="ml-7"><Text class="text-sm text-muted-foreground">一个安静的地方，写下你的故事。</Text></View></If>
      </View>
      <View class="min-w-0 shrink flex-row items-center gap-2">
        <If when={!props.editing}><Action id="account" label={accountName() || '账号'} truncate onPress={props.openAccount} /></If>
        <ThemeSelect value={store.workspace().theme} onChange={store.setTheme} />
        <Action id="export" label="导出" primary onPress={() => open('export')} />
      </View>
    </View>
    <If when={!desktop()}><View class="flex-row items-center justify-between border-b border-border px-2 py-1">
      <Action label="书架" onPress={() => side.set(!hasBook() || choosingSection() ? 'books' : side() === 'books' ? 'none' : 'books')} active={!hasBook() || side() === 'books'} />
      <Action label="目录" disabled={!hasBook()} onPress={() => { choosingSection.set(false); side.set(side() === 'chapters' ? 'none' : 'chapters'); }} active={side() === 'chapters'} />
      <Action label="备注 / 批注" disabled={!hasBook() || position().section !== 'writing'} onPress={() => { choosingSection.set(false); side.set(side() === 'notes' ? 'none' : 'notes'); }} active={side() === 'notes'} />
      <Action label="历史" onPress={() => open('history')} />
    </View></If>
    </If>
    <If when={store.savingError()}><View testID="save-error" class="flex-row flex-wrap items-center bg-warning px-4 py-2"><Text class="flex-1 text-sm text-warning-foreground">{store.savingError()}</Text><Action id="retry-save" label={store.saving() === 'saving' ? '正在重试…' : '重试保存'} disabled={store.saving() === 'saving'} onPress={() => { flushEditor(); void store.retrySave(); }} /><Action id="error-export" label="导出备份" onPress={() => open('export')} /></View></If>
    <If when={!props.editing && store.resumePosition() && canEdit()}><View class="flex-row flex-wrap items-center gap-2 bg-accent px-4 py-2">
      <Text class="flex-1 text-xs text-accent-foreground">已恢复上次作品，是否回到上次光标位置？</Text>
      <Action id="resume" label="继续写作" onPress={props.openEditor} />
      <Action label="留在开头" onPress={store.dismissResume} />
    </View></If>
    <View class="flex-1 flex-row min-h-0">
      <If when={!props.editing && (!hasBook() || desktop() || side() === 'books')}><View class="w-[204px] min-h-0 border-r border-border bg-sidebar" style={{ width: desktop() && hasBook() ? 204 : '100%' }}>
        <Scroll testID="bookshelf-scroll" class="flex-1 min-h-0" contentClass="grow" keyboardShouldPersistTaps="always">
        <View class="shrink-0 px-5 pt-6 pb-3 flex-row items-center justify-between"><Label text="我的书架" /><Action id="new-book" label="＋ 新书" onPress={() => { bookTitle.set(''); open('book'); }} /></View>
        <Scroll testID="book-list-scroll" class="max-h-[220px] shrink-0" keyboardShouldPersistTaps="always"><View class="px-3 gap-2 pb-4"><Each of={store.workspace().books} key={(item) => item.id}>{(item) =>
          <SwipeEntry id={`book-${item().id}`} label={`作品 ${item().title}`} compact selected={position().bookId === item().id}
            opened={revealed() === `book-${item().id}`} onReveal={() => revealed.set(`book-${item().id}`)} onClose={() => revealed.set('')}
            onOpen={() => selectBook(item().id)} onDelete={() => { deletingBook.set({ id: item().id, title: item().title }); open('delete-book'); }}>
            <Text class="text-sm font-semibold text-foreground">{item().title}</Text>
            <Text class="text-xs text-muted-foreground mt-2">{item().chapters.length} 章 · {bookWordCount(item())} 字</Text>
          </SwipeEntry>
        }</Each></View></Scroll>
        <If when={!hasBook()}><View testID="books-empty" class="shrink-0 p-6 gap-3"><Text class="text-base text-foreground">书架还没有作品</Text><Text class="text-sm text-muted-foreground">点击「新书」开始创作，或在历史记录中查看、恢复已删除作品的正文。</Text></View></If>
        <View class="mx-5 shrink-0"><Rule /></View>
        <If when={hasBook()}><View class="shrink-0 p-3 gap-2"><Each of={sections}>{(item) => {
          const selected = () => !choosingSection() && position().section === item().id;
          return <Button onPress={() => navigate(() => store.selectSection(item().id))} testID={`section-${item().id}`} class={selected() ? 'flex-row items-center gap-4 rounded-lg bg-secondary px-4 py-3' : 'flex-row items-center gap-4 rounded-lg px-4 py-3 hover:bg-muted'}>
            <Text class="text-base text-accent-foreground">{item().glyph}</Text><Text class={selected() ? 'text-sm font-semibold text-secondary-foreground' : 'text-sm text-foreground'}>{item().label}</Text>
          </Button>;
        }}</Each></View></If>
        <View class="flex-1" />
        <View class="shrink-0 px-3 py-4 gap-2"><Action id="history" label="◷ 历史记录" onPress={() => open('history')} /><Action id="import" label="↓ 导入作品" onPress={() => open('import')} /><Rule /><Text class="text-[11px] text-muted-foreground mt-2">本机保存 · 随时备份</Text>
          <View class="-mr-3 min-h-12 flex-row flex-wrap items-center md:min-h-8">
            <Text testID="client-version" class="text-xs text-muted-foreground">{versionLabel}</Text>
            <If when={availableUpdate()}><UpdateBadge hint={updateHint} busy={openingUpdate()} onPress={() => {
              void openUpdate(() => { flushEditor(); return store.flushSave(); }).catch(e => store.notify(e instanceof Error ? e.message : String(e)));
            }} /></If>
          </View>
        </View>
        </Scroll>
      </View></If>
      <If when={hasBook() && !props.editing && ((desktop() && !choosingSection() && (wide() || side() !== 'notes')) || side() === 'chapters')}><View class="w-[236px] border-r border-border bg-card" style={{ width: desktop() ? 236 : '100%' }}>
        <View class="p-5 gap-3"><Label text="当前作品" /><Field id="book-title" value={book().title} placeholder="作品名称" onChange={(value) => store.updateBook((b) => { b.title = value; })} /><View class="flex-row items-center justify-between mt-2"><Text class="text-sm font-semibold text-foreground">章节目录</Text><Text class="text-xs text-muted-foreground">{book().chapters.length} 章</Text></View><Field id="chapter-search" value={search()} onChange={(value) => search.set(value)} placeholder="搜索章节或备注" /></View>
        <Scroll class="flex-1"><View class="px-3 gap-1"><Each of={visibleChapters()} key={(item) => item.id}>{(item) => {
          const selected = () => chapter()?.id === item().id;
          return <Button testID={`chapter-${item().id}`} onPress={() => navigate(() => store.selectChapter(item().id))} class={selected() ? 'rounded-lg bg-secondary p-3' : 'rounded-lg p-3 hover:bg-muted'}>
            <Text class={selected() ? 'text-sm font-medium text-secondary-foreground' : 'text-sm text-foreground'}>{chapterLabel(book(), item())}</Text><Text class="text-xs text-muted-foreground mt-2">{wordCount(item().doc)} 字{item().note ? '  ·  有备注' : ''}</Text>
          </Button>;
        }}</Each><If when={visibleChapters().length === 0}><Text class="p-3 text-sm text-muted-foreground">没有找到章节</Text></If></View></Scroll>
        <View class="p-3 border-t border-border"><Action id="new-chapter" label="＋ 新建章节" primary onPress={() => navigate(() => store.addChapter('after'))} /><View class="flex-row justify-center mt-2"><Action id="insert-before" label="在前面插入" onPress={() => navigate(() => store.addChapter('before'))} /><Action label="删除本章" disabled={!chapter()} onPress={() => open('delete')} /></View></View>
      </View></If>
      <If when={hasBook() && !props.editing && desktop() && choosingSection()}><View class="flex-1 items-center justify-center p-8 gap-3">
        <Text class="text-xl font-semibold text-foreground">{book().title}</Text><Text testID="choose-section" class="text-sm text-muted-foreground">请选择书架下方的写作、大纲、人设或待定区。</Text>
      </View></If>
      <If when={hasBook() && (props.editing || (desktop() && !choosingSection()) || (!desktop() && side() === 'none'))}><View class="flex-1 min-w-0 min-h-0">
        <View class="flex-row shrink-0 items-center justify-between px-2 py-1 bg-card border-b border-border">
          <If when={props.editing}><Action id="editor-back" label="返回" onPress={props.onBack} /></If>
          <View class="flex-1 min-w-0"><Text class="text-xs line-clamp-1 text-muted-foreground">{book().title} / {sections.find((s) => s.id === position().section)!.label}</Text><Text testID="content-title" class="text-sm line-clamp-1 font-medium text-foreground mt-1">{position().section === 'writing' ? (chapter() ? chapterLabel(book(), chapter()) : '暂无章节') : position().section === 'characters' ? (props.editing ? character()?.name : '人设列表') : position().section === 'ideas' ? (props.editing ? idea()?.title : '待定内容列表') : '创作笔记'}</Text></View>
          <If when={!entrySection() && !props.editing}><Action id="save-history" label={store.historySaving() ? '正在保存…' : '存为历史'} disabled={store.historySaving()} onPress={() => { flushEditor(); void store.saveHistory(); }} /></If>
          <If when={props.editing && position().section === 'characters'}><Action id="rename-character" label="修改姓名" onPress={() => { characterName.set(character()!.name); open('rename-character'); }} /></If>
          <If when={props.editing && position().section === 'ideas'}><Action id="rename-idea" label="修改标题" onPress={() => { ideaTitle.set(idea()!.title); open('rename-idea'); }} /></If>
          <If when={props.editing && position().section === 'writing'}><Action id="editor-comment" label="批注" onPress={addAnnotation} /></If>
          <If when={props.editing}><Action id="hide-keyboard" label={keyboardFrame().height > 0 ? '关闭键盘' : '打开键盘'} onPress={() => { void toggleEditorKeyboard(); }} /></If>
          <If when={!props.editing && !wide() && desktop() && position().section === 'writing'}><Action label="备注" onPress={() => side.set(side() === 'notes' ? 'none' : 'notes')} /></If>
        </View>
        <If when={props.editing && canEdit()}><Each of={[editorKey()]} key={(key) => key}>{() => <Writer bookId={position().bookId} chapterId={position().chapterId} characterId={position().characterId} ideaId={position().ideaId} section={position().section} />}</Each></If>
        <If when={!props.editing && position().section === 'characters'}><Scroll testID="character-list" class="flex-1"><View class="p-5 md:p-8 gap-4">
          <View class="flex-row items-center justify-between gap-3"><Text class="text-xl font-semibold text-foreground">人设</Text><Action id="new-character" label="新增人设" primary onPress={() => { characterName.set(''); open('character'); }} /></View>
          <Text class="text-sm text-muted-foreground">本书共 {book().characters.length} 条人设，点击姓名编辑，左滑可删除。</Text>
          <If when={book().characters.length === 0}><Text testID="characters-empty" class="py-6 text-sm text-muted-foreground">还没有人设，点击「新增人设」创建第一个人物。</Text></If>
          <Each of={book().characters} key={(item) => `${book().id}/${item.id}`}>{(item) => <SwipeEntry id={`character-${item().id}`} label={`人设 ${item().name}`}
            opened={revealed() === item().id} onReveal={() => revealed.set(item().id)} onClose={() => revealed.set('')}
            onDelete={() => requestDelete('characters', item(), item().name)} onOpen={() => { navigate(() => store.selectCharacter(item().id)); props.openEditor(); }}>
            <Text class="text-base font-semibold text-foreground">{item().name}</Text>
            <Text class="text-xs text-muted-foreground mt-2">{wordCount(item().doc)} 字 · 查看与编辑</Text>
          </SwipeEntry>}</Each>
        </View></Scroll></If>
        <If when={!props.editing && position().section === 'ideas'}><Scroll testID="idea-list" class="flex-1"><View class="p-5 md:p-8 gap-4">
          <View class="flex-row items-center justify-between gap-3"><Text class="text-xl font-semibold text-foreground">待定区</Text><Action id="new-idea" label="新增内容" primary onPress={() => { ideaTitle.set(''); open('idea'); }} /></View>
          <Text class="text-sm text-muted-foreground">本书共 {book().ideas.length} 条待定内容，点击标题编辑，左滑可删除。</Text>
          <If when={book().ideas.length === 0}><Text testID="ideas-empty" class="py-6 text-sm text-muted-foreground">还没有待定内容，点击「新增内容」收好一个灵感。</Text></If>
          <Each of={book().ideas} key={(item) => `${book().id}/${item.id}`}>{(item) => <SwipeEntry id={`idea-${item().id}`} label={`待定内容 ${item().title}`}
            opened={revealed() === item().id} onReveal={() => revealed.set(item().id)} onClose={() => revealed.set('')}
            onDelete={() => requestDelete('ideas', item(), item().title)} onOpen={() => { navigate(() => store.selectIdea(item().id)); props.openEditor(); }}>
            <Text class="text-base font-semibold text-foreground">{item().title}</Text>
            <Text class="text-xs text-muted-foreground mt-2">{wordCount(item().doc)} 字 · 查看与编辑</Text>
          </SwipeEntry>}</Each>
        </View></Scroll></If>
        <If when={!props.editing && !entrySection() && canEdit()}><Scroll class="flex-1"><View class="p-5 md:p-8 gap-4">
          <Text class="text-xl font-semibold text-foreground">{position().section === 'writing' ? (chapter() ? chapterLabel(book(), chapter()) : '暂无章节') : sections.find((s) => s.id === position().section)!.label}</Text>
          <Action id="open-editor" label={position().section === 'writing' ? '编辑正文' : '编辑笔记'} primary onPress={props.openEditor} />
          <Text class="text-sm text-muted-foreground">点击上方按钮，在独立页面中写作。</Text>
          <Text testID="manuscript-preview" class="text-base leading-8 text-foreground">{plainText(currentDocument()).slice(0, 2000) || '还没有内容，开始写下你的故事吧。'}</Text>
        </View></Scroll></If>
        <If when={!props.editing && position().section === 'writing' && !chapter()}><View class="flex-1 p-6 gap-4"><Text testID="chapters-empty" class="text-sm text-muted-foreground">暂无章节，可在目录中新建章节继续写作。</Text><Action id="empty-new-chapter" label="新建章节" onPress={() => navigate(() => store.addChapter('after'))} /></View></If>
        <View class="shrink-0 flex-row flex-wrap items-center gap-x-2 gap-y-1 border-t border-border bg-background"
          style={{ paddingHorizontal: mobileFooter() ? 24 : 12, paddingTop: mobileFooter() ? 8 : 4,
            paddingBottom: mobileFooter() ? (keyboardFrame().height > 0 ? 8 : 16) : 4 }}>
          <If when={props.editing && position().section === 'writing'}><Text testID="selection-word-count" class="text-xs text-muted-foreground">选中 {editorSelectionCount()} 字</Text></If>
          <View class="grow max-w-full flex-row flex-wrap items-center gap-x-2 gap-y-1">
            <Text testID="word-count" class="max-w-full text-xs text-muted-foreground">{position().section === 'writing' ? `本章 ${wordCount(currentDocument())} 字` : entrySection() && !props.editing ? `${position().section === 'characters' ? '人设' : '待定内容'} ${position().section === 'characters' ? book().characters.length : book().ideas.length} 条` : `当前 ${wordCount(currentDocument())} 字`}　/　全书 {bookWordCount(book())} 字</Text>
            <View class="ml-auto shrink-0 flex-row items-center gap-2">
              <StatusIndicator id="editor-save-status" label={saveLabels[store.saving()]} complete={store.saving() === 'saved'} />
              <View accessible={false} class="w-px h-3 bg-muted-foreground" />
              <StatusIndicator id="editor-sync-status" label={store.account.synced() ? '已同步' : '待同步'} complete={store.account.synced()} />
            </View>
          </View>
        </View>
      </View></If>
      <If when={hasBook() && !props.editing && !choosingSection() && (wide() || side() === 'notes') && position().section === 'writing' && chapter()}><View class="w-[252px] border-l border-border bg-card" style={{ width: desktop() ? 252 : '100%' }}>
        <Scroll class="flex-1"><View class="p-5 gap-4">
          <Label text="章节信息" /><Field id="chapter-title" value={chapter().title} placeholder="章节副标题（可选）" onChange={(value) => store.updateBook((b) => { b.chapters.find((c) => c.id === chapter().id)!.title = value; })} />
          <Label text="目录备注 · 不计入正文" /><Field id="chapter-note" value={chapter().note} placeholder="伏笔、情节进展，或留给自己的提醒……" multiline onChange={(value) => store.updateBook((b) => { b.chapters.find((c) => c.id === chapter().id)!.note = value; })} />
          <Rule /><View class="flex-row items-center justify-between"><Label text={`正文批注 · ${chapter().comments.length}`} /><Action label={store.workspace().showComments ? '隐藏' : '显示'} onPress={store.toggleComments} /></View>
          <Action id="add-comment" label="打开正文添加批注" onPress={props.openEditor} />
          <If when={store.workspace().showComments}><Each of={chapter().comments} key={(item) => item.id}>{(item) => <View class="rounded-lg p-3 bg-accent gap-2"><Text class="text-xs text-accent-foreground">{item().quote}</Text><Text class="text-sm text-accent-foreground">{item().text}</Text><Action label="删除批注" onPress={() => store.updateBook((b) => { const c = b.chapters.find((c) => c.id === chapter().id)!; c.doc = removeAnnotation(c.doc, item().id); c.comments = c.comments.filter((x) => x.id !== item().id); })} /></View>}</Each>
            <If when={chapter().comments.length === 0}><Text class="text-xs text-muted-foreground leading-6">选中正文中的一段文字，记下修改建议或稍后完善的想法。</Text></If>
          </If>
          <View class="mt-8 gap-2"><Label text="写作提示" /><Text class="text-xs text-muted-foreground leading-6">不必急着写得完美。先让故事发生，再慢慢雕琢。</Text></View>
        </View></Scroll>
      </View></If>
    </View>
    <If when={store.notification()}><View class="absolute bottom-12 self-center mx-5 rounded-lg bg-primary px-5 py-3 max-w-[640px]"><Text class="text-sm text-primary-foreground">{store.notification()}</Text></View></If>
    <If when={modal() !== 'none'}><View class="absolute inset-0 items-center justify-center p-5 bg-scrim/50">
      <View class="w-full max-w-[610px] max-h-[90%] rounded-2xl bg-card border border-border p-6 gap-4">
        <View class="flex-row items-center justify-between"><Text class="text-lg font-semibold text-foreground">{({ book: '新建作品', 'delete-book': '确认删除作品', character: '新增人设', 'rename-character': '修改人物姓名', idea: '新增待定内容', 'rename-idea': '修改内容标题', 'delete-entry': '确认删除', history: '历史记录', export: '导出与备份', import: '导入作品', comment: '添加批注', delete: '删除章节', none: '' })[modal()]}</Text><Action label="关闭" onPress={close} /></View>
        <Scroll class="shrink" keyboardShouldPersistTaps="always"><View class="gap-4">
          <If when={modal() === 'book'}><Label text="每本作品都有独立的大纲、人设、正文和待定区。" /><Field id="new-book-title" value={bookTitle()} onChange={(value) => bookTitle.set(value)} placeholder="给你的故事起个名字" /><Action id="create-book" label="开始创作" primary disabled={!bookTitle().trim()} onPress={() => { store.addBook(bookTitle()); choosingSection.set(false); modal.set('none'); side.set('none'); }} /></If>
          <If when={modal() === 'character' || modal() === 'rename-character'}><Label text="人物姓名（必填，将作为人设标题）" /><Field id="character-name" value={characterName()} onChange={(value) => { characterName.set(value); error.set(''); }} placeholder="请输入人物姓名" /><Action id="save-character" label={modal() === 'character' ? '创建人设' : '保存姓名'} primary onPress={saveCharacter} /></If>
          <If when={modal() === 'idea' || modal() === 'rename-idea'}><Label text="内容标题（必填）" /><Field id="idea-title" value={ideaTitle()} onChange={(value) => { ideaTitle.set(value); error.set(''); }} placeholder="请输入内容标题" /><Action id="save-idea" label={modal() === 'idea' ? '创建内容' : '保存标题'} primary onPress={saveIdea} /></If>
          <If when={modal() === 'delete-book'}><Text testID="delete-book-prompt" class="text-sm text-muted-foreground leading-6">是否删除作品「{deletingBook()?.title}」？作品将从书架移除，大纲、人设和待定区一并删除。全部章节正文（含格式、备注和批注）将完整保存在历史记录中。</Text><View class="flex-row justify-end gap-3">
            <Action id="cancel-delete-book" label="否" onPress={close} />
            <Action id="confirm-delete-book" label="是" primary onPress={() => { const target = deletingBook(); if (target) { flushEditor(); store.deleteBook(target.id); } choosingSection.set(true); close(); }} />
          </View></If>
          <If when={modal() === 'delete-entry'}><Text testID="delete-entry-prompt" class="text-sm text-muted-foreground">是否删除{deletion()?.section === 'characters' ? '人设' : '待定内容'}「{deletion()?.title}」？删除后无法撤销。</Text><View class="flex-row justify-end gap-3">
            <Action id="cancel-delete-entry" label="否" onPress={close} />
            <Action id="confirm-delete-entry" label="是" primary onPress={() => { const target = deletion(); if (target) store.deleteEntry(target.bookId, target.section, target.id); revealed.set(''); deletion.set(null); close(); }} />
          </View></If>
          <If when={modal() === 'comment'}><Text class="text-sm text-muted-foreground">{selected()?.quote}</Text><Field id="comment-text" value={commentText()} onChange={(value) => commentText.set(value)} placeholder="写下批注……" multiline /><Action label="保存批注" primary disabled={!commentText().trim()} onPress={() => { const selection = selected()!; const commentId = id(); markComment(commentId, selection.anchor, selection.head); store.addComment({ id: commentId, quote: selection.quote, text: commentText().trim(), createdAt: now() }); modal.set('none'); }} /></If>
          <If when={modal() === 'delete' && chapter()}><Text class="text-sm text-muted-foreground">删除「{chapterLabel(book(), chapter())}」后，后续章节会重新编号。非空正文或含副标题、备注、批注的章节，删除前会保留正文历史；纯空白章直接删除。</Text><Action label="确认删除章节" primary disabled={!chapter()} onPress={() => { modal.set('none'); store.deleteChapter(); side.set('chapters'); }} /></If>
          <If when={modal() === 'export'}><Text class="text-sm text-muted-foreground leading-6">导出当前分区为 HTML 文档，保留文字格式，可用浏览器或 Word 打开。备份包包含所有作品、批注、历史记录、主题与写作位置。</Text><Action label={includeComments() ? '☑ 导出文档包含批注' : '☐ 导出文档包含批注'} onPress={() => includeComments.update((value) => !value)} /><Action id="download-document" label="下载当前分区文档" primary disabled={busy() || !hasBook()} onPress={() => { void attempt(() => download()); }} /><Rule /><Action id="download-backup" label="下载完整备份 (.json)" disabled={busy()} onPress={() => { void attempt(async () => { const path = await saveFile('novel-editor-backup.json', backup(store.workspace()), 'application/json'); if (path !== null) store.notify(`备份已导出：${path}`); }); }} /><Action label="复制完整备份" disabled={busy()} onPress={() => { void attempt(async () => { await Clipboard.writeText(backup(store.workspace())); store.notify('完整备份已复制，可在另一设备粘贴导入。'); }); }} /></If>
          <If when={modal() === 'import'}>
            <Text class="text-sm text-muted-foreground leading-6">导入 Novel Editor 的 JSON 备份。导入作品将加入书架，原有作品保留，并应用备份中的主题与写作位置。</Text>
            <View class="flex-row gap-2">
              <Action id="choose-backup" label="选择备份文件" disabled={busy()} onPress={() => { void attempt(() => readBackup('文件')); }} />
              <Action label="粘贴备份" disabled={busy()} onPress={() => { void attempt(() => readBackup('剪贴板')); }} />
            </View>
            <If when={loadedBackup()}>
              <View class="flex-row items-center gap-2">
                <Text testID="import-source" class="flex-1 text-sm text-foreground">已从{loadedBackup()?.source}读取{error() ? '' : '，等待校验'}</Text>
                <Action label="改用文本" onPress={clearImport} disabled={busy()} />
              </View>
            </If>
            <If when={!loadedBackup()}><Field id="import-content" height={120} value={importText()} onChange={(value) => importText.set(value)} placeholder="在此粘贴 JSON 备份内容" multiline /></If>
            <Action id="confirm-import" label="校验并导入" primary disabled={busy() || (!loadedBackup() && !importText().trim())} onPress={() => { void attempt(async () => {
              store.importWorkspace(loadedBackup()?.text ?? importText());
              choosingSection.set(false); close(); side.set('none');
            }); }} />
          </If>
          <If when={modal() === 'history'}><HistoryRecords includeComments={includeComments()} attempt={attempt} onRestore={() => { choosingSection.set(false); close(); side.set('none'); }} /></If>
          <If when={error()}><Text testID="dialog-error" class="text-sm text-destructive leading-6">{error()}</Text></If>
          <If when={busy()}><Text class="text-xs text-muted-foreground">正在处理…</Text></If>
        </View></Scroll>
      </View>
    </View></If>
    <If when={props.editing && store.emptyChapterPrompt()}><View class="absolute inset-0 items-center justify-center p-5 bg-scrim/50">
      <View testID="empty-chapter-dialog" class="w-full max-w-[440px] rounded-2xl bg-card p-6 gap-4">
        <Text class="text-lg text-foreground">当前章节已空白，是否删除</Text>
        <View class="flex-row justify-end gap-3"><Action id="keep-empty-chapter" label="否" onPress={store.dismissEmptyChapter} /><Action id="delete-empty-chapter" label="是" primary onPress={() => { flushEditor(); if (store.deleteEmptiedChapter()) props.onDirectory(); }} /></View>
      </View>
    </View></If>
  </View>;
}
