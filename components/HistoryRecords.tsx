import { View, Text, signal } from 'nsh';
import { Action, Label, Rule } from './ui.tsx';
import * as store from '../store.ts';
import { chapterLabel, createBook, plainText } from '../lib/model.ts';
import type { Snapshot, Book } from '../lib/model.ts';
import { exportHTML, safeFilename } from '../lib/export.ts';
import { saveFile } from '../lib/files.ts';

export function HistoryRecords(props: {
  includeComments: boolean;
  attempt: (action: () => Promise<void>) => Promise<void>;
  onRestore: () => void;
}) {
  const preview = signal('');
  const download = async (book: Book, history: Snapshot) => {
    const path = await saveFile(`${safeFilename(book.title)}-历史正文.html`, exportHTML(book, 'writing', props.includeComments, history), 'text/html;charset=utf-8');
    if (path !== null) store.notify(`文档已导出：${path}`);
  };
  const restore = (action: () => void) => { void props.attempt(async () => { action(); props.onRestore(); }); };
  return <View class="gap-4">
    <Text testID="history-retention" class="text-sm text-muted-foreground">每本作品仅保留最近 10 条正文历史，手动保存和自动备份合并计算；「已删除作品」区另保留最近 10 条。超出后自动移除最早记录，重要版本请及时下载到本地留存。</Text>
    <Text class="text-sm text-muted-foreground">每份记录保存整本正文的格式、章节、备注和批注。</Text>
    <If when={store.activeBook()}>
      <Label text={`当前作品：${store.activeBook()?.title}`} />
      <If when={!store.activeBook()?.snapshots.length}><Text class="text-sm text-muted-foreground">当前作品还没有历史记录，点击「存为历史」可保留版本。</Text></If>
      <Each of={store.activeBook()?.snapshots ?? []} key={(item) => item.id}>{(item) => <View class="rounded-lg border border-border p-3 gap-2">
        <Text class="text-sm text-foreground">{item().label}</Text>
        <Text class="text-xs text-muted-foreground">{new Date(item().createdAt).toLocaleString()} · {item().chapters.length} 章</Text>
        <View class="flex-row flex-wrap">
          <Action label="预览" onPress={() => preview.set(preview() === item().id ? '' : item().id)} />
          <Action label="下载" onPress={() => { void props.attempt(() => download(store.activeBook(), item())); }} />
          <Action id={`restore-history-${item().id}`} label="恢复此版本" onPress={() => restore(() => store.restoreHistory(item().id))} />
        </View>
        <If when={preview() === item().id}><HistoryPreview history={item()} /></If>
      </View>}</Each>
    </If>
    <Rule /><Label text="已删除作品" />
    <If when={!store.workspace().deletedBooks.length}><Text class="text-sm text-muted-foreground">暂无已删除作品的正文记录。</Text></If>
    <Each of={store.workspace().deletedBooks} key={(item) => item.id}>{(item) => <View testID={`archived-book-${item().id}`} class="rounded-lg border border-border p-3 gap-2">
      <Text class="text-base font-semibold text-foreground">{item().bookTitle}</Text>
      <Text class="text-xs text-muted-foreground">{item().label} · {new Date(item().createdAt).toLocaleString()} · {item().chapters.length} 章</Text>
      <View class="flex-row flex-wrap">
        <Action id={`preview-archive-${item().id}`} label="预览正文" onPress={() => preview.set(preview() === item().id ? '' : item().id)} />
        <Action id={`download-archive-${item().id}`} label="下载正文" onPress={() => { void props.attempt(() => download(createBook(item().bookTitle), item())); }} />
        <Action id={`restore-archive-${item().id}`} label="恢复为新作品" onPress={() => restore(() => store.restoreDeletedBook(item().id))} />
      </View>
      <If when={preview() === item().id}><HistoryPreview history={item()} /></If>
    </View>}</Each>
  </View>;
}

function HistoryPreview(props: { history: Snapshot }) {
  return <View class="gap-2"><Each of={props.history.chapters}>{(chapter) => <View class="gap-2 py-2">
    <Text class="font-semibold text-sm text-muted-foreground">{chapterLabel(props.history, chapter())}</Text>
    <Text class="text-sm text-muted-foreground">{plainText(chapter().doc) || '（空章节）'}</Text>
  </View>}</Each></View>;
}
