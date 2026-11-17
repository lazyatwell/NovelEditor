import { View, Text, Scroll, Overlay, signal, effect, cleanup, untracked, windowSize, keyboardFrame, Clipboard, Keyboard, platform, host } from 'nsh';
import { RichEditor, RichEditorPlugin, createRichEditor, StarterKit, defineExtension, command, toggleMark, setBlockType, setTextSelection, setMark, undo, redo } from 'nsh/base';
import { Action } from './ui.tsx';
import { SearchReplace } from './SearchReplace.tsx';
import { TouchSelection } from './TouchSelection.tsx';
import type { ScrollRef } from 'nsh';
import { lastTextPosition, selectedDocument, selectionWordCounter } from '../lib/selection.ts';
import { nodeSize } from '../lib/search.ts';
import { decorationSteps, documentForStorage, STRIKE_ATTRIBUTE } from '../lib/formatting.ts';
import { annotationAtPoint } from '../lib/annotations.ts';
import { workspace, updateDocument, moveWritingToIdeas, moveWritingToChapter, saveCursor, flushSave, notify, dismissResume, saveHistory, historySaving, replaceOtherChapters } from '../store.ts';
import { newParagraphIndentation, indentationSteps, mapIndentedPosition } from '../lib/indentation.ts';
import { chapterSelectionEdges, type ChapterDirection } from '../lib/chapter-transfer.ts';
import { selectionScrollDelta } from '../lib/selection-gesture.ts';
import { chapterLabel, sections, clone, document } from '../lib/model.ts';
import type { RichNode, Section } from '../lib/model.ts';

type Session = ReturnType<typeof createRichEditor>;
let current: Session | undefined;
let flush: (() => void) | undefined;
export const editorSelectionCount = signal(0);
let keyboardSwitchPending = false;
export async function toggleEditorKeyboard() {
  const session = current;
  if (!session || keyboardSwitchPending) return;
  const visible = keyboardFrame().height === 0;
  keyboardSwitchPending = true;
  try {
    if (platform.os === 'android' && host.available()) {
      // Native show/hide keeps the focused input, composition and selection intact.
      await host.call('editor.keyboard', { visible });
    } else if (visible) session.focus();
    else Keyboard.dismiss();
  } catch { notify('当前宿主不支持开关键盘，请使用更新后的独立 Android 应用。'); }
  finally { keyboardSwitchPending = false; }
}
export function flushEditor() { flush?.(); }
export function selectedQuote(): { quote: string; anchor: number; head: number } | null {
  if (!current) return null;
  const selection = current.selection;
  const all = selection.type === 'all';
  const anchor = all ? 1 : selection.anchor;
  const head = all ? (current.getJSON() as RichNode).content!.reduce((sum, child) => sum + nodeSize(child), 0) - 1 : selection.head;
  if (typeof anchor !== 'number' || typeof head !== 'number') return null;
  if (anchor === head) return null;
  const quote = current.textBetween(Math.min(anchor, head), Math.max(anchor, head));
  return quote.trim() ? { anchor, head, quote } : null;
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
export function Writer(props: { bookId: string; chapterId: string; section: Section; characterId: string; ideaId: string }) {
  const bookId = props.bookId, chapterId = props.chapterId, section = props.section, characterId = props.characterId, ideaId = props.ideaId;
  const book = () => workspace().books.find((b) => b.id === bookId)!;
  const chapter = () => book().chapters.find((c) => c.id === chapterId)!;
  const character = () => book().characters.find((c) => c.id === characterId)!;
  const idea = () => book().ideas.find((item) => item.id === ideaId)!;
  const doc = () => section === 'writing' ? chapter()?.doc ?? document() : section === 'characters' ? character().doc : section === 'ideas' ? idea().doc : book().outline;
  const Annotation = defineExtension({ name: 'annotation', mark: { attrs: { id: {} }, inclusive: false } });
  const Formatting = defineExtension({ name: 'novel-formatting', addGlobalAttributes: () => [
    { types: ['underline'], attributes: { [STRIKE_ATTRIBUTE]: { default: false } } },
  ] });
  const searchOpen = signal(false);
  const selecting = signal(false);
  if (platform.os === 'android' && host.available()) {
    void host.call('editor.keepKeyboard', { enabled: true, customMenu: section === 'writing' }).catch(() => {});
    cleanup(() => { void host.call('editor.keepKeyboard', { enabled: false }).catch(() => {}); });
  }
  const commentPopup = signal<{ id: string; point: { x: number; y: number } } | null>(null);
  let pendingComment: { id: string; point: { x: number; y: number } } | null = null;
  const closeComment = () => { pendingComment = null; commentPopup.set(null); };
  const commentSide = (): 'right' | 'left' | 'bottom' => {
    const { width, height } = windowSize(), x = commentPopup()?.point.x ?? width / 2;
    // A short screen leaves little room above/below the text. Use its wider side,
    // keeping the tapped line and nearby lines available for an outside press.
    return width > height && height < 520 && Math.max(x, width - x) >= 260
      ? (x < width / 2 ? 'right' : 'left') : 'bottom';
  };
  const commentWidth = () => {
    const width = windowSize().width, x = commentPopup()?.point.x ?? width / 2;
    return Math.min(320, commentSide() === 'bottom' ? width - 32 : Math.max(x, width - x) - 32);
  };
  let popupViewport = '';
  effect(() => {
    const { width, height } = windowSize();
    const next = `${width}/${height}`;
    // Layout may republish unchanged metrics when the overlay mounts. Only a real
    // rotation invalidates the stored tap coordinates. Focusing text may open
    // the IME during the same tap; that must not dismiss the new comment.
    if (next !== popupViewport) { popupViewport = next; untracked(closeComment); }
  });
  const shownComment = () => section === 'writing' && workspace().showComments
    ? chapter()?.comments.find((comment) => comment.id === commentPopup()?.id) : undefined;
  const editor = createRichEditor({
    extensions: [StarterKit.configure({ image: false, richImage: false, link: false, richLink: false }), Formatting, Annotation],
    plugins: [new RichEditorPlugin('novel-search')],
    doc: clone(doc()),
  });
  current = editor;
  let countSelection = selectionWordCounter(editor.getJSON() as RichNode);
  const updateSelectionCount = () => {
    const selection = editor.selection;
    editorSelectionCount.set(section !== 'writing' ? 0 : selection.type === 'all'
      ? countSelection(0, Infinity) : countSelection(selection.anchor ?? 0, selection.head ?? 0));
  };
  const prepareComment = (point: { x: number; y: number }, origin: { x: number; y: number }) => {
    pendingComment = null;
    if (section !== 'writing' || !workspace().showComments || editor.composing) return;
    const local = { x: point.x - origin.x, y: point.y - origin.y };
    const position = editor.posAtCoords(local);
    if (position === null) return;
    const id = annotationAtPoint(editor.getJSON() as RichNode, position, local,
      (pos) => editor.coordsAtPos(pos) as { x: number; y: number; width: number; height: number } | null);
    if (id && chapter()?.comments.some((comment) => comment.id === id)) pendingComment = { id, point };
  };
  const showComment = () => {
    const candidate = pendingComment; pendingComment = null;
    commentPopup.set(section === 'writing' && workspace().showComments && !editor.composing ? candidate : null);
  };
  const refreshDecorations = () => {
    const steps = decorationSteps(editor.getJSON() as RichNode);
    if (steps.length) editor.dispatch({ steps, meta: { addToHistory: false } });
  };
  let previousDocument = editor.getJSON() as RichNode;
  let transactionOrigin = '';
  editor.on('transaction', (event) => { transactionOrigin = (event as { origin?: string }).origin ?? ''; });
  const refreshIndentation = () => {
    if (section !== 'writing' || editor.composing || movingSelection) return;
    const next = editor.getJSON() as RichNode;
    const edits = newParagraphIndentation(previousDocument, next, transactionOrigin);
    previousDocument = next;
    if (!edits.length) return;
    const selection = editor.selection;
    editor.dispatch({ steps: indentationSteps(edits), meta: { addToHistory: false },
      ...(selection.type === 'text' ? { selection: { type: 'text', anchor: mapIndentedPosition(selection.anchor ?? 1, edits), head: mapIndentedPosition(selection.head ?? 1, edits) } } : {}) });
    previousDocument = editor.getJSON() as RichNode;
  };
  refreshDecorations();
  const cursor = untracked(() => workspace().position);
  if (cursor.bookId === bookId && cursor.chapterId === chapterId && cursor.section === section && (section !== 'characters' || cursor.characterId === characterId) && (section !== 'ideas' || cursor.ideaId === ideaId)) {
    try { editor.run(setTextSelection(cursor.anchor, cursor.head)); editor.run(command('scrollIntoView')); }
    catch { editor.run(setTextSelection(1)); }
    dismissResume();
  }
  let last = JSON.stringify(doc());
  let disposed = false;
  let movingSelection = false;
  let viewport!: ScrollRef;
  const manuscriptHeight = signal(320);
  let viewportHeight = 0;
  let viewportBox: Awaited<ReturnType<ScrollRef['measure']>> | undefined;
  let scrollY = 0;
  let dragViewportSelection: { anchor?: number; head?: number } | undefined;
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
      const held = dragViewportSelection && editor.selection.anchor === dragViewportSelection.anchor && editor.selection.head === dragViewportSelection.head;
      if (!selecting() && !held && next !== scrollY) { scrollY = next; viewport.scrollTo({ y: next, animated: false }); }
    } finally {
      adjusting = false;
      if (layoutPending && !disposed) { layoutPending = false; revealCursor(); }
    }
  };
  const revealCursor = () => {
    if (selecting()) return;
    if (layoutTimer) clearTimeout(layoutTimer);
    layoutTimer = setTimeout(() => { layoutTimer = undefined; void adjustViewport(); }, 0);
  };
  const revision = signal(0);
  const save = () => {
    if (disposed || movingSelection || editor.composing) return;
    const value = documentForStorage(editor.getJSON() as RichNode);
    const serialized = JSON.stringify(value);
    const selection = editor.selection;
    if (serialized !== last) {
      last = serialized;
      updateDocument(bookId, section, chapterId, value, { anchor: selection.anchor ?? 1, head: selection.head ?? 1 }, characterId, ideaId);
    }
  };
  editor.on('update', () => { dragViewportSelection = undefined; pendingComment = null; commentPopup.set(null); refreshIndentation(); refreshDecorations(); save(); countSelection = selectionWordCounter(editor.getJSON() as RichNode); updateSelectionCount(); revision.update((value) => value + 1); revealCursor(); });
  const persistSelection = () => {
    const selection = editor.selection;
    if (!movingSelection && !editor.composing && typeof selection.anchor === 'number') saveCursor(bookId, section, chapterId, selection.anchor, selection.head ?? selection.anchor, characterId, ideaId);
  };
  const flushSession = () => { save(); persistSelection(); void flushSave(); };
  flush = flushSession;
  let selectionDragVersion = 0;
  const selectionDrag = (active: boolean) => {
    selectionDragVersion++;
    selecting.set(active);
    if (!active && !disposed) {
      // A reverse selection can drag its anchor while head stays at the start.
      // Keep the viewport at the finger on release instead of jumping to head.
      dragViewportSelection = { anchor: editor.selection.anchor, head: editor.selection.head };
      revision.update((value) => value + 1);
      persistSelection(); revealCursor();
    }
  };
  editor.on('selectionUpdate', () => {
    if (dragViewportSelection && (editor.selection.anchor !== dragViewportSelection.anchor || editor.selection.head !== dragViewportSelection.head)) dragViewportSelection = undefined;
    updateSelectionCount();
    // The handles and count stay live; formatting/menu queries refresh once
    // when the gesture ends rather than repeatedly scanning a growing range.
    if (!selecting()) { revision.update((value) => value + 1); persistSelection(); }
    revealCursor();
  });
  updateSelectionCount();
  let lastDocument = doc();
  effect(() => {
    const value = doc();
    if (value === lastDocument) return;
    lastDocument = value;
    untracked(() => {
      const serialized = JSON.stringify(value);
      if (serialized !== last) { last = serialized; previousDocument = clone(value); editor.setContent(clone(value), 'json'); }
    });
  });
  cleanup(() => { flushSession(); disposed = true; if (layoutTimer) clearTimeout(layoutTimer); if (current === editor) { current = undefined; flush = undefined; editorSelectionCount.set(0); } });
  const refocus = () => { if (platform.os !== 'android' || keyboardFrame().height > 0) editor.focus(); };
  const run = (action: Parameters<Session['run']>[0]) => { editor.run(action); save(); revision.update((n) => n + 1); refocus(); };
  const active = (name: string, attrs?: Record<string, unknown>) => { revision(); return editor.isActive(name, attrs); };
  const aligned = (value: string) => active('paragraph', { textAlign: value }) || active('heading', { textAlign: value });
  const hasSelection = () => { revision(); return !!selectedQuote(); };
  const copy = async () => {
    const selection = selectedQuote();
    if (!selection) return;
    try { await Clipboard.writeText(selection.quote); notify('已复制选中文字。'); }
    catch (error) { notify(`复制失败：${String(error)}`); }
  };
  const cut = async () => {
    const selection = selectedQuote(), version = editor.revision;
    if (!selection || editor.composing) return;
    try {
      await Clipboard.writeText(selection.quote);
      if (disposed || editor.revision !== version || editor.composing) return;
      run({ command: 'deleteSelection' });
      notify('已剪切选中文字。');
    } catch (error) { notify(`剪切失败：${String(error)}`); }
  };
  const paste = async () => {
    const version = editor.revision;
    try {
      const text = await Clipboard.readText();
      if (disposed || editor.composing || editor.revision !== version || !text) return;
      editor.insertContent(text, 'text'); save(); refocus();
    } catch (error) { notify(`粘贴失败：${String(error)}`); }
  };
  const canMoveChapter = (direction: ChapterDirection) => {
    revision();
    if (section !== 'writing') return false;
    const selection = selectedQuote(), index = book().chapters.findIndex(c => c.id === chapterId);
    return !!selection && (direction === 'previous' ? index > 0 : index < book().chapters.length - 1)
      && chapterSelectionEdges(editor.getJSON() as RichNode, selection.anchor, selection.head)[direction];
  };
  const moveChapter = (direction: ChapterDirection) => {
    if (!canMoveChapter(direction) || disposed || movingSelection || editor.composing) return;
    save();
    const selection = selectedQuote()!, original = documentForStorage(editor.getJSON() as RichNode);
    // Use the same schema to compute deletion without adding one half of this
    // two-chapter operation to the current editor's local undo history.
    const scratch = createRichEditor({ extensions: [StarterKit.configure({ image: false, richImage: false, link: false, richLink: false }), Formatting, Annotation], doc: clone(original) });
    try {
      scratch.run(setTextSelection(selection.anchor, selection.head));
      if (!scratch.run({ command: 'deleteSelection' })) return;
      movingSelection = true;
      moveWritingToChapter(bookId, chapterId, direction, original, documentForStorage(scratch.getJSON() as RichNode), selection.anchor, selection.head);
      notify(`已移动到${direction === 'previous' ? '上一章末尾' : '下一章开头'}，移动前正文已存为历史。`);
    } catch (error) { notify(`移动失败：${error instanceof Error ? error.message : String(error)}`); }
    finally { movingSelection = false; scratch.dispose(); }
  };
  const moveSelection = () => {
    if (section !== 'writing' || disposed || movingSelection || editor.composing) return;
    const selection = selectedQuote();
    if (!selection) return;
    save();
    const original = documentForStorage(editor.getJSON() as RichNode);
    const excerpt = selectedDocument(original, selection.anchor, selection.head);
    if (!excerpt) return;
    movingSelection = true;
    let removed = false;
    try {
      removed = editor.run({ command: 'deleteSelection' });
      if (!removed) return;
      const remaining = documentForStorage(editor.getJSON() as RichNode), cursor = editor.selection;
      last = JSON.stringify(remaining);
      const item = moveWritingToIdeas(bookId, chapterId, original, remaining, excerpt,
        { anchor: cursor.anchor ?? 1, head: cursor.head ?? 1 });
      notify(`已移入待定区：${item.title}`);
    } catch (error) {
      if (removed) {
        // Restore exactly, even if history grouped the deletion with recent typing.
        editor.setContent(clone(original), 'json');
        editor.run(setTextSelection(selection.anchor, selection.head));
      }
      last = JSON.stringify(original);
      notify(`移入待定区失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      movingSelection = false;
      revision.update((value) => value + 1);
      refocus();
    }
  };
  const selectDocument = () => {
    const end = (editor.getJSON() as RichNode).content!.reduce((sum, child) => sum + nodeSize(child), 0) - 1;
    run(setTextSelection(1, Math.max(1, end)));
  };
  const scrollSelection = async (point: { x: number; y: number }) => {
    const version = selectionDragVersion;
    const box = viewportBox ?? await viewport.measure();
    if (disposed || !box || !selecting() || version !== selectionDragVersion) return { point, scrolled: false };
    viewportBox = box;
    const top = box.pagePosition.y, bottom = top + box.bounds.size.height;
    const delta = selectionScrollDelta(point.y, top, bottom);
    const next = Math.max(0, Math.min(manuscriptHeight() - viewportHeight, scrollY + delta));
    const scrolled = next !== scrollY;
    if (scrolled) { scrollY = next; viewport.scrollTo({ y: next, animated: false }); }
    return { point: { x: point.x, y: Math.max(top + 4, Math.min(bottom - 4, point.y)) }, scrolled };
  };
  return <View class="flex-1 min-w-0 min-h-0">
    <Scroll testID="format-toolbar" horizontal keyboardShouldPersistTaps="always" class="h-12 shrink-0 border-b border-[#e4e8e0] dark:border-[#354139] bg-[#fafbf7] dark:bg-[#202923]">
    <View class="flex-row items-center gap-1 px-2 py-1">
      <Action label={historySaving() ? '正在保存…' : '存为历史'} id="editor-save-history" disabled={historySaving()} onPress={() => { save(); void saveHistory(); }} />
      <Action label="全选" id="select-all" onPress={selectDocument} />
      <Action label="复制" id="copy-selection" disabled={!hasSelection()} onPress={() => { void copy(); }} />
      <Action label="粘贴" id="paste-at-cursor" onPress={() => { void paste(); }} />
      <If when={section === 'writing'}><Action label="移入待定区" id="move-to-ideas" disabled={!hasSelection()} onPress={moveSelection} /></If>
      <Action label="搜索替换" id="search-replace" active={searchOpen()} onPress={() => searchOpen.update((value) => !value)} />
      <Action label="粗体" id="bold" active={active('bold')} onPress={() => run(toggleMark('bold'))} />
      <Action label="撤销" onPress={() => run(undo())} />
      <Action label="重做" onPress={() => run(redo())} />
      <Action label="正文" onPress={() => run(setBlockType('paragraph'))} />
      <Action label="H2" active={active('heading')} onPress={() => run(setBlockType('heading', { level: 2 }))} />
      <View class="w-px h-5 bg-[#dfe5dd] mx-1" />
      <Action label="斜体" active={active('italic')} onPress={() => run(toggleMark('italic'))} />
      <Action label="下划线" id="underline" active={active('underline')} onPress={() => run(toggleMark('underline'))} />
      <Action label="删除线" id="strike" active={active('strike')} onPress={() => run(toggleMark('strike'))} />
      <View class="w-px h-5 bg-[#dfe5dd] mx-1" />
      <Action label="列表" onPress={() => run(command('toggleBulletList'))} />
      <Action label="编号" onPress={() => run(command('toggleOrderedList'))} />
      <Action label="左对齐" id="align-left" active={aligned('left')} onPress={() => run(command('setTextAlign', 'left'))} />
      <Action label="居中" id="align-center" active={aligned('center')} onPress={() => run(command('setTextAlign', 'center'))} />
      <Action label="右对齐" id="align-right" active={aligned('right')} onPress={() => run(command('setTextAlign', 'right'))} />
    </View></Scroll>
    <If when={searchOpen()}><SearchReplace editor={editor} onChange={save} onClose={() => searchOpen.set(false)} scope={section === 'writing' ? '当前章节正文' : `当前${sections.find((s) => s.id === section)!.label}`}
      onReplaceOthers={section === 'writing' && book().chapters.length > 1 ? (request) => { save(); return replaceOtherChapters(bookId, chapterId, request); } : undefined} /></If>
    <View class="flex-1 min-h-0 p-2 md:p-8 bg-[#f1f3ed] dark:bg-[#171f1a]">
      <View class="flex-1 min-h-0 w-full max-w-[880px] self-center bg-white dark:bg-[#222b25] rounded-xl border border-[#e7ebe3] dark:border-[#354139] overflow-hidden">
        <If when={windowSize().width >= 820}><View class="px-6 pt-5 pb-3 md:px-12">
          <Text class="text-xs text-[#8f9b91] tracking-widest">{section === 'writing' ? 'MANUSCRIPT / 正文' : 'STORY NOTES / 创作笔记'}</Text>
          <Text testID="manuscript-title" class="text-2xl font-semibold text-[#293a30] dark:text-[#e0e9e1] mt-3">{section === 'writing' ? (chapter() ? chapterLabel(book(), chapter()) : '') : section === 'characters' ? character().name : section === 'ideas' ? idea().title : sections.find((s) => s.id === section)!.label}</Text>
          <Text class="text-xs text-[#a0a99f] mt-3">{section === 'writing' ? '章节标题随目录自动更新 · 在下方开始写作' : sections.find((s) => s.id === section)!.hint}</Text>
        </View></If>
        <Scroll ref={viewport} testID="manuscript-scroll" class="flex-1 min-h-0" keyboardShouldPersistTaps="always" keyboardDismissMode="none" scrollable={!selecting()}
          onLayout={({ bounds }) => { viewportHeight = bounds.size.height; viewportBox = undefined; revealCursor(); }} onScroll={({ offset }) => { scrollY = offset.y; commentPopup.set(null); }}>
        <TouchSelection editor={editor} height={manuscriptHeight()} onSelectionDrag={selectionDrag} onDragPoint={scrollSelection} onTapStart={prepareComment} onTap={showComment}><RichEditor testID="manuscript" editor={editor} style={{ height: manuscriptHeight() }} placeholder="在这里开始写作…" onLayout={revealCursor}
          bubbleMenuPlacement={platform.os === 'android' ? 'bottom' : 'top'} bubbleMenuOffset={platform.os === 'android' ? 48 : 8}
          bubbleMenu={section === 'writing' && !selecting() && hasSelection() ? <View testID="writing-selection-menu" role="toolbar" accessibilityLabel="正文选区操作"
            class="flex-row flex-wrap items-center rounded-lg border border-[#dfe5dd] dark:border-[#415044] bg-white dark:bg-[#222b25] p-1" style={{ maxWidth: Math.max(200, windowSize().width - 24) }}>
            <Action label="复制" id="selection-copy" onPress={() => { void copy(); }} />
            <Action label="剪切" id="selection-cut" onPress={() => { void cut(); }} />
            <Action label="粘贴" id="selection-paste" onPress={() => { void paste(); }} />
            <Action label="全选" id="selection-all" onPress={selectDocument} />
            <If when={section === 'writing'}><Action label="移入待定区" id="selection-move-to-ideas" onPress={moveSelection} /></If>
            <If when={canMoveChapter('previous')}><Action label="移动到上一章" id="selection-move-previous" onPress={() => moveChapter('previous')} /></If>
            <If when={canMoveChapter('next')}><Action label="移动到下一章" id="selection-move-next" onPress={() => moveChapter('next')} /></If>
          </View> : undefined}
          styles={{ marks: { 'underline[novelStrike=true]': { textDecorationLine: 'underline line-through' } } }}
          classes={{ content: 'px-4 pt-3 pb-12 md:px-12 text-base text-[#35443a] dark:text-[#d6e1d8]',
            nodes: { paragraph: 'mb-4 leading-8', heading: 'text-xl font-semibold mt-4 mb-4', bulletList: 'pl-6', orderedList: 'pl-6', blockquote: 'pl-4 text-[#708576]',
              'paragraph[textAlign=left]': 'text-left', 'heading[textAlign=left]': 'text-left',
              'paragraph[textAlign=center]': 'text-center', 'heading[textAlign=center]': 'text-center',
              'paragraph[textAlign=right]': 'text-right', 'heading[textAlign=right]': 'text-right',
              'paragraph[textAlign=justify]': 'text-justify', 'heading[textAlign=justify]': 'text-justify' },
            marks: { bold: 'font-bold', italic: 'italic', underline: 'underline', strike: 'line-through', annotation: workspace().showComments ? 'bg-[#fff0bd] dark:bg-[#665930]' : '' },
            caret: 'bg-[#375d4c]', selection: 'bg-[#a8cfb5]' }} /></TouchSelection></Scroll>
      </View>
    </View>
    <If when={shownComment()}><Overlay anchor={commentPopup()!.point} placement={commentSide()} offset={12} margin={16}
      onPressOutside={closeComment} onCancel={closeComment}>
      <View testID="annotation-popup" role="dialog" accessibilityLabel="正文批注" class="rounded-xl border border-[#d9c88f] bg-[#fff9e8] dark:bg-[#393827] p-4 gap-2"
        style={{ width: commentWidth(), maxHeight: Math.max(96, Math.min(windowSize().height * 0.5, windowSize().height - keyboardFrame().height - 32)) }}>
        <View class="flex-row shrink-0 items-center justify-between"><Text class="text-xs font-semibold text-[#8b773c] dark:text-[#d8c68c]">正文批注</Text><Action id="close-annotation" label="关闭批注" onPress={closeComment} /></View>
        <Scroll testID="annotation-popup-scroll" class="shrink min-h-0" keyboardShouldPersistTaps="always"><View class="gap-2"><Text class="text-xs text-[#978654] dark:text-[#cabb8b]">{shownComment()?.quote}</Text>
          <Text testID="annotation-popup-text" class="text-sm leading-6 text-[#665630] dark:text-[#eee0b5]">{shownComment()?.text}</Text></View></Scroll>
      </View>
    </Overlay></If>
  </View>;
}
