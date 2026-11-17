import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createFileStorage, FILE_CHUNK_CHARS, type FileStorageIO } from '../lib/file-storage.ts';
import { createMigratingStorage, MIGRATED_MARKER } from '../lib/storage-migration.ts';
import { serializeWorkspace, deserializeWorkspace } from '../lib/workspace-storage.ts';
import { initialWorkspace, document, snapshot, validateWorkspace } from '../lib/model.ts';
import { retainWorkspaceHistory } from '../lib/history-retention.ts';

function fixture() {
  const files = new Map<string, string>();
  const io: FileStorageIO = {
    read: async key => files.get(key) ?? null,
    write: async (key, text) => { files.set(key, text); },
    rename: async (from, to) => { files.set(to, files.get(from)!); files.delete(from); },
    remove: async key => { files.delete(key); }, list: async () => [...files.keys()], mkdir: async () => {},
  };
  return { files, io, storage: createFileStorage(io) };
}

test('large Unicode workspaces pass the old quota and file-write limit, then reclaim old chunks', async () => {
  const { files, storage } = fixture();
  const large = '甲'.repeat(FILE_CHUNK_CHARS - 1) + '𠀀😀' + '正文'.repeat(1_500_000);
  assert.ok(Buffer.byteLength(large) > 8 * 1024 * 1024);
  await storage.write(large); assert.equal(await storage.read(), large);
  for (const [name, text] of files) if (name.startsWith('part-')) {
    assert.ok(Buffer.byteLength(text) < 2 * 1024 * 1024);
    assert.equal(Buffer.from(text).toString(), text);
  }
  await storage.write('short'); assert.equal(await storage.read(), 'short'); assert.equal(files.size, 2);
});

for (const stage of ['chunk', 'verify', 'manifest', 'rename'] as const) test(`failure at ${stage} preserves the last committed workspace`, async () => {
  const { files, storage, io } = fixture();
  await storage.write('old'); const old = new Map(files);
  const write = io.write, read = io.read, rename = io.rename;
  io.write = async (key, text) => {
    if ((stage === 'chunk' && key.startsWith('part-')) || (stage === 'manifest' && key.startsWith('manifest-'))) throw new Error('disk full');
    return write(key, text);
  };
  io.read = async key => stage === 'verify' && key.startsWith('part-') && !old.has(key) ? 'truncated' : read(key);
  io.rename = async (from, to) => { if (stage === 'rename') throw new Error('rename failed'); return rename(from, to); };
  await assert.rejects(storage.write('new'));
  assert.equal(await storage.read(), 'old'); assert.deepEqual(files, old);
});

test('interrupted unpublished chunks are ignored; corrupt committed data never becomes an empty draft', async () => {
  const { files, storage } = fixture(); await storage.write('original');
  files.set('part-interrupted-0.json', 'incomplete'); files.set('user-file.txt', 'keep');
  assert.equal(await storage.read(), 'original'); await storage.write('new');
  assert.equal(files.has('part-interrupted-0.json'), false); assert.equal(files.get('user-file.txt'), 'keep');
  const manifest = JSON.parse(files.get('workspace.json')!);
  files.set(manifest.parts[0].name, 'bad'); await assert.rejects(storage.read(), /校验/);
  manifest.parts[0].name = '../outside'; files.set('workspace.json', JSON.stringify(manifest));
  await assert.rejects(storage.read(), /索引/);
  assert.match(await storage.recover!(), /novel-editor-file-recovery/);
});

test('migration validates and retains ten histories before publishing, then replaces only the old workspace key', async () => {
  const { storage } = fixture(); const value = initialWorkspace(), book = value.books[0]!;
  book.chapters[0]!.doc = document('原稿');
  for (let i = 0; i < 12; i++) book.snapshots.unshift({ ...snapshot(book, `${i}`), createdAt: new Date(2026, 0, i + 1).toISOString() });
  let legacy = JSON.stringify(value);
  const prepare = (text: string) => serializeWorkspace(retainWorkspaceHistory(validateWorkspace(deserializeWorkspace(text))));
  const migrated = createMigratingStorage(storage, { read: async () => legacy, write: async text => { legacy = text; } }, prepare, () => 'unused');
  const raw = (await migrated.read())!;
  assert.equal(legacy, MIGRATED_MARKER);
  assert.equal(validateWorkspace(deserializeWorkspace(raw)).books[0]!.snapshots.length, 10);
  await migrated.write(prepare(raw)); assert.equal(await migrated.read(), raw);
});

test('failed migration keeps the old data available for retry and raw export', async () => {
  const { storage, io } = fixture(); let legacy = 'original'; const write = io.write;
  io.write = async () => { throw new Error('disk full'); };
  const migrated = createMigratingStorage(storage, { read: async () => legacy, write: async text => { legacy = text; } }, text => text, () => 'initial');
  await assert.rejects(migrated.read()); assert.equal(legacy, 'original'); assert.equal(await migrated.recover!(), 'original');
  io.write = write; assert.equal(await migrated.read(), 'original'); assert.equal(legacy, MIGRATED_MARKER);
});

test('missing new data after migration never falls back to old drafts or writes an empty workspace', async () => {
  const { storage, files } = fixture();
  const migrated = createMigratingStorage(storage, { read: async () => MIGRATED_MARKER, write: async () => assert.fail() }, text => text, () => 'empty');
  await assert.rejects(migrated.read(), /缺失/); assert.equal(files.size, 0);
});

test('a failed migration marker can be retried without discarding the verified new copy', async () => {
  const { storage } = fixture(); let legacy = 'original', fail = true;
  const migrated = createMigratingStorage(storage, {
    read: async () => legacy,
    write: async text => { if (fail) throw new Error('marker failure'); legacy = text; },
  }, text => text, () => 'empty');
  await assert.rejects(migrated.read(), /marker failure/);
  assert.equal(await storage.read(), 'original'); assert.equal(legacy, 'original');
  fail = false;
  assert.equal(await migrated.read(), 'original'); assert.equal(legacy, MIGRATED_MARKER);
});

test('invalid legacy or new data cannot be silently replaced by an initial or stale workspace', async () => {
  const { storage, files } = fixture(); let legacy = 'invalid';
  const prepare = (text: string) => { if (text === 'invalid') throw new Error('invalid workspace'); return text; };
  const migrated = createMigratingStorage(storage, { read: async () => legacy, write: async text => { legacy = text; } }, prepare, () => 'empty');
  await assert.rejects(migrated.read(), /invalid workspace/); assert.equal(files.size, 0);
  await storage.write('invalid'); legacy = 'stale valid draft';
  await assert.rejects(migrated.read(), /invalid workspace/);
  assert.equal(await storage.read(), 'invalid'); assert.equal(legacy, 'stale valid draft');
});

test('real filesystem rename and reopen keep data above 8 MiB intact', async () => {
  const root = path.resolve('test-results/storage-20261126/node-files'); await fs.mkdir(root, { recursive: true });
  const io: FileStorageIO = {
    read: async name => { try { return await fs.readFile(path.join(root, name), 'utf8'); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; } },
    write: (name, text) => fs.writeFile(path.join(root, name), text),
    rename: (from, to) => fs.rename(path.join(root, from), path.join(root, to)),
    remove: name => fs.unlink(path.join(root, name)), list: () => fs.readdir(root), mkdir: async () => {},
  };
  const text = '甲𠀀'.repeat(1_300_000);
  await createFileStorage(io).write(text);
  assert.equal(await createFileStorage(io).read(), text);
  await createFileStorage(io).write('final'); assert.equal(await createFileStorage(io).read(), 'final');
});
