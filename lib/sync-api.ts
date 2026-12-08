import type { Flight, Versions } from './sync-model.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export type RequestApi = (path: string, method?: string, body?: string) => Promise<string>;
export type HashText = (text: string) => Promise<string>;
export const hex = (bytes: Uint8Array) => Array.from(bytes, (v) => v.toString(16).padStart(2, '0')).join('');
export const randomId = () => hex(crypto.getRandomValues(new Uint8Array(16)));
export const shaText: HashText = async (text) =>
  hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
const chunkChars = 80 * 1024;
function pieces(text: string): string[] {
  const result: string[] = [];
  for (let start = 0; start < text.length; ) {
    let end = Math.min(text.length, start + chunkChars);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]!)) end--;
    result.push(text.slice(start, end));
    start = end;
  }
  return result;
}
export async function sendOperation(
  api: RequestApi,
  flight: Flight,
  hash: HashText = shaText,
): Promise<number> {
  const data = new Map<string, string>();
  const changes = [];
  for (const change of flight.changes) {
    const blocks: string[] = [];
    if (change.value !== null)
      for (const piece of pieces(change.value)) {
        const h = await hash(piece);
        blocks.push(h);
        data.set(h, piece);
      }
    changes.push({ key: change.key, base: change.base, blocks: change.value === null ? null : blocks });
  }
  const hashes = [...data.keys()];
  for (let i = 0; i < hashes.length; i += 512) {
    const missing: string[] = JSON.parse(
      await api('/v1/blocks/missing', 'POST', JSON.stringify({ hashes: hashes.slice(i, i + 512) })),
    );
    for (const h of missing) {
      const body = data.get(h);
      if (body === undefined) throw new Error('服务器返回了无效的内容摘要。');
      await api('/v1/blocks/' + h, 'PUT', body);
    }
  }
  const ack = JSON.parse(
    await api(
      '/v1/sync/push',
      'POST',
      JSON.stringify({ epoch: flight.epoch, opId: flight.opId, books: flight.books, changes }),
    ),
  );
  if (!Number.isSafeInteger(ack.rev) || ack.rev < 1) throw new Error('服务器回执无效。');
  return ack.rev;
}
interface Page {
  epoch: string;
  through: number;
  cursor: number;
  nextKey: string;
  changes: { key: string; rev: number; blocks: string[] | null; at: number }[];
}
export async function pullVersions(
  api: RequestApi,
  old: Versions,
  epoch: string,
  cursor: number,
  hash: HashText = shaText,
  refreshTheme = false,
) {
  const fresh: Versions = epoch ? { ...old } : {};
  const cache = new Map<string, string>();
  let through: number | undefined,
    nextKey = '',
    high = cursor,
    generation = epoch;
  do {
    const params = [epoch ? 'after=' + high : 'key=' + encodeURIComponent(nextKey), 'themes=3'];
    if (refreshTheme && epoch && through === undefined) params.push('refreshTheme=1');
    if (generation) params.push('epoch=' + encodeURIComponent(generation));
    if (through !== undefined) params.push('through=' + through);
    const page: Page = JSON.parse(
      await api('/v1/sync/' + (epoch ? 'changes' : 'bootstrap') + '?' + params.join('&')),
    );
    if (
      !page.epoch ||
      (generation && page.epoch !== generation) ||
      !Number.isSafeInteger(page.through) ||
      (through !== undefined && page.through !== through) ||
      page.cursor < high ||
      (epoch && page.cursor === high && high < page.through)
    )
      throw new Error('云端游标无效，原稿已保留。');
    generation = page.epoch;
    through = page.through;
    high = page.cursor;
    nextKey = page.nextKey;
    for (const ch of page.changes) {
      let value: string | null = null;
      if (ch.blocks !== null) {
        const chunks: string[] = [];
        for (const h of ch.blocks) {
          if (!/^[a-f0-9]{64}$/.test(h)) throw new Error('云端内容摘要无效。');
          let part = cache.get(h);
          if (part === undefined) {
            part = await api('/v1/blocks/' + h);
            if ((await hash(part)) !== h) throw new Error('下载内容校验失败，请重试同步。');
            cache.set(h, part);
          }
          chunks.push(part);
        }
        value = chunks.join('');
      }
      fresh[ch.key] = { rev: ch.rev, value, at: ch.at };
    }
  } while (nextKey || high < through!);
  return { base: fresh, epoch: generation, cursor: high };
}
