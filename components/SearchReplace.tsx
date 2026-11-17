import { View, Text, signal, computed, effect, cleanup } from 'nsh';
import { command, setTextSelection, Dialog } from 'nsh/base';
import type { createRichEditor } from 'nsh/base';
import { Action, Field } from './ui.tsx';
import { findMatches, replacementSteps, type ReplacementRequest } from '../lib/search.ts';
import type { RichNode } from '../lib/model.ts';

export function SearchReplace(props: {
  editor: ReturnType<typeof createRichEditor>;
  onChange: () => void;
  onClose: () => void;
  scope: string;
  onReplaceOthers?: (request: ReplacementRequest) => { count: number; chapters: number };
}) {
  const editor = props.editor;
  const query = signal('');
  const replacement = signal('');
  const caseSensitive = signal(false);
  const revision = signal(0);
  const selected = signal(0);
  const message = signal('');
  const pending = signal<ReplacementRequest | null>(null);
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
    if ((!found.length && !(all && props.onReplaceOthers && query())) || editor.composing) return;
    const request = { query: query(), replacement: replacement(), caseSensitive: caseSensitive() };
    const targets = all ? found : [found[index()]!];
    const nextPosition = (targets[0]?.from ?? 1) + request.replacement.length;
    try {
      const steps = replacementSteps(targets, request.replacement);
      if (steps.length) editor.dispatch({ steps, meta: { 'closeHistory$': true } });
      // Keep subsequent typing out of this undo event, too.
      editor.dispatch({ steps: [], meta: { 'closeHistory$': true } });
      props.onChange();
      revision.update((n) => n + 1);
      const next = all ? 0 : matches().findIndex((match) => match.from >= nextPosition);
      selected.set(Math.max(0, next));
      message.set(`已替换 ${targets.length} 处，可使用工具栏撤销。`);
      if (matches().length) locate(selected());
      if (props.onReplaceOthers && (all || !matches().length)) pending.set(request);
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
      <Action label="全部替换" id="replace-all" disabled={!matches().length && !(props.onReplaceOthers && query())} onPress={() => replace(true)} />
    </View>
    <If when={query() && !matches().length && !message()}><Text class="text-xs text-[#8b967d]">没有找到匹配文字</Text></If>
    <If when={message()}><Text testID="replace-status" class="text-xs text-[#6c8061] dark:text-[#becfb4]">{message()}</Text></If>
    <If when={pending()}><Dialog testID="replace-book-dialog" accessibilityLabel="全本搜索替换" animation="none"
      onOpenChange={({ open }) => { if (!open) pending.set(null); }} class="flex-1 items-center justify-center p-5">
      <View class="w-full max-w-[420px] rounded-xl bg-[#fcfdf9] dark:bg-[#222b25] p-5 gap-4">
        <Text class="text-base font-semibold text-[#344a38] dark:text-[#d1e1d0]">是否对其他章节进行搜索替换</Text>
        <Text class="text-sm leading-6 text-[#7b8974]">沿用本次查找文字、替换内容和大小写设置，替换本作品其他章节的全部匹配。替换前自动保留正文历史。</Text>
        <View class="flex-row justify-end gap-3"><Action id="replace-book-no" label="否" onPress={() => pending.set(null)} />
          <Action id="replace-book-yes" label="是" primary onPress={() => {
            const request = pending(); if (!request || !props.onReplaceOthers) return;
            try {
              const result = props.onReplaceOthers(request);
              pending.set(null);
              message.set(result.count ? `其他 ${result.chapters} 章已替换 ${result.count} 处，替换前正文已存为历史。` : '其他章节没有匹配文字。');
            } catch (error) { pending.set(null); message.set(error instanceof Error ? error.message : String(error)); }
          }} />
        </View>
      </View>
    </Dialog></If>
  </View>;
}
