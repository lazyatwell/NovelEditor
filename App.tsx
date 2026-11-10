import { mount, View, Text } from 'nsh';
import { WorkspacePage } from './pages/Workspace.tsx';
import { Action } from './components/ui.tsx';
import { initialize, isReady, loadingError, rawData, notify } from './store.ts';
import { saveFile } from './lib/files.ts';

function App() {
  void initialize();
  return <View class="flex-1">
    <If when={isReady()}><WorkspacePage /></If>
    <If when={!isReady()}><View class="flex-1 items-center justify-center p-8 bg-[#f4f6ef] gap-5"><Text class="text-2xl text-[#375d4c]">拾墨 · Novel Editor</Text><Text class="text-sm text-[#7d8c76]">{loadingError() || '正在打开你的书架…'}</Text><If when={loadingError()}><Action label="下载原始数据" onPress={() => { void rawData().then((text) => saveFile('novel-editor-recovery.txt', text, 'text/plain')).catch((e) => notify(String(e))); }} /></If></View></If>
  </View>;
}
mount(App);
