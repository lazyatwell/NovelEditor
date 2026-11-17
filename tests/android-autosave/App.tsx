import { mount, View, Text, signal, effect, untracked, Storage } from 'nsh';
import { WorkspacePage } from '../../pages/Workspace.tsx';
import { Action } from '../../components/ui.tsx';
import { initialize, isReady, workspace, saving, loadingError } from '../../store.ts';
import { initialWorkspace, document, plainText, validateWorkspace } from '../../lib/model.ts';
import { serializeWorkspace, deserializeWorkspace } from '../../lib/workspace-storage.ts';
import { workspaceStorage, configureWorkspaceStorage } from '../../lib/storage.ts';

// This package uses the production UI, real timer and real Java file backend.
// The wrapper only observes IO; it never flushes, changes the clock or edits a draft.
const backend = workspaceStorage();
const disk = signal('尚未读取');
const eventText = signal('准备独立数据');
const boot = Date.now();
function summary(raw: string) {
  const value = validateWorkspace(deserializeWorkspace(raw));
  return { text: plainText(value.books[0]!.chapters[0]!.doc), doc: value.books[0]!.chapters[0]!.doc, position: value.position };
}
function record(event: string, details: Record<string, unknown> = {}) {
  const row = { boot, at: Date.now(), event, ...details };
  console.log(`AUTOSAVE_QA ${JSON.stringify(row)}`);
  eventText.set(`${event} ${new Date(row.at).toISOString().slice(11, 23)}`);
}
async function observeRead(event: string) {
  const raw = await backend.read();
  if (raw === null) throw new Error('独立测试数据缺失');
  const value = summary(raw); disk.set(value.text); record(event, value); return raw;
}
configureWorkspaceStorage({
  read: () => observeRead('DISK_LOAD'),
  write: async raw => {
    const started = Date.now(); record('WRITE_BEGIN', summary(raw));
    await backend.write(raw);
    record('WRITE_OK', { ...summary(raw), durationMs: Date.now() - started });
  },
});
async function prepare() {
  if (await Storage.getItem('autosave.qa.seeded') !== 'yes') {
    const value = initialWorkspace(), book = value.books[0]!;
    book.title = '虚构作品·保存验收'; book.chapters[0]!.title = '不含真实稿件';
    book.chapters[0]!.doc = document('　　独立测试原稿');
    book.chapters[0]!.editableIndent = true;
    value.position.anchor = value.position.head = 9;
    await backend.write(serializeWorkspace(value));
    await Storage.setItem('autosave.qa.seeded', 'yes');
    record('SEED');
  }
  await initialize();
}
function QA() {
  let previous = '';
  effect(() => {
    if (!isReady()) return;
    const value = workspace(), state = saving();
    const current = { text: plainText(value.books[0]!.chapters[0]!.doc), position: value.position, state };
    const key = JSON.stringify(current);
    if (key !== previous) { previous = key; untracked(() => record('LIVE', current)); }
  });
  return <View class="flex-1">
    <Text class="text-xs bg-[#fff1cf] text-[#53472d]">独立保存验收 · 虚构作品</Text>
    <If when={isReady()}><WorkspacePage /></If>
    <If when={!isReady()}><Text>{loadingError() || '正在准备独立测试作品'}</Text></If>
    <View class="bg-[#fff1cf] p-2 gap-1">
      <Action label="QA 只读核对磁盘" onPress={() => { void observeRead('DISK_PROBE').catch(error => record('QA_ERROR', { error: String(error) })); }} />
      <Text class="text-xs">{`磁盘：${disk()}`}</Text><Text class="text-xs">{eventText()}</Text>
    </View>
  </View>;
}
void prepare().catch(error => record('QA_ERROR', { error: String(error) }));
mount(QA);
