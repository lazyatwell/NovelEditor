import { View, Text, Scroll, signal, effect, cleanup, untracked, windowSize, Clipboard } from 'nsh';
import { RichEditor, RichEditorPlugin, createRichEditor, StarterKit, defineExtension, command, toggleMark, setBlockType, setTextSelection, setMark, undo, redo } from 'nsh/base';
import { Action } from './ui.tsx';
import { SearchReplace } from './SearchReplace.tsx';
import { TouchSelection } from './TouchSelection.tsx';
import type { ScrollRef } from 'nsh';
import { lastTextPosition } from '../lib/selection.ts';
import { nodeSize } from '../lib/search.ts';
import { workspace, updateDocument, saveCursor, notify, dismissResume } from '../store.ts';
import { chapterLabel, sections, clone } from '../lib/model.ts';
import type { RichNode, Section } from '../lib/model.ts';

type Session = ReturnType<typeof createRichEditor>;
let current: Session | undefined;
let flush: (() => void) | undefined;
export function flushEditor() { flush?.(); }
export function selectedQuote(): { quote: string; anchor: number; head: number } | null {
  if (!current) return null;
  const selection = current.selection;
  const all = selection.type === 'all';
  const anchor = all ? 1 : selection.anchor;
  const head = all ? (current.getJSON() as RichNode).content!.reduce((sum, child) => sum + nodeSize(child), 0) - 1 : selection.head;
  if (typeof anchor !== 'number' || typeof head !== 'number') return null;
  if (anchor === head) return null;
  return { anchor, head, quote: current.textBetween(Math.min(anchor, head), Math.max(anchor, head)) };
}
export function markComment(commentId: string, anchor: number, head: number) {
  if (!current) return;
  current.run(setTextSelection(anchor, head));
  current.run(setMark('annotation', { id: commentId }));
  flushEditor();
}
export function jumpToPosition(anchor: number, head: number) {
  if (!current) return;
  try { current.run(setTextSelection(anchor, head)); current.focus(); }
  catch { current.run(setTextSelection(1)); current.focus(); notify('原光标位置已变化，已定位到正文开头。'); }
}
export function Writer(props: { bookId: string; chapterId: string; section: Section }) {
  const bookId = props.bookId, chapterId = props.chapterId, section = props.section;
  const book = () => workspace().books.find((b) => b.id === bookId)!;
  const chapter = () => book().chapters.find((c) => c.id === chapterId)!;
  const doc = () => section === 'writing' ? chapter().doc : book()[section];
  const Annotation = defineExtension({ name: 'annotation', mark: { attrs: { id: {} }, inclusive: false } });
  const searchOpen = signal(false);
  const editor = createRichEditor({
    extensions: [StarterKit.configure({ image: false, richImage: false, link: false, richLink: false }), Annotation],
    plugins: [new RichEditorPlugin('novel-search')],
    doc: clone(doc()),
  });
  current = editor;
  const cursor = untracked(() => workspace().position);
  if (cursor.bookId === bookId && cursor.chapterId === chapterId && cursor.section === section) {
    try { editor.run(setTextSelection(cursor.anchor, cursor.head)); editor.run(command('scrollIntoView')); }
    catch { editor.run(setTextSelection(1)); }
    dismissResume();
  }
  let last = JSON.stringify(doc());
  let disposed = false;
  let viewport!: ScrollRef;
  const manuscriptHeight = signal(320);
  let viewportHeight = 0;
  let scrollY = 0;
  let layoutTimer: ReturnType<typeof setTimeout> | undefined;
  let adjusting = false;
  let layoutPending = false;
  const adjustViewport = async () => {
    if (disposed || adjusting) { layoutPending = true; return; }
    adjusting = true;
    try {
      // Use an outer native scroll view: NSH 0.4 only scrolls its internal view
      // on selection/layout changes, not on an IME-only viewport resize.
      await viewport.measure();
      if (disposed) return;
      const end = editor.coordsAtPos(lastTextPosition(editor.getJSON() as RichNode)) as { y: number; height: number } | null;
      if (!end) return;
      manuscriptHeight.set(Math.max(viewportHeight, end.y + end.height + 64));
      await viewport.measure();
      if (disposed) return;
      const caret = editor.coordsAtPos(editor.selection.head ?? 1) as { y: number; height: number } | null;
      if (!caret || viewportHeight <= 0) return;
      const bottom = caret.y + caret.height + 24;
      const next = caret.y < scrollY ? Math.max(0, caret.y - 12) : bottom > scrollY + viewportHeight ? bottom - viewportHeight : scrollY;
      if (next !== scrollY) { scrollY = next; viewport.scrollTo({ y: next, animated: false }); }
    } finally {
      adjusting = false;
      if (layoutPending && !disposed) { layoutPending = false; revealCursor(); }
    }
  };
  const revealCursor = () => {
    if (layoutTimer) clearTimeout(layoutTimer);
    layoutTimer = setTimeout(() => { layoutTimer = undefined; void adjustViewport(); }, 0);
  };
  const revision = signal(0);
  const save = () => {
    if (disposed) return;
    const value = editor.getJSON() as RichNode;
    const serialized = JSON.stringify(value);
    const selection = editor.selection;
    if (serialized !== last) {
      last = serialized;
      updateDocument(bookId, section, chapterId, value, { anchor: selection.anchor ?? 1, head: selection.head ?? 1 });
    }
  };
  flush = save;
  editor.on('update', () => { save(); revision.update((value) => value + 1); revealCursor(); });
  editor.on('selectionUpdate', () => {
    revision.update((value) => value + 1);
    const selection = editor.selection;
    if (typeof selection.anchor === 'number') saveCursor(bookId, section, chapterId, selection.anchor, selection.head ?? selection.anchor);
    revealCursor();
  });
  effect(() => {
    const value = doc();
    untracked(() => {
      const serialized = JSON.stringify(value);
      if (serialized !== last) { last = serialized; editor.setContent(clone(value), 'json'); }
    });
  });
  cleanup(() => { save(); disposed = true; if (layoutTimer) clearTimeout(layoutTimer); if (current === editor) { current = undefined; flush = undefined; } });
  const run = (action: Parameters<Session['run']>[0]) => { editor.run(action); save(); revision.update((n) => n + 1); editor.focus(); };
  const active = (name: string) => { revision(); return editor.isActive(name); };
  const hasSelection = () => { revision(); return !!selectedQuote(); };
  const copy = async () => {
    const selection = selectedQuote();
    if (!selection) return;
    try { await Clipboard.writeText(selection.quote); notify('已复制选中文字。'); }
    catch (error) { notify(`复制失败：${String(error)}`); }
  };
  const selectDocument = () => {
    const end = (editor.getJSON() as RichNode).content!.reduce((sum, child) => sum + nodeSize(child), 0) - 1;
    run(setTextSelection(1, Math.max(1, end)));
  };
  return <View class="flex-1 min-w-0 min-h-0">
    <Scroll testID="format-toolbar" horizontal keyboardShouldPersistTaps="always" class="h-12 shrink-0 border-b border-[#e4e8e0] dark:border-[#354139] bg-[#fafbf7] dark:bg-[#202923]">
    <View class="flex-row items-center gap-1 px-2 py-1">
      <Action label="全选" id="select-all" onPress={selectDocument} />
      <Action label="复制" id="copy-selection" disabled={!hasSelection()} onPress={() => { void copy(); }} />
      <Action label="搜索替换" id="search-replace" active={searchOpen()} onPress={() => searchOpen.update((value) => !value)} />
      <Action label="粗体" id="bold" active={active('bold')} onPress={() => run(toggleMark('bold'))} />
      <Action label="撤销" onPress={() => run(undo())} />
      <Action label="重做" onPress={() => run(redo())} />
      <Action label="正文" onPress={() => run(setBlockType('paragraph'))} />
      <Action label="H2" active={active('heading')} onPress={() => run(setBlockType('heading', { level: 2 }))} />
      <View class="w-px h-5 bg-[#dfe5dd] mx-1" />
      <Action label="斜体" active={active('italic')} onPress={() => run(toggleMark('italic'))} />
      <Action label="下划线" active={active('underline')} onPress={() => run(toggleMark('underline'))} />
      <Action label="删除线" active={active('strike')} onPress={() => run(toggleMark('strike'))} />
      <View class="w-px h-5 bg-[#dfe5dd] mx-1" />
      <Action label="列表" onPress={() => run(command('toggleBulletList'))} />
      <Action label="编号" onPress={() => run(command('toggleOrderedList'))} />
      <Action label="左对齐" onPress={() => run(command('setTextAlign', 'left'))} />
      <Action label="居中" onPress={() => run(command('setTextAlign', 'center'))} />
      <Action label="右对齐" onPress={() => run(command('setTextAlign', 'right'))} />
    </View></Scroll>
    <If when={searchOpen()}><SearchReplace editor={editor} onChange={save} onClose={() => searchOpen.set(false)} scope={section === 'writing' ? '当前章节正文' : `当前${sections.find((s) => s.id === section)!.label}`} /></If>
    <View class="flex-1 min-h-0 p-2 md:p-8 bg-[#f1f3ed] dark:bg-[#171f1a]">
      <View class="flex-1 min-h-0 w-full max-w-[880px] self-center bg-white dark:bg-[#222b25] rounded-xl border border-[#e7ebe3] dark:border-[#354139] overflow-hidden">
        <If when={windowSize().width >= 820}><View class="px-6 pt-5 pb-3 md:px-12">
          <Text class="text-xs text-[#8f9b91] tracking-widest">{section === 'writing' ? 'MANUSCRIPT / 正文' : 'STORY NOTES / 创作笔记'}</Text>
          <Text testID="manuscript-title" class="text-2xl font-semibold text-[#293a30] dark:text-[#e0e9e1] mt-3">{section === 'writing' ? chapterLabel(book(), chapter()) : sections.find((s) => s.id === section)!.label}</Text>
          <Text class="text-xs text-[#a0a99f] mt-3">{section === 'writing' ? '章节标题随目录自动更新 · 在下方开始写作' : sections.find((s) => s.id === section)!.hint}</Text>
        </View></If>
        <Scroll ref={viewport} testID="manuscript-scroll" class="flex-1 min-h-0" keyboardShouldPersistTaps="always"
          onLayout={({ bounds }) => { viewportHeight = bounds.size.height; revealCursor(); }} onScroll={({ offset }) => { scrollY = offset.y; }}>
        <TouchSelection editor={editor} height={manuscriptHeight()}><RichEditor testID="manuscript" editor={editor} style={{ height: manuscriptHeight() }} placeholder="在这里开始写作…" onLayout={revealCursor}
          classes={{ content: 'px-4 pt-3 pb-12 md:px-12 text-base text-[#35443a] dark:text-[#d6e1d8]',
            nodes: { paragraph: 'mb-4 leading-8', heading: 'text-xl font-semibold mt-4 mb-4', bulletList: 'pl-6', orderedList: 'pl-6', blockquote: 'pl-4 text-[#708576]' },
            marks: { bold: 'font-bold', italic: 'italic', underline: 'underline', strike: 'line-through', annotation: workspace().showComments ? 'bg-[#fff0bd] dark:bg-[#665930]' : '' },
            caret: 'bg-[#375d4c]', selection: 'bg-[#a8cfb5]' }} /></TouchSelection></Scroll>
      </View>
    </View>
  </View>;
}
