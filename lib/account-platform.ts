import { host, platform, Storage } from 'nsh';
import process from 'process';
import { ApiError, shaText, randomId } from './sync-api.ts';
import { nativeAccountOrigin } from './account-origin.ts';
import type { RequestApi } from './sync-api.ts';

export interface Session {
  user: string;
  username: string;
  device: string;
  session: string;
  token: string;
}
const vaultKey = 'novel-editor.session.dpapi.v1';
const deviceKey = 'novel-editor.device.v1';
export const deviceLabel = () =>
  platform.os === 'android' ? 'Android' : platform.os === 'web' ? 'Web' : 'Windows';
export async function isMobileSession() {
  return platform.os === 'android' ||
    (platform.os === 'web' && await host.call('account.vault', { operation: 'mobile' }) === true);
}
export async function localDevice() {
  const old = await Storage.getItem(deviceKey);
  if (old && /^[a-f0-9]{32}$/.test(old)) return old;
  const value = randomId();
  await Storage.setItem(deviceKey, value);
  return value;
}
function dpapi(action: string, text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = process.spawn('novel-editor-vault.exe', [action], { stdin: 'pipe', timeoutMs: 8000 });
    let result = '';
    child.on('stdout', (chunk) => {
      result += chunk;
    });
    child.on('exit', (event) => {
      child.dispose();
      if (event.code === 0) resolve(result.trim());
      else reject(new Error('Windows 安全会话存储失败'));
    });
    child.write(text);
    child.end();
  });
}
export async function readSession(): Promise<Session | null> {
  let text: string | null = null;
  if (platform.os === 'android' || platform.os === 'web')
    text = (await host.call('account.vault', { operation: 'read' })) as string | null;
  if (platform.os === 'windows') {
    const blob = await Storage.getItem(vaultKey);
    if (blob) text = await dpapi('unprotect', blob);
  }
  if (!text) return null;
  const s: Session = JSON.parse(text);
  if (!/^[a-f0-9]{32}$/.test(s.user) || !/^[a-f0-9]{64}$/.test(s.token) || !/^[a-f0-9]{32}$/.test(s.device))
    throw new Error('本机会话无效，请重新登录');
  return s;
}
export async function writeSession(s: Session | null, expectedSession?: string) {
  if (platform.os === 'android' || platform.os === 'web')
    await host.call('account.vault', {
      operation: s ? 'write' : 'clear',
      value: s ? JSON.stringify(s) : null,
      session: s?.session ?? expectedSession,
    });
  if (platform.os === 'windows') {
    if (s) await Storage.setItem(vaultKey, await dpapi('protect', JSON.stringify(s)));
    else await Storage.removeItem(vaultKey);
  }
}
export const contentHash = (text: string): Promise<string> =>
  platform.os === 'web'
    ? (host.call('account.hash', { text }, { timeout: 30000 }) as Promise<string>)
    : shaText(text);
export function transport(token = ''): RequestApi {
  return async (path, method = 'GET', body) => {
    if (!path.startsWith('/v1/')) throw new Error('同步请求路径无效');
    // Match the server's response window for transfers, including reading the body.
    const syncing = path.startsWith('/v1/sync/') || path.startsWith('/v1/blocks/');
    const timeout = syncing ? 90000 : 30000;
    const timeoutMessage = syncing ? '同步超时，将自动重试' : '请求超时，请稍后重试';
    let status: number, text: string;
    if (platform.os === 'web') {
      const result = (await host.call(
        'account.request',
        { path, method, body, token, timeout, timeoutMessage },
        { timeout: timeout + 5000 },
      )) as { status: number; text: string };
      status = result.status;
      text = result.text;
    } else {
      const controller = new AbortController();
      const expired = new Error(timeoutMessage);
      const timer = setTimeout(() => controller.abort(expired), timeout);
      try {
        const result = await fetch(nativeAccountOrigin() + path, {
          method,
          body,
          redirect: 'error',
          signal: controller.signal,
          headers: {
            'Content-Type': method === 'PUT' ? 'text/plain;charset=utf-8' : 'application/json',
            ...(token ? { Authorization: 'Bearer ' + token } : {}),
          },
        });
        status = result.status;
        text = await result.text();
      } catch (error) {
        if (controller.signal.aborted) throw expired;
        throw error;
      } finally {
        clearTimeout(timer);
      }
    }
    if (status < 200 || status >= 300) {
      let message = '同步请求失败（' + status + '）';
      try {
        message = JSON.parse(text).error || message;
      } catch {}
      throw new ApiError(status, message);
    }
    return text;
  };
}
