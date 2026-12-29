import { Scroll, Text, View, signal, type ScrollRef } from 'nsh';
import { NavPage } from 'nsh/base';
import { Action, Spinner } from '../components/ui.tsx';
import type { ManualConflict } from '../lib/account-controller.ts';
import type { BlockChoice } from '../lib/sync-conflicts.ts';

const labels: Record<BlockChoice, string> = { local: '使用本地', cloud: '使用云端', both: '全部保留' };

function Version(props: { side: 'local' | 'cloud'; text: string }) {
  return (
    <View class={props.side === 'local'
      ? 'rounded-lg p-4 gap-2 bg-conflict-local'
      : 'rounded-lg p-4 gap-2 bg-conflict-cloud'}>
      <Text class={props.side === 'local'
        ? 'text-sm font-semibold text-conflict-local-foreground'
        : 'text-sm font-semibold text-conflict-cloud-foreground'}>
        {props.side === 'local' ? '本地' : '云端'}
      </Text>
      <Text class="text-base leading-7 text-foreground">{props.text}</Text>
    </View>
  );
}

export function ManualConflictPage(props: { plan: ManualConflict; onBack: () => void }) {
  const index = signal(0), choices = signal<(BlockChoice | undefined)[]>([]);
  const working = signal(false), error = signal('');
  const total = () => props.plan.blocks.length;
  const block = () => props.plan.blocks[index()];
  const choice = () => choices()[index()];
  const selection = () => {
    const value = choice();
    return value ? '已选「' + labels[value] + '」' : '待选择';
  };
  const count = () => choices().filter(Boolean).length;
  const complete = () => count() === total();
  let viewport!: ScrollRef;
  const go = (i: number) => {
    index.set(i);
    viewport.scrollTo({ y: 0, animated: false });
  };
  const select = (value: BlockChoice) => {
    if (working()) return;
    const next = choices().slice();
    next[index()] = value;
    choices.set(next);
    const pending = props.plan.blocks.findIndex((_, i) => !next[i]);
    if (pending >= 0) go(pending);
  };
  const submit = async () => {
    if (!complete() || working()) return;
    working.set(true);
    error.set('');
    try {
      await props.plan.submit(choices());
      props.onBack();
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
      working.set(false);
    }
  };
  return (
    <NavPage headerVisible={false} popOnBack={!working()}>
      <View class="flex-1 min-h-0 bg-background" style={{
        paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)',
        paddingLeft: 'env(safe-area-inset-left)', paddingRight: 'env(safe-area-inset-right)',
      }}>
        <View class="shrink-0 border-b border-border">
          <View class="w-full max-w-[760px] self-center flex-row items-center gap-3 px-3 py-1">
            <Action touchTarget label="取消" onPress={props.onBack} disabled={working()} />
            <Text class="flex-1 text-lg font-semibold text-foreground">手动解决冲突</Text>
            <Text testID="conflict-progress" class="text-sm text-muted-foreground">
              {total() ? '已处理 ' + count() + ' / ' + total() : '待确认'}
            </Text>
          </View>
        </View>
        <Scroll ref={viewport} class="flex-1 min-h-0">
          <View class="w-full max-w-[760px] self-center gap-3 p-4">
            <If when={block()}>
              {(current) => (
                <View class="gap-3" android={{ accessibilityLiveRegion: 'polite' }}>
                  <Text class="text-sm text-muted-foreground">{'冲突块 ' + (index() + 1) + ' / ' + total() + ' · ' + selection()}</Text>
                  <Text class="text-base font-semibold text-foreground">{current().title}</Text>
                  <Version side="local" text={current().local} />
                  <Version side="cloud" text={current().cloud} />
                  <Text class="text-sm text-muted-foreground">{'选择「全部保留」时，' + current().keep + '。'}</Text>
                </View>
              )}
            </If>
            <If when={!total()}>
              <Text class="text-base text-foreground">两端改动没有重叠，可以直接上传合并稿。</Text>
            </If>
          </View>
        </Scroll>
        <View class="shrink-0 border-t border-border bg-card">
          <View class="w-full max-w-[760px] self-center gap-1 p-2">
            <If when={!!error()}><Text class="text-sm text-destructive">{error()}</Text></If>
            <If when={total() > 0}>
              <View class="flex-row flex-wrap justify-center gap-1">
                <Action touchTarget label={labels.local} disabled={working()} active={choice() === 'local'} onPress={() => select('local')} />
                <Action touchTarget label={labels.cloud} disabled={working()} active={choice() === 'cloud'} onPress={() => select('cloud')} />
                <Action touchTarget label={labels.both} disabled={working()} active={choice() === 'both'} onPress={() => select('both')} />
              </View>
            </If>
            <View class="flex-row flex-wrap items-center justify-center gap-1">
              <If when={total() > 1}>
                <Action touchTarget label="上一块" disabled={working() || index() === 0} onPress={() => go(index() - 1)} />
                <Action touchTarget label="下一块" disabled={working() || index() + 1 >= total()} onPress={() => go(index() + 1)} />
              </If>
              <If when={working()}><Spinner id="conflict-spinner" /></If>
              <Action touchTarget primary label={working() ? '正在上传' : '上传并完成同步'}
                disabled={working() || !complete()} onPress={() => void submit()} />
            </View>
          </View>
        </View>
      </View>
    </NavPage>
  );
}
