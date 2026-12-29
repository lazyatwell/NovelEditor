import { Scroll, Text, View, cleanup, keyboardFrame, signal } from 'nsh';
import { Action, Field, Label, PasswordField, Rule, Spinner } from '../components/ui.tsx';
import { account } from '../store.ts';
import { saveFile } from '../lib/files.ts';
import type { ManualConflict } from '../lib/account-controller.ts';

export function AccountPage(props: { onBack: () => void; onManual: (plan: ManualConflict) => void }) {
  const mode = signal<'login' | 'register'>('login'),
    resetting = signal(false),
    visible = signal(false);
  const name = signal(account.username()),
    password = signal(''),
    code = signal(''),
    newPassword = signal(''),
    resetCode = signal(''),
    resetVisible = signal(false),
    error = signal(''),
    working = signal(false);
  const choosing = signal(false),
    selected = signal<string[]>([]),
    archives = signal(false),
    confirm = signal<{ id: string; version: 'cloud' | 'local' } | null>(null);
  const blocked = () => working() || account.expired() || account.syncing();
  let onScreen = true;
  cleanup(() => { onScreen = false; });
  const act = async (work: () => Promise<unknown>) => {
    if (working()) return;
    working.set(true);
    error.set('');
    try {
      await work();
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
    } finally {
      working.set(false);
    }
  };
  const pick = (key: string) =>
    selected.set(selected().includes(key) ? selected().filter((x) => x !== key) : [...selected(), key]);
  const change = (m: 'login' | 'register') => {
    mode.set(m);
    code.set('');
    password.set('');
    visible.set(false);
    resetting.set(false);
    newPassword.set('');
    resetCode.set('');
    resetVisible.set(false);
    error.set('');
  };
  const submit = () =>
    void act(async () => {
      const action = mode();
      await account.authenticate(action, name(), password(), code());
      password.set('');
      code.set('');
      visible.set(false);
      if (action === 'login' && onScreen) props.onBack();
    });
  return (
    <View class="flex-1 min-h-0 bg-background" style={{
      paddingTop: 'env(safe-area-inset-top)',
      paddingLeft: 'env(safe-area-inset-left)',
      paddingRight: 'env(safe-area-inset-right)',
      paddingBottom: keyboardFrame().height > 0 ? 'env(keyboard-inset-height)' : 'env(safe-area-inset-bottom)',
    }}>
      <View class="shrink-0 flex-row items-center gap-3 border-b border-border px-4 py-3">
        <Action id="account-back" label="返回书架" onPress={props.onBack} disabled={working()} />
        <Text class="text-lg font-semibold text-foreground">账号与同步</Text>
      </View>
      <Scroll class="flex-1" keyboardShouldPersistTaps="always">
        <View class="w-full max-w-[600px] self-center px-5 py-6 gap-4">
          <View class="flex-row items-center gap-2" android={{ accessibilityLiveRegion: 'polite' }} accessibilityState={{ busy: account.syncing() }}>
            <If when={account.syncing()}><Spinner id="sync-spinner" /></If>
            <Text testID="sync-status" class="flex-1 text-sm text-muted-foreground">
              {account.syncing() ? '正在同步' : account.status()}
            </Text>
          </View>
          <If when={!account.username() || account.expired()}>
            <View class="flex-row flex-wrap gap-1">
              <Action label="登录" active={mode() === 'login'} onPress={() => change('login')} />
              <Action label="邀请码开户" active={mode() === 'register'} onPress={() => change('register')} />
            </View>
            <Field
              id="account-name"
              maxLength={50}
              placeholder="用户名"
              value={name()}
              onChange={(v) => name.set(v)}
            />
            <PasswordField
              id="account-password"
              visible={visible()}
              toggle={() => visible.set(!visible())}
              placeholder={mode() === 'login' ? '密码' : '密码（至少 10 字节）'}
              value={password()}
              onChange={(v) => password.set(v)}
            />
            <If when={mode() !== 'login'}>
              <Field
                id="account-code"
                masked
                maxLength={50}
                placeholder="一次性邀请码"
                value={code()}
                onChange={(v) => code.set(v)}
              />
            </If>
            <Action
              id="account-submit"
              primary
              label={working() ? '处理中…' : mode() === 'register' ? '创建账号' : '登录账号'}
              disabled={working() || !name().trim() || !password() || (mode() !== 'login' && !code().trim())}
              onPress={submit}
            />
          </If>
          <If when={!!account.username()}>
            <Text class="text-xl font-semibold text-foreground">{account.username()}</Text>
            <If when={!account.expired()}>
              <Action
                id="account-reset"
                label={resetting() ? '取消重设' : '重设密码'}
                disabled={working()}
                onPress={() => {
                  const next = !resetting();
                  change('login');
                  resetting.set(next);
                }}
              />
              <If when={resetting()}>
                <PasswordField
                  id="reset-password"
                  placeholder="新密码（至少 10 字节）"
                  visible={resetVisible()}
                  toggle={() => resetVisible.set(!resetVisible())}
                  value={newPassword()}
                  onChange={(v) => newPassword.set(v)}
                />
                <Field
                  id="reset-code"
                  masked
                  maxLength={50}
                  placeholder="一次性重置码"
                  value={resetCode()}
                  onChange={(v) => resetCode.set(v)}
                />
                <Action
                  id="reset-submit"
                  primary
                  label="确认重设密码"
                  disabled={working() || !newPassword() || !resetCode().trim()}
                  onPress={() =>
                    void act(async () => {
                      await account.resetPassword(newPassword(), resetCode());
                      change('login');
                    })
                  }
                />
              </If>
            </If>
            <View class="flex-row flex-wrap gap-2">
              <Action
                id="sync-now"
                primary
                label="同步云端"
                disabled={blocked() || (!!account.conflicts().length && !account.confirming())}
                onPress={() => void act(account.synchronize)}
              />
              <Action
                id="bind-guest"
                label="选择本机作品"
                disabled={working()}
                onPress={() =>
                  void act(async () => {
                    await account.loadGuest();
                    choosing.set(true);
                    selected.set([]);
                    archives.set(false);
                  })
                }
              />
            </View>
            <If when={choosing()}>
              <Rule />
              <Label text="选择加入账号的本机作品" />
              <Each of={account.guestBooks()} key={(b) => b.id}>
                {(b) => (
                  <Action
                    label={(selected().includes(b().id) ? '已选 · ' : '') + b().title}
                    active={selected().includes(b().id)}
                    onPress={() => pick(b().id)}
                  />
                )}
              </Each>
              <If when={account.guestArchives() > 0}>
                <Action
                  label={'已删除作品历史（' + account.guestArchives() + '）'}
                  active={archives()}
                  onPress={() => archives.set(!archives())}
                />
              </If>
              <If when={!account.guestBooks().length && !account.guestArchives()}>
                <Label text="本机没有待加入的作品" />
              </If>
              <View class="flex-row gap-2">
                <Action
                  id="bind-confirm"
                  primary
                  label="加入所选内容"
                  disabled={working() || (!selected().length && !archives())}
                  onPress={() =>
                    void act(async () => {
                      await account.adopt(selected(), archives());
                      choosing.set(false);
                    })
                  }
                />
                <Action label="收起" onPress={() => choosing.set(false)} />
              </View>
            </If>
            <If when={account.confirming()}>
              <Text class="text-sm text-foreground">冲突已处理，等待云端确认。若上传失败，可点「同步云端」重试。</Text>
            </If>
            <If when={account.conflicts().length > 0 && !account.confirming()}>
              <Rule />
              <Text class="text-lg font-semibold text-foreground">解决同步冲突</Text>
              <Each of={account.conflicts()} key={(c) => c.id}>
                {(c) => (
                  <View class="gap-2 rounded-xl border border-border bg-card p-3">
                    <Text class="text-sm text-muted-foreground">{new Date(c().when).toLocaleString()} · 自动同步已暂停</Text>
                    <If when={confirm()?.id !== c().id}>
                      <View class="flex-row flex-wrap gap-1">
                        <Action touchTarget label="采用云端版" disabled={blocked()}
                          onPress={() => confirm.set({ id: c().id, version: 'cloud' })} />
                        <Action touchTarget label="采用本地版" disabled={blocked()}
                          onPress={() => confirm.set({ id: c().id, version: 'local' })} />
                      </View>
                      <Action touchTarget primary label="手动解决冲突" disabled={blocked()}
                        onPress={() => void act(async () => props.onManual(account.manualConflict(c().id)))} />
                    </If>
                    <If when={confirm()?.id === c().id}>
                      <Text class="text-sm text-foreground leading-6">
                        {confirm()?.version === 'cloud'
                          ? '将用最新云端书架替换本地书架，丢弃尚未上传的本地改动。'
                          : '将上传本地改动，覆盖云端的冲突内容。若书架或目录冲突，云端独有的条目可能被移除。'}
                      </Text>
                      <View class="flex-row flex-wrap gap-1">
                        <Action touchTarget primary label={confirm()?.version === 'cloud' ? '确认采用云端版' : '确认采用本地版'}
                          disabled={blocked()} onPress={() => void act(async () => {
                            const selection = confirm();
                            if (selection) await account.resolveConflict(selection.id, selection.version);
                            confirm.set(null);
                          })} />
                        <Action touchTarget label="取消" disabled={working()} onPress={() => confirm.set(null)} />
                      </View>
                    </If>
                    <View class="items-start">
                      <Action touchTarget label="下载本机冲突稿" disabled={working()}
                        onPress={() => void act(() => saveFile('拾墨-本机冲突稿.json',
                          account.conflictBackup(c()), 'application/json'))} />
                    </View>
                  </View>
                )}
              </Each>
            </If>
            <If when={account.bookmarks().length > 0}>
              <Rule />
              <Label text="从其他设备继续" />
              <Each of={account.bookmarks()}>
                {(p) => (
                  <Action
                    label={p().label + ' · 继续写作'}
                    onPress={() =>
                      void act(async () => {
                        await account.jump(p());
                        props.onBack();
                      })
                    }
                  />
                )}
              </Each>
            </If>
            <Rule />
            <Action
              id="account-devices"
              label="查看登录设备"
              disabled={working() || account.expired()}
              onPress={() => void act(account.listDevices)}
            />
            <Each of={account.devices()} key={(d) => d.id}>
              {(d) => (
                <View class="flex-row items-center justify-between">
                  <Text class="text-sm text-foreground">
                    {d().label + (d().current ? ' · 当前设备' : '')}
                  </Text>
                  <If when={!d().current}>
                    <Action label="撤销会话" onPress={() => void act(() => account.revoke(d().id))} />
                  </If>
                </View>
              )}
            </Each>
            <Action
              id="account-logout"
              label="退出账号"
              disabled={working()}
              onPress={() =>
                void act(async () => {
                  await account.logout();
                  choosing.set(false);
                  change('login');
                })
              }
            />
          </If>
          <If when={!!error()}>
            <Text testID="account-error" class="text-sm text-destructive">
              {error()}
            </Text>
          </If>
        </View>
      </Scroll>
    </View>
  );
}
