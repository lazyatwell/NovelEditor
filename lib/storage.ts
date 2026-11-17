import { Storage, platform, host } from 'nsh';
import process from 'process';
import fs from 'fs/promises';
import { join } from 'path';
import { STORAGE_KEY, initialWorkspace, validateWorkspace, type Workspace } from './model.ts';
import { serializeWorkspace, deserializeWorkspace } from './workspace-storage.ts';
import { normalizeWorkspaceManuscripts } from './indentation.ts';
import { retainWorkspaceHistory } from './history-retention.ts';
import { createFileStorage, type TextStorage } from './file-storage.ts';
import { createMigratingStorage } from './storage-migration.ts';

function backend(scope?: string): TextStorage {
  if (scope && !/^[a-f0-9]{32}$/.test(scope)) throw new Error('账号存储标识无效');
  if (platform.os === 'web') {
    if (!scope) return {
      read: async () => await host.call('workspace.read', undefined, { timeout: 0 }) as string | null,
      write: async text => { await host.call('workspace.write', { text }, { timeout: 0 }); },
    };
    let generation = 0;
    return {
      async read() {
        const state = await host.call('workspace.profile', { scope, operation: 'read' }, { timeout: 0 }) as { generation: number; text: string } | null;
        generation = state?.generation ?? 0; return state?.text ?? null;
      },
      async write(text) {
        generation = await host.call('workspace.profile', { scope, operation: 'write', generation, text }, { timeout: 0 }) as number;
      },
    };
  }
  // NSH 0.5.1's fs/promises implementation is unavailable on Android.
  // The packaged Java host performs the same chunk IO inside its private directory.
  if (platform.os === 'android') {
    const call = (operation: string, args: Record<string, string> = {}) => host.call('workspace.file', { operation, ...args, ...(scope ? { scope } : {}) }, { timeout: 0 });
    return createFileStorage({
      read: async name => await call('read', { name }) as string | null,
      write: async (name, text) => { await call('write', { name, text }); },
      rename: async (name, to) => { await call('rename', { name, to }); },
      remove: async name => { await call('remove', { name }); },
      list: async () => await call('list') as string[],
      mkdir: async () => { await call('mkdir'); },
    });
  }
  const directory = process.dataDir;
  if (!directory) throw new Error('当前宿主没有可用的数据目录，无法安全保存工作区。');
  const root = join(directory, scope ? 'account-' + scope : 'workspace-v2');
  return createFileStorage({
    read: async name => {
      try { return await fs.readFile(join(root, name), 'utf8'); }
      catch (error) { if ((error as { code?: string }).code === 'ENOENT') return null; throw error; }
    },
    write: (name, text) => fs.writeFile(join(root, name), text),
    rename: (from, to) => fs.rename(join(root, from), join(root, to)),
    remove: name => fs.unlink(join(root, name)),
    list: async () => { try { return await fs.readdir(root); } catch (error) { if ((error as { code?: string }).code === 'ENOENT') return []; throw error; } },
    mkdir: () => fs.mkdir(root, { recursive: true }),
  });
}

let configured: TextStorage | undefined;
let guestStorage: TextStorage | undefined;
export function accountStorage(user: string): TextStorage { return backend(user); }
/** Dependency injection for the isolated UI fixture; production uses the platform backend. */
export function configureWorkspaceStorage(storage: TextStorage) { configured = storage; }
function decodeGuest(text: string) {
  return retainWorkspaceHistory(normalizeWorkspaceManuscripts(validateWorkspace(deserializeWorkspace(text))));
}
function migratingGuest(onDecoded?: (value: Workspace) => void): TextStorage {
  const encode = (workspace: Workspace) => {
    onDecoded?.(workspace);
    return serializeWorkspace(workspace);
  };
  return createMigratingStorage(backend(), {
    read: () => Storage.getItem(STORAGE_KEY), write: text => Storage.setItem(STORAGE_KEY, text),
  }, text => encode(decodeGuest(text)), () => encode(normalizeWorkspaceManuscripts(initialWorkspace())));
}
export function workspaceStorage(): TextStorage {
  return configured ?? (guestStorage ??= migratingGuest());
}
export async function readGuestWorkspace(): Promise<Workspace | null> {
  if (configured) {
    const raw = await configured.read();
    return raw === null ? null : decodeGuest(raw);
  }
  // Migration already decodes and validates every chapter. Hand that same value
  // to the shelf only after all required on-disk writes and readback have succeeded.
  let decoded: Workspace | null = null;
  await migratingGuest(workspace => { decoded = workspace; }).read();
  return decoded;
}
