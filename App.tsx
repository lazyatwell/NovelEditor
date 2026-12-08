import { mount, View, Text, effect, lifecycle, untracked, host, platform, cleanup } from 'nsh';
import { WorkspacePage } from './pages/Workspace.tsx';
import { Action } from './components/ui.tsx';
import { account, initialize, isReady, loadingError, rawData, notify } from './store.ts';
import { saveFile } from './lib/files.ts';
import { scheduleUpdateCheck } from './lib/updates.ts';

function App() {
  void initialize();
  cleanup(scheduleUpdateCheck());
  effect(() => { if (lifecycle() === 'active') untracked(account.wake); });
  if (platform.os === 'web') host.on('account.online', account.wake);
  return <View class="flex-1">
    <If when={isReady()}><WorkspacePage /></If>
    <If when={!isReady()}><View class="flex-1 items-center justify-center p-8 bg-background gap-5"><Text class="text-2xl text-ring">拾墨 · Novel Editor</Text><Text class="text-sm text-muted-foreground">{loadingError() || '正在打开你的书架…'}</Text><If when={loadingError()}><Action id="retry-load" label="重试读取" onPress={() => { void initialize(); }} /><Action label="下载原始数据" onPress={() => { void rawData().then((text) => saveFile('novel-editor-recovery.txt', text, 'text/plain')).catch((e) => notify(String(e))); }} /></If></View></If>
  </View>;
}
mount(App);
