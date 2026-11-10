import { View, Text, signal, computed, effect, cleanup } from 'nsh';
import { command, setTextSelection } from 'nsh/base';
import type { createRichEditor } from 'nsh/base';
import { Action, Field } from './ui.tsx';
import { findMatches, replacementSteps } from '../lib/search.ts';
import type { RichNode } from '../lib/model.ts';

export function SearchReplace(props: {
  editor: ReturnType<typeof createRichEditor>;
  onChange: () => void;
  onClose: () => void;
  scope: string;
}) {
  const editor = props.editor;
  const query = signal('');
  const replacement = signal('');
  const caseSensitive = signal(false);
  const revision = signal(0);
  const selected = signal(0);
  const message = signal('');
  const matches = computed(() => {
    revision();
    return findMatches(editor.getJSON() as RichNode, query(), caseSensitive());
  });
  const index = () => matches().length ? Math.min(selected(), matches().length - 1) : -1;
  editor.on('update', () => revision.update((n) => n + 1));
  effect(() => {
    const active = index();
    editor.setDecorations('novel-search', matches().map((match, i) => ({
      from: match.from, to: match.to, kind: 'inline',
      attrs: { class: i === active ? 'bg-[#f6c56c] dark:bg-[#806020]' : 'bg-[#fff0bd] dark:bg-[#504824]' },
    })));
  });
  cleanup(() => editor.setDecorations('novel-search', []));
  const locate = (next: number) => {
    const count = matches().length;
    if (!count) return;
    selected.set((next + count) % count);
    const match = matches()[index()]!;
    editor.run(setTextSelection(match.from, match.to));
    editor.run(command('scrollIntoView'));
  };
  const replace = (all: boolean) => {
    const found = matches();
    if (!found.length || editor.composing) return;
    const targets = all ? found : [found[index()]!];
    const nextPosition = targets[0]!.from + replacement().length;
    try {
      editor.dispatch({ steps: replacementSteps(targets, replacement()), meta: { 'closeHistory$': true } });
      // Keep subsequent typing out of this undo event, too.
      editor.dispatch({ steps: [], meta: { 'closeHistory$': true } });
      props.onChange();
      revision.update((n) => n + 1);
      const next = all ? 0 : matches().findIndex((match) => match.from >= nextPosition);
      selected.set(Math.max(0, next));
      message.set(`已替换 ${targets.length} 处，可使用工具栏撤销。`);
      if (matches().length) locate(selected());
    } catch (error) {
      message.set(error instanceof Error ? error.message : String(error));
    }
  };
  return <View class="border-b border-[#dde4da] dark:border-[#354139] bg-[#f0f5ea] dark:bg-[#27362b] px-4 py-3 gap-2">
    <View class="flex-row items-center justify-between gap-2">
      <Text class="text-xs text-[#6c8061] dark:text-[#becfb4]">搜索范围：{props.scope}</Text>
      <Action label="关闭搜索" id="close-search" onPress={props.onClose} />
    </View>
    <View class="flex-row flex-wrap items-center gap-2">
      <View class="flex-1 min-w-[140px]"><Field id="find-text" value={query()} placeholder="查找文字" onChange={(value) => { query.set(value); selected.set(0); message.set(''); }} /></View>
      <Text testID="search-count" class="text-xs text-[#6c8061] dark:text-[#becfb4]">{query() ? `${index() + 1} / ${matches().length} 处` : '输入查找内容'}</Text>
      <Action label="上一处" id="find-previous" disabled={!matches().length} onPress={() => locate(index() - 1)} />
      <Action label="下一处" id="find-next" disabled={!matches().length} onPress={() => locate(index() + 1)} />
      <Action label="区分大小写" id="match-case" active={caseSensitive()} onPress={() => { caseSensitive.update((value) => !value); selected.set(0); message.set(''); }} />
    </View>
    <View class="flex-row flex-wrap items-center gap-2">
      <View class="flex-1 min-w-[140px]"><Field id="replace-text" value={replacement()} placeholder="替换为（留空则删除匹配文字）" onChange={(value) => { replacement.set(value); message.set(''); }} /></View>
      <Action label="替换此处" id="replace-one" disabled={!matches().length} onPress={() => replace(false)} />
      <Action label="全部替换" id="replace-all" disabled={!matches().length} onPress={() => replace(true)} />
    </View>
    <If when={query() && !matches().length && !message()}><Text class="text-xs text-[#8b967d]">没有找到匹配文字</Text></If>
    <If when={message()}><Text testID="replace-status" class="text-xs text-[#6c8061] dark:text-[#becfb4]">{message()}</Text></If>
  </View>;
}
