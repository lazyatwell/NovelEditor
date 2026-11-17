import { host, platform } from 'nsh';
import fs from 'fs/promises';
import { homedir } from 'os';
import { join } from 'path';
import { safeFilename } from './export.ts';

export async function saveFile(filename: string, content: string, mime: string): Promise<string | null> {
  if (host.available()) return await host.call('files.save', { filename, content, mime }, { timeout: 0 }) as string | null;
  if (platform.os === 'ios' || platform.os === 'android' || platform.os === 'web') throw new Error('此端暂不支持文件下载，请使用“复制备份”迁移作品。');
  if (content.length > 8 * 1024 * 1024 / 3 && new TextEncoder().encode(content).byteLength > 8 * 1024 * 1024) {
    throw new Error('当前桌面导出接口的单文件上限为 8 MiB。请在导出窗口复制完整备份，粘贴到本地文本文件保存；工作区本机保存不受该限制。');
  }
  const directory = join(homedir(), 'Documents', 'NovelEditor');
  await fs.mkdir(directory, { recursive: true });
  const dot = filename.lastIndexOf('.');
  const extension = dot >= 0 ? filename.slice(dot).replace(/[^a-z0-9.]/gi, '') : '';
  const basename = dot >= 0 ? filename.slice(0, dot) : filename;
  const path = join(directory, `${Date.now()}-${safeFilename(basename)}${extension}`);
  await fs.writeFile(path, content);
  return path;
}
export async function openBackup(): Promise<string | null> {
  if (host.available()) return await host.call('files.open', undefined, { timeout: 0 }) as string | null;
  throw new Error('请将备份文件内容复制到剪贴板，然后选择“粘贴备份”。');
}
