import { View, Text, mount, signal, Storage } from 'nsh';
import { Button } from 'nsh/base';
import { workspaceStorage } from '../../lib/storage.ts';
import { initialWorkspace, document, STORAGE_KEY, validateWorkspace, plainText } from '../../lib/model.ts';
import { serializeWorkspace, deserializeWorkspace } from '../../lib/workspace-storage.ts';
import { MIGRATED_MARKER } from '../../lib/storage-migration.ts';

function Probe() {
  const result = signal('ready');
  const run = async () => {
    try {
      const storage = workspaceStorage();
      const migrated = validateWorkspace(deserializeWorkspace((await storage.read())!));
      if (await Storage.getItem(STORAGE_KEY) !== MIGRATED_MARKER) throw new Error('migration marker missing');
      if (migrated.books[0]!.snapshots.length !== 10) throw new Error('history cap failed');
      if (migrated.manuscriptIndentRepair !== 1 || plainText(migrated.books[0]!.chapters[0]!.doc) !== '　　旧稿缺少缩进') throw new Error('indent repair failed');
      if (plainText(migrated.books[0]!.snapshots[0]!.chapters[0]!.doc) !== '旧稿缺少缩进') throw new Error('historical source changed');
      const value = initialWorkspace();
      value.books[0]!.chapters[0]!.doc = document('甲𠀀'.repeat(1_300_000));
      value.books[0]!.chapters[0]!.editableIndent = true;
      const raw = serializeWorkspace(value);
      await storage.write(raw);
      if (await storage.read() !== raw) throw new Error('large file mismatch');
      value.books[0]!.title = 'Second write';
      const second = serializeWorkspace(value);
      await storage.write(second);
      if (await storage.read() !== second) throw new Error('replacement mismatch');
      result.set('超过 8 MiB 写入、再次替换、磁盘回读及旧数据迁移通过');
    } catch (error) { result.set(`FAIL: ${String(error)}`); }
  };
  return <View class="p-6 gap-4"><Text testID="result">{result()}</Text><Button testID="run" onPress={() => { void run(); }}><Text>验证存储</Text></Button></View>;
}
mount(Probe);
