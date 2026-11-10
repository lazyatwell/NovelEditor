import { host, platform } from 'nsh';
import fs from 'fs/promises';
import { homedir } from 'os';
import { join } from 'path';
import { safeFilename } from './export.ts';

export async function saveFile(filename: string, content: string, mime: string): Promise<string> {
  if (host.available()) return await host.call('files.save', { filename, content, mime }) as string;
  if (platform.os === 'ios' || platform.os === 'android' || platform.os === 'web') throw new Error('此端暂不支持文件下载，请使用“复制备份”迁移作品。');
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
