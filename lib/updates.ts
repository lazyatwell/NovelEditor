import { host, openUrl, platform, signal } from 'nsh';
import { transport } from './account-platform.ts';
import { nativeAccountOrigin } from './account-origin.ts';
import { clientVersions } from './client-versions.ts';

type Release = { build: number; stamp: string };
const os = platform.os;
const target = os === 'web' || os === 'windows' || os === 'android' ? os : null;
const local = target && clientVersions[target];
export const versionLabel = local ? `v${local.version} · ${local.stamp}` : '';
export const updateHint = target === 'web' ? '保存并刷新页面' : '下载此设备的更新包';
export const availableUpdate = signal<Release | null>(null);
export const openingUpdate = signal(false);

// Owned by the application root. Returning to the shelf or foreground never starts a second check.
export function scheduleUpdateCheck() {
  let closed = false;
  const timer = setTimeout(async () => {
    if (!target || !local) return;
    try {
      const release = JSON.parse(await transport()('/v1/updates/' + target));
      if (!closed && release && Number.isSafeInteger(release.build) && release.build > local.build &&
          typeof release.stamp === 'string' && /^\d{6}_\d{4}$/.test(release.stamp))
        availableUpdate.set({ build: release.build, stamp: release.stamp });
    } catch {
      // Offline writing and older servers are supported. The next launch will check again.
    }
  }, 3000);
  return () => { closed = true; clearTimeout(timer); };
}

export async function openUpdate(saveBeforeReload: () => Promise<boolean>) {
  const release = availableUpdate();
  if (!target || !release || openingUpdate()) return;
  openingUpdate.set(true);
  try {
    if (target === 'web') {
      if (!await saveBeforeReload()) throw new Error('当前改动尚未保存，请重试保存后再更新。');
      await host.call('updates.reload');
    } else {
      const file = target === 'android' ? 'NovelEditor.apk' : 'NovelEditor-Windows-x64.zip';
      const url = `${nativeAccountOrigin()}/v1/updates/${target}/${release.build}-${release.stamp}/${file}`;
      if (!(await openUrl(url)).opened) throw new Error('未能打开更新下载，请检查系统浏览器后重试。');
    }
  } finally {
    openingUpdate.set(false);
  }
}
