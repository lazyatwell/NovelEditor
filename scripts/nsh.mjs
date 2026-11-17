import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { join, delimiter } from 'node:path';
import { nativeArgs } from './sync-config.mjs';

const local = fileURLToPath(new URL(`../.tools/nsh/bin/nsh${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url));
const executable = process.env.NSH_BIN || (existsSync(local) ? local : 'nsh');
const env = { ...process.env };
const args = nativeArgs(process.argv.slice(2));
if (process.platform === 'win32') {
  const key = Object.keys(env).find(name => name.toLowerCase() === 'path') || 'Path';
  env[key] = [fileURLToPath(new URL('../.tools/nsh/bin/', import.meta.url)), env[key]].join(delimiter);
}
// npm Android commands work in a fresh terminal after the local setup scripts.
if (process.platform === 'win32' && args.some((arg, i) => arg === '--target=android' || (arg === '--target' && args[i + 1] === 'android'))) {
  const android = fileURLToPath(new URL('../.tools/android/', import.meta.url));
  const java = join(android, 'jdk', 'jdk-21.0.13.0.2+1');
  const sdk = join(android, 'sdk');
  if (!env.JAVA_HOME && existsSync(join(java, 'bin', 'java.exe'))) env.JAVA_HOME = java;
  if (!env.ANDROID_HOME && !env.ANDROID_SDK_ROOT && existsSync(join(sdk, 'platforms', 'android-35', 'android.jar'))) {
    env.ANDROID_HOME = sdk;
    env.ANDROID_SDK_ROOT = sdk;
    env.ANDROID_USER_HOME ||= join(android, 'user');
  }
  const sdkRoot = env.ANDROID_HOME || env.ANDROID_SDK_ROOT;
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') || 'Path';
  env[pathKey] = [env.JAVA_HOME && join(env.JAVA_HOME, 'bin'), sdkRoot && join(sdkRoot, 'platform-tools'), env[pathKey]].filter(Boolean).join(delimiter);
}
function reportLaunchError(error) {
  console.error(`无法启动 NSH：${error.message}\n路径：${executable}\n请检查工具是否安装，以及系统应用控制策略是否允许执行。`);
  process.exitCode = 1;
}
try {
  const child = spawn(executable, args, { stdio: 'inherit', shell: false, env });
  child.on('error', reportLaunchError);
  child.on('exit', (code) => { process.exitCode = code ?? 1; });
} catch (error) {
  reportLaunchError(error);
}
