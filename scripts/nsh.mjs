import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const local = fileURLToPath(new URL(`../.tools/nsh/bin/nsh${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url));
const executable = process.env.NSH_BIN || (existsSync(local) ? local : 'nsh');
function reportLaunchError(error) {
  console.error(`无法启动 NSH：${error.message}\n路径：${executable}\n请检查工具是否安装，以及系统应用控制策略是否允许执行。`);
  process.exitCode = 1;
}
try {
  const child = spawn(executable, process.argv.slice(2), { stdio: 'inherit', shell: false });
  child.on('error', reportLaunchError);
  child.on('exit', (code) => { process.exitCode = code ?? 1; });
} catch (error) {
  reportLaunchError(error);
}
