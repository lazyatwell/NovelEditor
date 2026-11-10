import { View, Text, Scroll, signal, computed, windowSize, Clipboard, Keyboard, keyboardFrame } from 'nsh';
import { Button, createNavStack, NavStack, NavPage } from 'nsh/base';
import { Action, Field, Label, Rule } from '../components/ui.tsx';
import { Writer, flushEditor, selectedQuote, markComment } from '../components/Writer.tsx';
import * as store from '../store.ts';
import { sections, chapterLabel, wordCount, bookWordCount, backup, id, now, removeAnnotation, plainText } from '../lib/model.ts';
import type { Snapshot } from '../lib/model.ts';
import { exportHTML, safeFilename } from '../lib/export.ts';
import { saveFile, openBackup } from '../lib/files.ts';

type Modal = 'none' | 'book' | 'history' | 'export' | 'import' | 'comment' | 'delete';
export function WorkspacePage() {
  const nav = createNavStack(['workspace']);
  const back = () => { flushEditor(); Keyboard.dismiss(); nav.pop(); };
  return <NavStack state={nav} class="flex-1">{(route) =>
    <NavPage headerVisible={false} onBackPress={() => { flushEditor(); Keyboard.dismiss(); }}>
      <WorkspaceContent editing={route === 'editor'} openEditor={() => nav.push('editor')} onBack={back} />
    </NavPage>
  }</NavStack>;
}
function WorkspaceContent(props: { editing: boolean; openEditor: () => void; onBack: () => void }) {
  const modal = signal<Modal>('none');
  const bookTitle = signal('');
  const commentText = signal('');
  const selected = signal<ReturnType<typeof selectedQuote>>(null);
  const importText = signal('');
  const includeComments = signal(true);
  const historyPreview = signal<Snapshot | null>(null);
  const side = signal<'books' | 'chapters' | 'notes' | 'none'>('none');
  const busy = signal(false);
  const error = signal('');
  let operation = 0;
  const search = signal('');
  const wide = () => windowSize().width >= 1100;
  const desktop = () => windowSize().width >= 820;
  const book = store.activeBook;
  const chapter = store.activeChapter;
  const position = () => store.workspace().position;
  const visibleChapters = computed(() => book().chapters.filter((c) => `${chapterLabel(book(), c)} ${c.note}`.includes(search())));
  const editorKey = computed(() => `${position().bookId}/${position().section}/${position().chapterId}`);
  const open = (type: Modal) => { flushEditor(); error.set(''); modal.set(type); };
  const navigate = (action: () => void) => { flushEditor(); store.dismissResume(); action(); side.set('none'); };
  const attempt = async (action: () => Promise<void>) => {
    if (busy()) return;
    const ticket = ++operation;
    busy.set(true); error.set('');
    try { await action(); } catch (e) { if (ticket === operation) error.set(e instanceof Error ? e.message : String(e)); }
    finally { if (ticket === operation) busy.set(false); }
  };
  const close = () => { operation++; busy.set(false); error.set(''); modal.set('none'); };
  const pasteBackup = async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const text = await Promise.race([Clipboard.readText(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('剪贴板读取未完成。也可以点击下方文本框，使用系统粘贴，或选择备份文件。')), 8000);
      })]);
      if (modal() === 'import') importText.set(text);
    } finally { if (timer) clearTimeout(timer); }
  };
  const download = async (history?: Snapshot) => {
    flushEditor();
    const content = exportHTML(book(), history ? 'writing' : position().section, includeComments(), history);
    const path = await saveFile(`${safeFilename(book().title)}-${history ? '历史正文' : sections.find((s) => s.id === position().section)!.label}.html`, content, 'text/html;charset=utf-8');
    store.notify(`文档已导出：${path}`);
  };
  const addAnnotation = () => {
    const selection = selectedQuote();
    if (!selection || !selection.quote.trim()) { store.notify('请先在正文中选中需要批注的文字。'); return; }
    selected.set(selection); commentText.set(''); open('comment');
  };
  return <View class="flex-1 min-h-0 bg-[#f6f7f2] dark:bg-[#18211b]" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: keyboardFrame().height > 0 ? 'env(keyboard-inset-height)' : 'env(safe-area-inset-bottom)' }}>
    <If when={!props.editing}>
    <View class="h-16 flex-row items-center justify-between px-5 border-b border-[#dde4da] dark:border-[#354139] bg-[#fafbf7] dark:bg-[#202923]">
      <View class="flex-row items-center gap-3">
        <View class="w-9 h-9 rounded-xl items-center justify-center bg-[#375d4c]"><Text class="text-white text-xl">墨</Text></View>
        <View><Text class="text-lg font-semibold text-[#2c4134] dark:text-[#dce8dd]">拾墨</Text><Text class="text-[10px] text-[#8b998d] tracking-widest">NOVEL EDITOR</Text></View>
        <If when={desktop()}><View class="ml-7"><Text class="text-sm text-[#7d8a7e]">一个安静的地方，写下你的故事。</Text></View></If>
      </View>
      <View class="flex-row items-center gap-2">
        <If when={desktop()}><Text testID="save-status" class="text-xs text-[#819482]">{store.saving() === 'saved' ? '● 已自动保存' : store.saving() === 'saving' ? '正在保存…' : '保存失败'}</Text></If>
        <Action id="theme" label={store.workspace().theme === 'light' ? '☾ 暗色' : '☀ 亮色'} onPress={store.setTheme} />
        <Action id="export" label="导出" primary onPress={() => open('export')} />
      </View>
    </View>
    <If when={!desktop()}><View class="flex-row items-center justify-between border-b border-[#dde4da] dark:border-[#354139] px-2 py-1">
      <Action label="书架" onPress={() => side.set(side() === 'books' ? 'none' : 'books')} active={side() === 'books'} />
      <Action label="目录" onPress={() => side.set(side() === 'chapters' ? 'none' : 'chapters')} active={side() === 'chapters'} />
      <Action label="备注 / 批注" disabled={position().section !== 'writing'} onPress={() => side.set(side() === 'notes' ? 'none' : 'notes')} active={side() === 'notes'} />
      <Action label="历史" onPress={() => open('history')} />
    </View></If>
    </If>
    <If when={store.savingError()}><View class="flex-row items-center bg-[#fff0db] px-4 py-2"><Text class="flex-1 text-sm text-[#935622]">{store.savingError()}</Text><Action label="重试保存" onPress={() => { void store.retrySave(); }} /></View></If>
    <If when={!props.editing && store.resumePosition()}><View class="flex-row flex-wrap items-center gap-2 bg-[#e7eee4] dark:bg-[#304235] px-4 py-2">
      <Text class="flex-1 text-xs text-[#53715a] dark:text-[#bdd5c3]">已恢复上次作品，是否回到上次光标位置？</Text>
      <Action id="resume" label="继续写作" onPress={props.openEditor} />
      <Action label="留在开头" onPress={store.dismissResume} />
    </View></If>
    <View class="flex-1 flex-row min-h-0">
      <If when={!props.editing && (desktop() || side() === 'books')}><View class="w-[204px] border-r border-[#dde4da] dark:border-[#354139] bg-[#f2f5ed] dark:bg-[#1c2820]" style={{ width: desktop() ? 204 : '100%' }}>
        <View class="px-5 pt-6 pb-3 flex-row items-center justify-between"><Label text="我的书架" /><Action id="new-book" label="＋ 新书" onPress={() => { bookTitle.set(''); open('book'); }} /></View>
        <Scroll class="max-h-[220px]"><View class="px-3 gap-2 pb-4"><Each of={store.workspace().books} key={(item) => item.id}>{(item) =>
          <Button onPress={() => navigate(() => store.selectBook(item().id))} accessibilityLabel={`打开作品 ${item().title}`} class={book().id === item().id ? 'rounded-xl bg-[#e1e9dc] dark:bg-[#334735] p-3' : 'rounded-xl p-3 hover:bg-[#e9eee3] dark:hover:bg-[#29392c]'}>
            <Text class="text-sm font-semibold text-[#3a543e] dark:text-[#d2e2d1]">{item().title}</Text>
            <Text class="text-xs text-[#8b9a87] mt-2">{item().chapters.length} 章 · {bookWordCount(item())} 字</Text>
          </Button>
        }</Each></View></Scroll>
        <View class="mx-5"><Rule /></View>
        <View class="p-3 gap-2"><Each of={sections}>{(item) => <Button onPress={() => navigate(() => store.selectSection(item().id))} testID={`section-${item().id}`} class={position().section === item().id ? 'flex-row items-center gap-4 rounded-lg bg-white dark:bg-[#2f3b31] px-4 py-3' : 'flex-row items-center gap-4 rounded-lg px-4 py-3 hover:bg-[#e8ede2] dark:hover:bg-[#29392c]'}>
          <Text class="text-base text-[#678264]">{item().glyph}</Text><Text class="text-sm text-[#53674e] dark:text-[#bfd0bc]">{item().label}</Text>
        </Button>}</Each></View>
        <View class="flex-1" />
        <View class="p-4 gap-2"><Action id="history" label="◷ 历史记录" onPress={() => open('history')} /><Action id="import" label="↓ 导入作品" onPress={() => { importText.set(''); open('import'); }} /><Rule /><Text class="text-[11px] text-[#97a18e] mt-2">本机保存 · 随时备份</Text><Text class="text-[11px] text-[#97a18e]">让每一个灵感都有归处。</Text></View>
      </View></If>
      <If when={!props.editing && ((desktop() && (wide() || side() !== 'notes')) || side() === 'chapters')}><View class="w-[236px] border-r border-[#e1e6dd] dark:border-[#354139] bg-[#fcfdf9] dark:bg-[#202923]" style={{ width: desktop() ? 236 : '100%' }}>
        <View class="p-5 gap-3"><Label text="当前作品" /><Field id="book-title" value={book().title} placeholder="作品名称" onChange={(value) => store.updateBook((b) => { b.title = value; })} /><View class="flex-row items-center justify-between mt-2"><Text class="text-sm font-semibold text-[#4c604d] dark:text-[#bdcebd]">章节目录</Text><Text class="text-xs text-[#9ba595]">{book().chapters.length} 章</Text></View><Field id="chapter-search" value={search()} onChange={(value) => search.set(value)} placeholder="搜索章节或备注" /></View>
        <Scroll class="flex-1"><View class="px-3 gap-1"><Each of={visibleChapters()} key={(item) => item.id}>{(item) => <Button testID={`chapter-${item().id}`} onPress={() => navigate(() => store.selectChapter(item().id))} class={chapter().id === item().id ? 'rounded-lg bg-[#e9efe3] dark:bg-[#344333] p-3' : 'rounded-lg p-3 hover:bg-[#f0f3eb] dark:hover:bg-[#2c382e]'}>
          <Text class="text-sm text-[#44593e] dark:text-[#ccddc7]">{chapterLabel(book(), item())}</Text><Text class="text-xs text-[#99a18e] mt-2">{wordCount(item().doc)} 字{item().note ? '  ·  有备注' : ''}</Text>
        </Button>}</Each><If when={visibleChapters().length === 0}><Text class="p-3 text-sm text-[#9ba595]">没有找到章节</Text></If></View></Scroll>
        <View class="p-3 border-t border-[#e4e8e0] dark:border-[#354139]"><Action id="new-chapter" label="＋ 新建章节" primary onPress={() => navigate(() => store.addChapter('after'))} /><View class="flex-row justify-center mt-2"><Action id="insert-before" label="在前面插入" onPress={() => navigate(() => store.addChapter('before'))} /><Action label="删除本章" onPress={() => open('delete')} /></View></View>
      </View></If>
      <If when={props.editing || desktop() || side() === 'none'}><View class="flex-1 min-w-0 min-h-0">
        <View class="flex-row shrink-0 items-center justify-between px-2 py-1 bg-white dark:bg-[#222b25] border-b border-[#e4e8e0] dark:border-[#354139]">
          <If when={props.editing}><Action id="editor-back" label="返回" onPress={props.onBack} /></If>
          <View class="flex-1 min-w-0"><Text class="text-xs line-clamp-1 text-[#9aa592]">{book().title} / {sections.find((s) => s.id === position().section)!.label}</Text><Text class="text-sm line-clamp-1 font-medium text-[#43543e] dark:text-[#cfddc9] mt-1">{position().section === 'writing' ? chapterLabel(book(), chapter()) : '创作笔记'}</Text></View>
          <If when={!props.editing || desktop()}><Action id="save-history" label="存为历史" onPress={() => { flushEditor(); store.saveHistory(); }} /></If>
          <If when={props.editing && position().section === 'writing'}><Action id="editor-comment" label="批注" onPress={addAnnotation} /></If>
          <If when={props.editing}><Action id="hide-keyboard" label="收起键盘" onPress={() => Keyboard.dismiss()} /></If>
          <If when={!props.editing && !wide() && desktop()}><Action label="备注" onPress={() => side.set(side() === 'notes' ? 'none' : 'notes')} /></If>
        </View>
        <If when={props.editing}><Each of={[editorKey()]} key={(key) => key}>{() => <Writer bookId={position().bookId} chapterId={position().chapterId} section={position().section} />}</Each></If>
        <If when={!props.editing}><Scroll class="flex-1"><View class="p-5 md:p-8 gap-4">
          <Text class="text-xl font-semibold text-[#293a30] dark:text-[#e0e9e1]">{position().section === 'writing' ? chapterLabel(book(), chapter()) : sections.find((s) => s.id === position().section)!.label}</Text>
          <Action id="open-editor" label={position().section === 'writing' ? '编辑正文' : '编辑笔记'} primary onPress={props.openEditor} />
          <Text class="text-sm text-[#7b8974]">点击上方按钮，在独立页面中写作。</Text>
          <Text testID="manuscript-preview" class="text-base leading-8 text-[#35443a] dark:text-[#d6e1d8]">{plainText(position().section === 'writing' ? chapter().doc : book()[position().section as 'outline']).slice(0, 2000) || '还没有内容，开始写下你的故事吧。'}</Text>
        </View></Scroll></If>
        <View class="flex-row shrink-0 items-center justify-between px-3 py-1 border-t border-[#e4e8e0] dark:border-[#354139] bg-[#fafbf7] dark:bg-[#202923]">
          <Text testID="word-count" class="text-xs text-[#7b8974]">{position().section === 'writing' ? `本章 ${wordCount(chapter().doc)} 字` : `当前 ${wordCount(book()[position().section as 'outline'])} 字`}　/　全书 {bookWordCount(book())} 字</Text><Text testID="editor-save-status" class="text-[10px] text-[#9ca691]">{store.saving() === 'saved' ? '已自动保存' : store.saving() === 'saving' ? '正在保存…' : '保存失败'}</Text>
        </View>
      </View></If>
      <If when={!props.editing && (wide() || side() === 'notes') && position().section === 'writing'}><View class="w-[252px] border-l border-[#e1e6dd] dark:border-[#354139] bg-[#fcfdf9] dark:bg-[#202923]" style={{ width: desktop() ? 252 : '100%' }}>
        <Scroll class="flex-1"><View class="p-5 gap-4">
          <Label text="章节信息" /><Field id="chapter-title" value={chapter().title} placeholder="章节副标题（可选）" onChange={(value) => store.updateBook((b) => { b.chapters.find((c) => c.id === chapter().id)!.title = value; })} />
          <Label text="目录备注 · 不计入正文" /><Field id="chapter-note" value={chapter().note} placeholder="伏笔、情节进展，或留给自己的提醒……" multiline onChange={(value) => store.updateBook((b) => { b.chapters.find((c) => c.id === chapter().id)!.note = value; })} />
          <Rule /><View class="flex-row items-center justify-between"><Label text={`正文批注 · ${chapter().comments.length}`} /><Action label={store.workspace().showComments ? '隐藏' : '显示'} onPress={store.toggleComments} /></View>
          <Action id="add-comment" label="打开正文添加批注" onPress={props.openEditor} />
          <If when={store.workspace().showComments}><Each of={chapter().comments} key={(item) => item.id}>{(item) => <View class="rounded-lg p-3 bg-[#faf4df] dark:bg-[#393827] gap-2"><Text class="text-xs text-[#aa9767]">{item().quote}</Text><Text class="text-sm text-[#716749] dark:text-[#ddd2aa]">{item().text}</Text><Action label="删除批注" onPress={() => store.updateBook((b) => { const c = b.chapters.find((c) => c.id === chapter().id)!; c.doc = removeAnnotation(c.doc, item().id); c.comments = c.comments.filter((x) => x.id !== item().id); })} /></View>}</Each>
            <If when={chapter().comments.length === 0}><Text class="text-xs text-[#a1aa98] leading-6">选中正文中的一段文字，记下修改建议或稍后完善的想法。</Text></If>
          </If>
          <View class="mt-8 gap-2"><Label text="写作提示" /><Text class="text-xs text-[#9ba593] leading-6">不必急着写得完美。先让故事发生，再慢慢雕琢。</Text></View>
        </View></Scroll>
      </View></If>
    </View>
    <If when={store.notification()}><View class="absolute bottom-12 self-center mx-5 rounded-lg bg-[#375d4c] px-5 py-3 max-w-[640px]"><Text class="text-sm text-white">{store.notification()}</Text></View></If>
    <If when={modal() !== 'none'}><View class="absolute inset-0 items-center justify-center p-5 bg-[#00000066]">
      <View class="w-full max-w-[610px] max-h-[90%] rounded-2xl bg-[#fcfdf9] dark:bg-[#222b25] border border-[#e1e6dd] dark:border-[#415044] p-6 gap-4">
        <View class="flex-row items-center justify-between"><Text class="text-lg font-semibold text-[#344a38] dark:text-[#d1e1d0]">{({ book: '新建作品', history: '历史记录', export: '导出与备份', import: '导入作品', comment: '添加批注', delete: '删除章节', none: '' })[modal()]}</Text><Action label="关闭" onPress={close} /></View>
        <Scroll class="shrink"><View class="gap-4">
          <If when={modal() === 'book'}><Label text="每本作品都有独立的大纲、人设、正文和待定区。" /><Field id="new-book-title" value={bookTitle()} onChange={(value) => bookTitle.set(value)} placeholder="给你的故事起个名字" /><Action id="create-book" label="开始创作" primary disabled={!bookTitle().trim()} onPress={() => { store.addBook(bookTitle()); modal.set('none'); side.set('none'); }} /></If>
          <If when={modal() === 'comment'}><Text class="text-sm text-[#8a967e]">{selected()?.quote}</Text><Field id="comment-text" value={commentText()} onChange={(value) => commentText.set(value)} placeholder="写下批注……" multiline /><Action label="保存批注" primary disabled={!commentText().trim()} onPress={() => { const selection = selected()!; const commentId = id(); markComment(commentId, selection.anchor, selection.head); store.addComment({ id: commentId, quote: selection.quote, text: commentText().trim(), createdAt: now() }); modal.set('none'); }} /></If>
          <If when={modal() === 'delete'}><Text class="text-sm text-[#7b8974]">删除「{chapterLabel(book(), chapter())}」后，后续章节会重新编号。删除前将自动保留整本正文的历史记录。</Text><Action label="确认删除章节" primary disabled={book().chapters.length <= 1} onPress={() => { store.deleteChapter(); modal.set('none'); }} /></If>
          <If when={modal() === 'export'}><Text class="text-sm text-[#7b8974] leading-6">导出当前分区为 HTML 文档，保留文字格式，可用浏览器或 Word 打开。备份包包含所有作品、批注、历史记录、主题与写作位置。</Text><Action label={includeComments() ? '☑ 导出文档包含批注' : '☐ 导出文档包含批注'} onPress={() => includeComments.update((value) => !value)} /><Action id="download-document" label="下载当前分区文档" primary disabled={busy()} onPress={() => { void attempt(() => download()); }} /><Rule /><Action id="download-backup" label="下载完整备份 (.json)" disabled={busy()} onPress={() => { void attempt(async () => { const path = await saveFile('novel-editor-backup.json', backup(store.workspace()), 'application/json'); store.notify(`备份已导出：${path}`); }); }} /><Action label="复制完整备份" disabled={busy()} onPress={() => { void attempt(async () => { await Clipboard.writeText(backup(store.workspace())); store.notify('完整备份已复制，可在另一设备粘贴导入。'); }); }} /></If>
          <If when={modal() === 'import'}><Text class="text-sm text-[#7b8974] leading-6">导入 Novel Editor 的 JSON 备份。导入作品将加入书架，原有作品保留，并应用备份中的主题与写作位置。</Text><View class="flex-row gap-2"><Action id="choose-backup" label="选择备份文件" onPress={() => { void attempt(async () => { const text = await openBackup(); if (text !== null) importText.set(text); }); }} /><Action label="粘贴备份" onPress={() => { void attempt(pasteBackup); }} /></View><Field id="import-content" value={importText()} onChange={(value) => importText.set(value)} placeholder="在此粘贴 JSON 备份内容" multiline /><Action id="confirm-import" label="校验并导入" primary disabled={!importText().trim() || busy()} onPress={() => { void attempt(async () => { store.importWorkspace(importText()); modal.set('none'); side.set('none'); }); }} /></If>
          <If when={modal() === 'history'}><Text class="text-sm text-[#7b8974]">每份记录保存当时整本正文的格式、章节、备注和批注。恢复前会自动保存当前正文。</Text><If when={book().snapshots.length === 0}><Text class="text-sm text-[#9ba593] py-6">还没有历史记录。写作时点击「存为历史」即可保留一个版本。</Text></If><Each of={book().snapshots} key={(s) => s.id}>{(s) => <View class="rounded-lg border border-[#e1e6dd] dark:border-[#415044] p-3 gap-2"><Text class="text-sm text-[#52674e] dark:text-[#c2d3bc]">{s().label}</Text><Text class="text-xs text-[#98a18f]">{new Date(s().createdAt).toLocaleString()} · {s().chapters.length} 章</Text><View class="flex-row flex-wrap"><Action label="预览" onPress={() => historyPreview.set(historyPreview()?.id === s().id ? null : s())} /><Action label="下载" onPress={() => { void attempt(() => download(s())); }} /><Action label="恢复此版本" onPress={() => { store.restoreHistory(s().id); modal.set('none'); }} /></View><If when={historyPreview()?.id === s().id}><Each of={s().chapters}>{(c) => <View class="gap-2 py-2"><Text class="font-semibold text-sm text-[#75856e]">{chapterLabel(s(), c())}</Text><Text class="text-sm text-[#9aa58e]">{plainText(c().doc) || '（空章节）'}</Text></View>}</Each></If></View>}</Each></If>
          <If when={error()}><Text testID="dialog-error" class="text-sm text-[#b05743] leading-6">{error()}</Text></If>
          <If when={busy()}><Text class="text-xs text-[#9ba593]">正在处理…</Text></If>
        </View></Scroll>
      </View>
    </View></If>
  </View>;
}
