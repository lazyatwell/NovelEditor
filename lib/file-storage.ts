/** Native storage uses immutable chunks and publishes their manifest last.
 * A failed/interrupted write cannot replace the previous complete workspace. */
export interface TextStorage {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  recover?(): Promise<string>;
}
export interface FileStorageIO {
  read(name: string): Promise<string | null>;
  write(name: string, text: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(name: string): Promise<void>;
  list(): Promise<string[]>;
  mkdir(): Promise<void>;
}
const HEAD = 'workspace.json';
const PART = /^part-[a-z0-9-]+-\d+\.json$/;
const TEMP = /^manifest-[a-z0-9-]+\.tmp$/;
export const FILE_CHUNK_CHARS = 512 * 1024; // <= 1.5 MiB UTF-8, below NSH's per-write limit.
interface Manifest { format: 'novel-editor-files'; version: 1; parts: { name: string; length: number; checksum: string }[] }

// Accidental corruption detection, not an authenticity/security signature.
export function checksum(text: string): string {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return (value >>> 0).toString(16).padStart(8, '0');
}
function manifest(raw: string): Manifest {
  const value = JSON.parse(raw) as Manifest;
  if (value?.format !== 'novel-editor-files' || value.version !== 1 || !Array.isArray(value.parts) || !value.parts.length
    || value.parts.length > 4096 || value.parts.some(p => !p || !PART.test(p.name) || !Number.isSafeInteger(p.length)
      || p.length < 0 || p.length > FILE_CHUNK_CHARS || !/^[0-9a-f]{8}$/.test(p.checksum))
    || new Set(value.parts.map(p => p.name)).size !== value.parts.length) throw new Error('工作区文件索引损坏，原文件未覆盖。');
  return value;
}

export function createFileStorage(io: FileStorageIO): TextStorage {
  const collect = async (keep: Set<string>) => {
    // Only this module's generated names, never arbitrary paths or recursive deletion.
    try { for (const name of await io.list()) if ((PART.test(name) || TEMP.test(name)) && !keep.has(name)) await io.remove(name); }
    catch { /* Cleanup must never turn a committed save into a reported failure. */ }
  };
  return {
    async read() {
      const raw = await io.read(HEAD);
      if (raw === null) return null;
      const chunks: string[] = [];
      for (const part of manifest(raw).parts) {
        const chunk = await io.read(part.name);
        if (chunk === null || chunk.length !== part.length || checksum(chunk) !== part.checksum) throw new Error('工作区数据不完整或校验失败，原文件未覆盖。');
        chunks.push(chunk);
      }
      return chunks.join('');
    },
    async write(text) {
      await io.mkdir();
      const previous = await io.read(HEAD);
      const keep = new Set(previous === null ? [] : manifest(previous).parts.map(p => p.name));
      await collect(keep);
      const generation = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
      const next: Manifest = { format: 'novel-editor-files', version: 1, parts: [] };
      try {
        for (let start = 0; start < text.length || !next.parts.length;) {
          let end = Math.min(start + FILE_CHUNK_CHARS, text.length);
          // A supplementary character must never be encoded as two replacement characters.
          if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]!)) end--;
          const chunk = text.slice(start, end), name = `part-${generation}-${next.parts.length}.json`;
          next.parts.push({ name, length: chunk.length, checksum: checksum(chunk) });
          await io.write(name, chunk);
          if (await io.read(name) !== chunk) throw new Error('保存后的文件校验失败，已保留上一次完整保存。');
          start = end;
          if (!text.length) break;
        }
        const temporary = `manifest-${generation}.tmp`, raw = JSON.stringify(next);
        await io.write(temporary, raw);
        if (await io.read(temporary) !== raw) throw new Error('保存索引校验失败。');
        await io.rename(temporary, HEAD);
      } catch (error) { await collect(keep); throw error; }
      await collect(new Set(next.parts.map(p => p.name)));
    },
    async recover() {
      const entries: Record<string, string> = {};
      for (const name of [HEAD, ...await io.list()]) if (name === HEAD || PART.test(name) || TEMP.test(name)) {
        try { entries[name] = await io.read(name) ?? '(missing)'; }
        catch (error) { entries[name] = String(error); }
      }
      return JSON.stringify({ format: 'novel-editor-file-recovery', entries });
    },
  };
}
