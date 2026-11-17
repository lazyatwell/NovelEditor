let origin = '';
// The native entry installs only the public HTTPS origin, before the application mounts.
export function configureAccountOrigin(value: string) {
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(value)) throw new Error('同步服务地址无效');
  origin = value;
}
export function nativeAccountOrigin() {
  if (!origin) throw new Error('请通过项目的启动或打包命令加载同步服务配置。');
  return origin;
}
