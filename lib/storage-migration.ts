import type { TextStorage } from './file-storage.ts';

export const MIGRATED_MARKER = '{"format":"novel-editor-migrated","version":1}';
export interface LegacyStorage { read(): Promise<string | null>; write(text: string): Promise<void> }

/** Never fall back to stale legacy data after the new backend has become authoritative. */
export function createMigratingStorage(target: TextStorage, legacy: LegacyStorage,
  prepare: (text: string) => string, initial: () => string): TextStorage {
  return {
    async read() {
      const existing = await target.read();
      if (existing !== null) {
        const normalized = prepare(existing); // Validate before changing any legacy state.
        if (normalized !== existing) await target.write(normalized);
        if (await legacy.read() !== MIGRATED_MARKER) await legacy.write(MIGRATED_MARKER);
        return normalized;
      }
      const old = await legacy.read();
      if (old === MIGRATED_MARKER) throw new Error('已迁移的工作区文件缺失，请从完整备份恢复；未回退到旧稿。');
      const next = old === null ? initial() : prepare(old);
      await target.write(next);
      if (await target.read() !== next) throw new Error('迁移校验失败，旧数据未覆盖，请重试读取或导出原始数据。');
      // Replace the old bounded store only after verification. This also prevents stale resurrection.
      await legacy.write(MIGRATED_MARKER);
      return next;
    },
    write: text => target.write(text),
    async recover() {
      const old = await legacy.read();
      if (old !== null && old !== MIGRATED_MARKER) return old;
      return target.recover ? target.recover() : (await target.read()) ?? '';
    },
  };
}
