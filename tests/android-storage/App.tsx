import { View, Text, signal, mount, Storage } from 'nsh';
import { initialWorkspace, document, snapshot, STORAGE_KEY, validateWorkspace, plainText } from '../../lib/model.ts';
import { serializeWorkspace, deserializeWorkspace } from '../../lib/workspace-storage.ts';
import { workspaceStorage } from '../../lib/storage.ts';
import { MIGRATED_MARKER } from '../../lib/storage-migration.ts';

const status = signal('正在验证 Android 私有存储');
async function run() {
  try {
    const large = '甲𠀀'.repeat(1_300_000);
    const storage = workspaceStorage();
    if (await Storage.getItem('qa.complete') === 'yes') {
      const value = validateWorkspace(deserializeWorkspace((await storage.read())!));
      if (value.books[0]!.title !== 'Android存储已验证' || plainText(value.books[0]!.chapters[0]!.doc) !== large) throw new Error('restart mismatch');
      status.set('QA_REOPEN_PASS：超过 8 MiB，进程重启后完整一致'); return;
    }
    const original = initialWorkspace(), book = original.books[0]!;
    delete original.manuscriptIndentRepair;
    book.chapters[0]!.doc = document('旧稿缺少缩进'); book.chapters[0]!.editableIndent = true;
    for (let i = 0; i < 12; i++) book.snapshots.unshift(snapshot(book, `${i}`));
    await Storage.setItem(STORAGE_KEY, JSON.stringify(original));
    const migrated = validateWorkspace(deserializeWorkspace((await storage.read())!));
    if (migrated.books[0]!.snapshots.length !== 10 || migrated.manuscriptIndentRepair !== 1 || plainText(migrated.books[0]!.chapters[0]!.doc) !== '　　旧稿缺少缩进') throw new Error('migration failed');
    if (await Storage.getItem(STORAGE_KEY) !== MIGRATED_MARKER) throw new Error('migration marker missing');
    const value = initialWorkspace(); value.books[0]!.chapters[0]!.doc = document(large); value.books[0]!.chapters[0]!.editableIndent = true;
    const first = serializeWorkspace(value); await storage.write(first);
    if (await storage.read() !== first) throw new Error('first read mismatch');
    value.books[0]!.title = 'Android存储已验证'; const second = serializeWorkspace(value); await storage.write(second);
    if (await storage.read() !== second) throw new Error('replacement mismatch');
    await Storage.setItem('qa.complete', 'yes');
    status.set('QA_INITIAL_PASS：迁移、缩进、10 条历史及超过 8 MiB 保存通过');
  } catch (error) { status.set(`QA_FAIL：${String(error)}`); }
}
void run();
mount(() => <View class="p-8 gap-4"><Text class="text-xl">{status()}</Text></View>);
