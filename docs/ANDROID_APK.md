# Android APK 打包指引

本指南对应本仓库的 **NSH v0.5.1、Node.js 24.22.3、Windows PowerShell**。目标是生成可安装的 APK；不包含 Google Play 的 AAB / 上架流程。命令均在项目根目录执行。

## 2026-12-29 同步冲突处理

已发布 [0.2.6 / build 31 ARM64 APK](../dist/updates/android/31-261229_1704/NovelEditor.apk) 和[清单](../dist/updates/android/31-261229_1704/release.json)，包含三种同步冲突处理方式。书架显示 `v0.2.6 · 261229_1704`。在原主域名使用 HTTPS 下载 `/v1/updates/android/31-261229_1704/NovelEditor.apk`。build 30 可通过更新提示下载，仍连接 8443 的旧包需手动下载。直接覆盖安装，避免卸载时清除本地数据。

安装包为 19,706,535 字节，SHA-256 为 `089793d86bbb98ea522b59e3cd0ee046a45049e31f76876e0f2c3c8cdcefac99`。包名 `app.noveleditor.shimo`，最低 API 26，目标 API 35。v2/v3 签名和 16 KiB 对齐检查通过，沿用 build 30 的本机 Debug 证书。公网完整下载及分段请求均与本地文件一致。Android 真机覆盖安装、启动和冲突处理待验。[双端发布验证](curr_update.md#冲突处理双端发布)

## 2026-12-29 HTTPS 443

当时发布 [0.2.5 / build 30 ARM64 APK](../dist/updates/android/30-261229_1101/NovelEditor.apk) 和[清单](../dist/updates/android/30-261229_1101/release.json)，改为从原域名的 HTTPS 默认端口下载。该版本的线上目录已自动清理，当前下载地址见 [build 31](#2026-12-29-同步冲突处理)。

APK 为 19,698,343 字节，SHA-256 为 `27637234c20451e0b83fdc0fb4cb84cd40f3d22b13916e4a5ca332bcfeeb3c40`。v2/v3 验签通过，沿用 build 29 的本机 Debug 证书。包内同步地址使用默认 HTTPS 端口。已验证公网完整下载和断点续传，真机覆盖安装及账号同步待验。[发布记录](curr_update.md#https-443-双端发布)

## 2026-12-23 主域名直连

已发布 [0.2.5 / build 29 ARM64 APK](../dist/updates/android/29-261223_1309/NovelEditor.apk) 和[清单](../dist/updates/android/29-261223_1309/release.json)。书架显示 `261223_1309`，与 Web 一致。安装包 19,698,343 字节，SHA-256 为 `8f6225cb08c651db24fe0af03df97a044a373e3c4cdb67f55f194234921c8779`。签名 v2/v3 通过，沿用 build 28 的本机 Debug 证书。下载走原主域名，不再经过橙云。Android 真机安装及移动网络待验。[下载测试](curr_update.md#主域名直连与双端重新发布)

## 更新包下载超时排查

书架的更新按钮把版本化 APK 地址交给系统浏览器，下载不受账号请求超时控制。[客户端入口](../lib/updates.ts) · [服务端文件响应](../server/updates.go)

1. 从 `/v1/updates/android` 读取当前构建号和时间戳，拼出 `/v1/updates/android/<构建号>-<时间戳>/NovelEditor.apk`。对比时使用同一文件、端口和网络。
2. 用 curl 分别测试默认解析、`-4`、`-6` 和 `--resolve 域名:端口:源站IP`。保留 HTTPS 域名与证书校验。先请求 `--range 0-2097151`，检查 206、Content-Range、首字节、总耗时和下载字节数，再完整下载并比对 SHA-256。
3. 若响应带有 Cloudflare 的 `CF-Ray` 和 `CF-Cache-Status`，记录节点和实际缓存状态。Cloudflare [默认不缓存 8443 端口](https://developers.cloudflare.com/fundamentals/reference/network-ports/)。即使缓存命中，用户到代理节点的链路仍可能很慢。
4. [仅 DNS](https://developers.cloudflare.com/dns/proxy-status/) 会公开源站地址，同域名的 Web、同步接口和下载均受影响。变更后等待 DNS 缓存更新，再用普通域名检查健康接口、首页、版本接口、续传和完整下载。

## 2026-12-23 账号页同步动效

已发布 [0.2.5 / build 28 ARM64 APK](../dist/updates/android/28-261223_1209/NovelEditor.apk) 和[更新清单](../dist/updates/android/28-261223_1209/release.json)。书架显示 `261223_1209`。安装包 19,698,343 字节，SHA-256 为 `c915275083680d2b3fe1ee1dc663a0f200797df6a70603d3188e9b1620a445e6`。已核对应用标识、版本、架构及 v2/v3 签名，沿用 build 26 的本机 Debug 证书。未连接 Android 设备，覆盖安装和原生动效待验。[验证记录](curr_update.md#同步动效与双端发布)

## 2026-12-23 安装包无损压缩

**0.2.5 / build 26** 的 19.70 MB ARM64 包已发布到 Android 更新渠道，双 ARM 包仅留本地。应用标识 `app.noveleditor.shimo`，最低 API 26、目标 API 35。两种成品均使用原本机 Debug 证书，已核对与 build 24 一致。未安装到手机。[发布与下载验证](curr_update.md#android-压缩包发布)

| 安装包 | 同源对照（字节） | 压缩后（字节） | 缩小 |
| --- | ---: | ---: | ---: |
| [ARM64，沿用更新包架构](../dist/android/0.2.5-build26/NovelEditor.apk) | 49,316,519 | 19,698,343 | 60.1% |
| [ARM64 和 32 位 ARM 通用](../dist/android/0.2.5-build26/dual-arm/NovelEditor.apk) | 82,862,830 | 37,429,998 | 54.8% |

ARM64 APK 的 SHA-256 为 `59d0f6be9bc75fcd13dcddbdf2b592f6a9d0b0d49e19cddb36141a9abcfca7f1`。[本地更新清单](../dist/updates/android/26-261223_1134/release.json) · [逐项验收与待验范围](curr_update.md#android-apk-体积优化)

[打包脚本](../scripts/package-android.mjs) 先在临时目录生成原始 APK。[JDK 工具](../native/android/packaging/OptimizeApk.java) 通过 Android SDK 自带的 Zipflinger 和 `zipalign -z` 重新压缩，按库的 SHA-256 缓存结果。ARM64 的 `libnsh.so` 从 48,982,792 字节压至 19,398,953 字节。原生库、DEX、业务包及资源解压后保持原样。脚本校验清单只将 `android:extractNativeLibs` 从 false 改为 true，对齐后用同一密钥签名，并核对 v2/v3、证书和对齐后才写入目标路径。

Android 安装时解压适配设备的原生库，应用仍由 `System.loadLibrary` 加载。ARM64 安装后 APK 与解出的库合计约 68.68 MB，比旧方式多约 19.36 MB，未计系统编译缓存和用户数据，实际安装时间和空间待实测。压缩库无需在 ZIP 内按页对齐，已单独检查 64 位 ELF 加载段的 16 KB 对齐。

按第 4 节照常打包即可。直接安装运行的 `--run` 和 AAB 沿用 NSH 原流程。使用 `--no-compress` 可生成原方式对照包。若提示缺少 Zipflinger，请检查 `ANDROID_HOME/cmdline-tools/latest/lib/zipflinger/zipflinger.jar`。首次压缩每个 ABI 可能需要数分钟。缓存异常时移走 `.tools/nsh-android-java-0.5.1/zopfli/` 中对应 ZIP 再构建。

同源对照可在项目根目录执行，最后一步使用 Python 3 标准库检查两份签名包。

```powershell
node scripts/client-versions.mjs --target android
node scripts/package-android.mjs --name NovelEditor --out test-results/android/apk-size/uncompressed --abi arm64-v8a --no-compress
node scripts/package-android.mjs --name NovelEditor --out test-results/android/apk-size/optimized --abi arm64-v8a
python tests/test-android-apk.py test-results/android/apk-size/uncompressed/NovelEditor.apk test-results/android/apk-size/optimized/NovelEditor.apk
```

## 2026-12-08 正式版本号与更新红点

20:51（UTC+8）发布 Android arm64 APK，书架显示 `v0.2.5 · 261208_2042`，版本号旁有红点时可点击更新。本包的 `versionName` 为 `0.2.5`、`versionCode` 为 `24`，应用标识为 `app.noveleditor.shimo`。APK 共 49,312,423 字节，SHA-256 为 `a09ad35f7ba98ef53b9d0eee900adee56c09b29e167ce6a532a26ef144900c14`。[本轮 APK](../dist/android/0.2.5-build24/NovelEditor.apk) · [发布清单](../dist/updates/android/24-261208_2042/release.json)

已核对 arm64-v8a、v2/v3 签名、与 build 21 相同的签名证书及 16 KB 对齐。生产更新接口已发布 build 24，旧 Android 包由目录监听自动清除。本轮按要求跳过下载，真机覆盖安装和红点触控待验。[三端部署验收](curr_update.md#正式版本号更新红点与自动清理)

## 2026-12-08 三端发布重建包

20:24（UTC+8）发布的 Android arm64 APK 为 **0.2.5 / build 21**。Android 源码指纹与首发一致，书架继续显示 `v21 · 261208_2002`。此次重新打包并沿用原签名证书。服务器版本接口返回 build 21，已安装同号版本的设备不会出现新版提示。[当前 APK](../dist/android/0.2.5-build21/NovelEditor.apk) · [三端发布记录](curr_update.md#三端发布与服务器历史版本清理)

重建包共 49,312,423 字节，SHA-256 为 `231ec3d3ee06aefc38e366925a96bbaa098e5c788ef0268dbc70001442ef3a61`，与服务器文件一致。已核对应用标识 `app.noveleditor.shimo`、arm64-v8a、v2/v3 签名和 16 KB 对齐。本轮按要求跳过公网下载和断点续传，真机覆盖安装待验。[构建清单](../test-results/updates/deploy-20261208-web23-win22-android21/local.json)

## 2026-12-08 三主题正式版

20:10（UTC+8）首次发布 **0.2.5 / build 21**，书架显示 `v21 · 261208_2002`。默认与菜单首项均为东方国风，其余两项为专业效率、暗色模式。旧米色工作区和备份转为国风。[20:10 首发 APK 归档](../dist/android/0.2.5-build21/20261208-2010/NovelEditor.apk) · [发布记录](../test-results/updates/deploy-20261208-android-b21/verified.json)

公网完整下载的 APK 共 49,312,423 字节，SHA-256 与本地签名包均为 `89ae47df338196bd07741b441312f975792aed4c4d0c4782770d86e2c82b83af`。应用标识为 `app.noveleditor.shimo`，v2/v3 签名和 16 KB 对齐通过，签名证书与线上 build 18 一致。已验证公网分段下载和 Android 无界面交互，真机覆盖安装和实际显示待验。

## 2026-12-08 调试手机版本

0.2.5 / build 20 包含章节底部的保存与同步状态，以及圆角屏、键盘留白。18:34（UTC+8）已在 OPPO PLS120 保留数据覆盖安装，书架显示 `v20 · 261208_1834`。这次仅更新调试机，当时的服务器正式版本为 build 18。[本地调试 APK](../dist/android/0.2.5-build20-debug/NovelEditor.apk) · [实机底栏与键盘](curr_update.md#章节底栏与手机圆角)

成品使用 `app.noveleditor.shimo` 和 arm64-v8a，v2/v3 签名与 16 KB 对齐通过，证书与 build 18 一致。手机安装的 APK 与本地成品的 SHA-256 均为 `fc73a7cd7a53d7c4ce4cbce34f4480230a8b8fe5fad7f0e4c02605206bd29cd3`。[安装核对](../test-results/android/editor-footer-20261208/install-build20.json)

```powershell
node scripts/client-versions.mjs --target android
node scripts/package-android.mjs --name NovelEditor --out dist/android/0.2.5-build20-debug --abi arm64-v8a
```

## 2026-12-08 账号与同步

0.2.5 / build 18 发布时，书架显示 `v18 · 261208_1808`。18:11（UTC+8）在 OPPO PLS120（Android 16）从 build 17 同签名覆盖安装，应用 UID、数据目录 inode 和首次安装时间一致。已验账号页标题位于状态栏下方，手动「同步云端」按钮可见，点击返回可到主页。手机 APK 的 SHA-256 为 `ead3009d2a383b229bcc46977232d8b62ae333ce8757e621e043a3320cd54e70`，与该版公网包相同。[build 18 APK](../dist/android/0.2.5-build18/NovelEditor.apk) · [实机及登录验收](curr_update.md#移动账号页与登录后同步)

0.2.5 / build 17 的书架显示 `v17 · 261208_1656`。打开后延迟 3 秒检查 Android 更新，点击「发现新版本」会通过系统浏览器下载 APK。`npm.cmd run package:updates` 生成 arm64-v8a APK 和手工上传用的版本目录，沿用本项目的应用 ID 和本机签名配置。安装时由 Android 系统确认。[本轮 APK](../dist/android/0.2.5-build17/NovelEditor.apk) · [发布目录和操作](dev.md#客户端版本与手动发布)

已核对 `app.noveleditor.shimo`、versionCode 17、versionName 0.2.5 和联网权限。本地 APK 使用现有调试签名，v2/v3、与 build 14 的证书一致性以及 16 KB 对齐均通过。已验证模拟宿主的更新操作和 HTTP 下载。OPPO 真机的覆盖安装及启动结果见下，手机浏览器下载流程待验。

17:30（UTC+8）已从生产服务完整下载 build 17 APK，分段请求返回 HTTP 206。公网包与本轮本机签名包均为 49,308,327 字节，SHA-256 为 `d482dacd10c53f19e8e1c177013a4bbbf35a213949cbbd13609bd3bc1a7ac134`。[公网校验记录](curr_update.md#三端更新上线)

17:39（UTC+8）已在 OPPO PLS120（Android 16）通过 `adb install -r` 从 build 9 保留数据升级至 build 17。手机上的 APK 摘要与上面的公网包一致。启动后书架显示 `v17 · 261208_1656`，两本可见作品的章节数和字数与安装前相同。[实机覆盖安装记录](curr_update.md#android-真机覆盖安装)

0.2.4 / build 14 继续使用本机配置的 HTTPS 地址。Android 登录后凭据保存在 Keystore，服务端为移动设备保留会话。升级前仍有效的 Android 会话会自动沿用。已核对版本、网络许可和 arm64-v8a，v2/v3 签名、与 build 13 的证书比对及 16 KB 对齐均通过。已验证模拟 Android 宿主的登录与离线恢复，APK 安装、强退重开及实机联网待验。[build 14 APK](../dist/android/0.2.4-build14/NovelEditor.apk)

```powershell
node scripts/package-android.mjs --name NovelEditor --out dist/android/0.2.4-build14 --abi arm64-v8a
```

0.2.3 / build 13 已按本机 `.env` 的新域名重新打包，书架登录后显示当前用户名。已核对成品内的 HTTPS 地址、主机许可、联网权限和 arm64-v8a 架构。v2/v3 签名与 16 KB 对齐验证通过，签名证书与 build 12 相同。此次完成构建与模拟宿主交互验证，待 Android 实机安装和联网验收。[build 13 APK](../dist/android/0.2.3-build13/NovelEditor.apk)

```powershell
node scripts/package-android.mjs --name NovelEditor --out dist/android/0.2.3-build13 --abi arm64-v8a
```

0.2.2 / build 12 调整服务端限流与证书配置。Windows 已构建并核对本地 APK，客户端只使用所选环境的连接地址。包内容通过 Token 隐私检查，签名沿用 build 11，16 KB 对齐通过。既有客户端可以继续连接同一域名，本轮未安装到手机。[build 12 APK](../dist/android/0.2.2-build12/NovelEditor.apk)

从 0.2.1 / build 11 起，在本机 `.env` 设置 `SYNC_DOMAIN` 和 `SYNC_PORT` 后再打包。脚本只把客户端需要的 HTTPS 入口及主机许可写入原生包。若准备分发公开示例，可将 `NOVEL_ENV_FILE` 指向 `.env.example`。测试服务器、DNS Token 和 SSH 参数无需打包。

build 11 已生成 arm64 APK，包含新版账号表单和联网权限。v2/v3 签名通过，签名证书与 build 10 一致，16 KB 对齐检查通过。本轮未在手机安装。[本地 APK](../dist/android/0.2.1-build11/NovelEditor.apk)

```powershell
node scripts/package-android.mjs --name NovelEditor --out dist/android/0.2.1-build11 --abi arm64-v8a
```

Windows 本地已生成 [0.2.0 / build 10 APK](../dist/android/0.2.0-build10/NovelEditor.apk)，49,304,231 字节，SHA-256 为 `1a4e9fa2ca84538ad64b6e0b08854d0b1bde303ed557e6dcb64a8e3e2403c2db`。包含账号页、分账号私有文件存储和 Android Keystore 凭据桥接。文件清单确认 `app.noveleditor.shimo`、arm64-v8a 和 `android.permission.INTERNET`。v2/v3 签名、沿用的签名证书及 16 KB 对齐已通过。原手机仍记录为 build 9，本轮没有安装到个人手机。账号凭据的实机保存、强退恢复和公网 TLS 尚待实机验收。[签名结果](../dist/android/0.2.0-build10/signature.txt) · [包清单](../dist/android/0.2.0-build10/manifest.txt)

```powershell
node scripts/package-android.mjs --name NovelEditor --out dist/android/0.2.0-build10 --abi arm64-v8a
```

## 2026-11-26 0.1.7 build 9 正式覆盖安装

最终手机清理：按用户“不继续测试、只保留正式版”的要求，已卸载唯一剩余的开发宿主 `com.longbridge.nsh.host`（`Success`）；相关安装清单仅剩 `app.noveleditor.shimo` **0.1.7 / build 9**，独立 QA 包此前已卸载。正式应用及作品、手机/电脑备份、电脑历史 APK 归档均保留，未执行新的功能测试。清理证据在 `test-results/android/cleanup-20261126/`；剩余未验事项不再主动继续。

同日安装后补充验收：独立 `app.noveleditor.autosaveqa017` 使用与本包相同的生产保存逻辑及 Java 后端，真实前台 60 秒（含持续输入及实际软键盘提交）、未满期限页面返回/系统返回、4 次强制停止后的正文与位置核对全部通过。正式 APK 和用户作品未改动，QA 包已卸载。[完整报告](../test-results/android/autosave-20261126/verification.json) 与 [最新进度](curr_update.md#2026-11-26) 补充了本节早期的定时保存待验项；后台调度、组词中途及其他未验交互保持各自边界。

最终交付 **0.1.7 / build 9**：[NovelEditor.apk](../dist/android/0.1.7-build9/NovelEditor.apk)，**49,291,943 字节**，SHA256 `bf06f582d23fb88e856fe43f2442eb886cdcadf793a11d478625bea5b0f4d9dc`。OPPO PLS120 / Android 15 已通过 `adb install -r` 保留数据覆盖安装，手机版本与实际 base.apk 哈希均核对一致；没有卸载、清空正式应用或导入替代稿件。

应用 ID 仍为 `app.noveleditor.shimo`，API 26+/目标 35、arm64-v8a、数据版本 4 与既有 Debug 签名保持。v2/v3 签名及 16 KB 对齐通过，证书 SHA256 `f503f22613bcca9afc28fbb4d61a61393a2edef15d40ff7fc0db996fa0b10d94`。随包保留 [构建信息](../dist/android/0.1.7-build9/build-info.json)、[签名](../dist/android/0.1.7-build9/signature.txt)、[对齐](../dist/android/0.1.7-build9/alignment.txt)、[清单](../dist/android/0.1.7-build9/manifest.txt)。

### 完整备份与授权顺序

旧 0.1.5 的完整 JSON 超过 8 MiB 导出限制，复制到 Android 剪贴板又触发 Binder 大小异常。用户明确同意临时方案后，先覆盖安装同版本、同签名的导出修复包，再导出/核验完整备份，最后安装新版。临时包只改变 Java 文件上限 8→64 MiB 及提示，APK 其他载荷（除 DEX/签名外）与原版逐项一致；原正文、历史和存储逻辑未变。源码差异、载荷检查、临时 APK 及签名证据保留在 `test-results/android/install-0.1.7/export-bridge/`。Android 大备份应使用文件导出，本次没有将大文本剪贴板故障记为已修复。

- [升级前完整备份](../backups/2026-11-26_update-0.1.7/pre-update-workspace.json)：**10,160,353 字节**，SHA256 `c99b932cd188ea50d1dee13fedff8688479ea1fe1f424ca87c07ddf4dcc0500f`；手机 `/sdcard/NovelEditor-before-017-20261126.json`。
- [额外正文 HTML](../backups/2026-11-26_update-0.1.7/pre-update-manuscript.html)：278,183 字节，SHA256 `758879ea030066925ead606e970e719e1d795a1b5c7a085e3d979b8d5c434244`；与完整 JSON 生成的主作品 HTML 逐字一致。
- [首次升级后备份](../backups/2026-11-26_update-0.1.7/post-update-initial.json)：8,839,309 字节，SHA256 `8e4ad691d5bbb22d754d480aaf00ed5cdf2671e1a9e069f0ce3c16b0c740a7d0`；手机 `/sdcard/NovelEditor-after-017-initial-20261126.json`。
- [实际保存并重开后备份](../backups/2026-11-26_update-0.1.7/post-update-reopened.json)：**8,839,309 字节**，SHA256 `9e17088ca994ff493c06fea1072a6b0cbd5bdf0b92c294b758a72ba84f64df50`；手机 `/sdcard/NovelEditor-after-017-reopened-20261126.json`。
- 三份 JSON 的手机/电脑 SHA256 分别一致。[升级前报告](../backups/2026-11-26_update-0.1.7/verification-before.json)、[首次升级核验](../backups/2026-11-26_update-0.1.7/verification-initial.json)、[保存重开核验](../backups/2026-11-26_update-0.1.7/verification-reopened.json) 均通过。完整工作区仅有授权的现有正文缩进及历史保留变化，重开与首次升级数据完全相等（备份外层导出时间不同）。

主作品保留 **30 章、74,377 字**，6 个段落补齐两格：第 10、13、16、24 章各 1，第 27 章 2。当前非空正文全部检查通过；历史按时间从 15 条保留最近 10 条，原 15 条在升级前备份中完整保留。第二本空测试作品、1 条已删除作品、格式/批注、笔记、标题/顺序及写作位置都逐字段核验。保存验证使用主题暗→亮往返，显示已自动保存后强制停止并重开，再次完整导出比对；未插入测试文字到正式稿件。

### 实机发现与修复

原 build 8 首次启动报 `native filesystem unavailable on this platform`，原因是 NSH 0.5.1 Android 不支持 `fs/promises`；失败在旧键迁移之前，旧数据仍在。build 9 新增 `workspace.file` Java 桥接，固定使用 `activity.getFilesDir()/workspace-v2/`，复用 TS 分块/回读校验流程，写后同步并原子发布索引。默认 NshDev 不包含此桥接，不能替代定制 APK 的存储验证。build 7/8 不作为 Android 可用版本交付，旧包保留为阶段证据；迁移成功后仍不能直接降级旧版读取。

95 项 Node 单元（包含 JDK 文件适配器）、NSH 类型/Web 编译与 Java/DEX 检查通过。独立定制 Android QA 完成旧稿迁移、缩进、12→10 历史、9,100,000 UTF-8 字节正文写入/替换/回读及进程重启，两个 PASS 已确认，QA 包已卸载。正式应用原生预览/缩进/保存状态截图已查看，当前进程日志未匹配到崩溃或保存错误。日志、截图与核验脚本位于 `test-results/android/install-0.1.7/`。

本轮实际大文件 SAF 导出通过，尚未实机测试 64 MiB 极限或大文件导入；60 秒真实输入计时、跨章新缩进/空章确认交互仍是独立待验项，之前无界面结果不能代替 Android 交互验收。复现构建：

```powershell
node scripts/package-android.mjs --name NovelEditor --out dist/android/0.1.7-build9 --abi arm64-v8a
```

## 2026-11-26 0.1.7 段首缩进修复

以下保留 build 8 构建阶段记录。随后实机发现 Android 文件系统不可用，最终已由上节 build 9 修复并安装；本节及更早记录中的未安装状态不代表最终状态。

最新构建 **0.1.7 / build 8**：[NovelEditor.apk](../dist/android/0.1.7-build8/NovelEditor.apk)，**49,291,943 字节**，SHA256 `3ed91fbc4504b788396806bd32c81d9d4beaa346c47ec2dff5c0b99ab9d6700c`。包含 0.1.6 全部调整，另修复选区未包含原前缀时「移动到上一章/下一章」缺少两格缩进，并在首次读取旧工作区时一次性修复现有正文。

应用 ID、Debug 签名、API 26+/目标 35、arm64-v8a 及数据版本 4 保持；新增兼容字段 `manuscriptIndentRepair: 1` 记录修复完成，后续手动删缩进不被反复补回。原文格式/批注/笔记和历史原稿保留，当前光标/选区按新增空格映射。空白段、标题、代码与软换行不额外缩进。

已通过 v2/v3 签名、16 KB 对齐、版本清单检查。证书 SHA256 为 `f503f22613bcca9afc28fbb4d61a61393a2edef15d40ff7fc0db996fa0b10d94`；[构建信息](../dist/android/0.1.7-build8/build-info.json)、[签名](../dist/android/0.1.7-build8/signature.txt)、[对齐](../dist/android/0.1.7-build8/alignment.txt)、[清单](../dist/android/0.1.7-build8/manifest.txt) 随包保存。构建命令：

```powershell
node scripts/package-android.mjs --name NovelEditor --out dist/android/0.1.7-build8 --abi arm64-v8a
```

本轮 94 项 Node 单元、37 项相关无界面交互、Windows 生产文件后端 1 项及生产 Web 修复/刷新/手动删缩进保持均通过，已查看 Web 手机视口截图；详见 [进度记录](curr_update.md#2026-11-26)。旧 0.1.6 与 0.1.5 安装包保留。**尚未覆盖正式手机，也未修改手机当前作品**；实际正文将随升级后的首次打开修复，Android 实机迁移/显示/输入法待验。升级前仍应留存最新完整备份；0.1.6 引入的每本作品/已删除区各 10 条历史规则继续生效。

## 2026-11-26 0.1.6 存储升级与历史上限

已构建 **0.1.6 / build 7**：[NovelEditor.apk](../dist/android/0.1.6-build7/NovelEditor.apk)，**49,291,943 字节**，SHA256 `c4aa5f3a0a3e0d5f402fc23f55c8af4d242076fc6e1d6ee9a1d04ddac0338788`。包含原生私有文件存储 / Web IndexedDB、每本作品最近 10 条历史、已删除作品区另 10 条、保存重试与真实反馈，以及正文清空后的删除确认。旧 [0.1.5 APK](../dist/android/NovelEditor.apk) 保留，正式手机仍为 0.1.5，未覆盖安装或修改作品。

应用 ID `app.noveleditor.shimo`、API 26+、目标 API 35、arm64-v8a 与数据版本 4 保持。已通过 v2/v3 签名、16 KB 对齐及清单检查；沿用 Debug 证书 SHA256 `f503f22613bcca9afc28fbb4d61a61393a2edef15d40ff7fc0db996fa0b10d94`。[构建信息](../dist/android/0.1.6-build7/build-info.json)、[签名](../dist/android/0.1.6-build7/signature.txt)、[对齐](../dist/android/0.1.6-build7/alignment.txt)、[清单](../dist/android/0.1.6-build7/manifest.txt) 随产物保留。

迁移先读取并校验旧 Storage（支持旧 JSON 与共享章节封装），按规则保留最近历史，写入私有 `workspace-v2/` 并回读一致后才将旧键替换为迁移标记。新文件损坏/缺失时报错，不用空稿或过期旧稿覆盖；支持读取重试和原始数据导出。工作区总容量不再受 5 MiB 限制，仍取决于设备空间/内存；分块写入不等于断电零丢失。旧 APK 不能识别新位置及迁移标记，升级后不支持直接降级读取。

**历史数量变化会在首次升级时生效**：每本作品的手动和自动历史合计保留 10 条，已删除作品区另 10 条，超过部分移除。需要长期保留的旧记录应先在旧版下载或导出完整备份。Android SAF 单次文件导入/导出上限由 8 提至 64 MiB（UTF-8 字节），取消与错误处理保留；大文件边界尚未实机验收。Web 备份解析/选择同为 64 MiB，Windows 单文件导出仍限 8 MiB，超出可复制完整备份保存文本。

验证包括 Node 单元、66 项无界面交互、Windows 原生后端超过 8 MiB 读写、实际浏览器 IndexedDB 的大数据/中断/配额故障/重新打开，以及生产 Web 迁移和历史 HTML 下载；详细数量及证据见 [当日进度](curr_update.md#2026-11-26)。Android Java/DEX 编译通过。Android 存储用例在手机 NshDev 安装确认处等待用户操作，未计为实机通过；正式应用升级迁移、空章确认、输入法和新增 SAF 边界均待实机验收。

复现打包（项目根目录）：

```powershell
node scripts/package-android.mjs --name NovelEditor --out dist/android/0.1.6-build7 --abi arm64-v8a
```

正式更新前先导出最新完整备份，保留原应用数据覆盖安装，再核对当前正文/格式/批注、笔记、位置和按规则保留的历史。由于本次有明确历史裁剪，不能把“所有旧历史仍完全相等”作为升级后的预期。

本次收尾时已停止等待手机安装的测试进程；待用户在系统界面确认 NshDev 后，重新执行 `npm.cmd run test:storage:android`。该存储用例只使用虚构作品与独立测试数据目录，不读取正式拾墨数据。

同日较早阶段仅完成去重、保存反馈与空章确认，尚未扩大 Storage 或打包；该阶段记录保留在 [修复记录](amend.md#2026-11-26)，现状以上述最终调整为准。

## 2026-11-23 0.1.5 正式覆盖安装

当日交付为 **0.1.5 / build 6**：[NovelEditor.apk](../dist/android/NovelEditor.apk)，**49,283,751 字节**，SHA256 `8afa983cac0e6150497e934251f03fe122a4386df1a9f65c9ccac7bbf2e3453c`。包含本日选区字数、动态键盘、退格/拖选优化及 60 秒自动保存/离页补存。应用 ID `app.noveleditor.shimo`、API 26+、目标 API 35、arm64-v8a 与数据版本 4 保持不变。

沿用本机 Debug 证书（SHA256 `f503f22613bcca9afc28fbb4d61a61393a2edef15d40ff7fc0db996fa0b10d94`）；v2/v3 签名、16 KB 对齐和清单检查通过。旧 0.1.4 / build 5 APK、构建/安装记录已保存在 `dist/android/0.1.4-build5/`；当前版本与校验清单在 `dist/android/build-info.json`、`SHA256SUMS.txt` 和 `NovelEditor.apk.sha256`。

用户明确要求覆盖更新后，先完成最新备份，再对 OPPO PLS120 / Android 15 执行 `adb install -r`，返回 `Success`；手机确认 versionName 0.1.5 / versionCode 6。冷启动及停止该应用后的重开均 `Status: ok`。没有卸载、清空应用或导入替代数据。

### 本次最新备份与数据核验

- [更新前完整备份](../backups/2026-11-23_update-0.1.5/pre-update-workspace.json)：6,077,378 字节，SHA256 `e004a6cee6dbf207eaac4e5d2cc9afff32deeb3104ae2afd61cae53c84864158`；手机保留 `/sdcard/NovelEditor-before-015-20261123.json`。
- [更新重开后完整备份](../backups/2026-11-23_update-0.1.5/post-update-reopened.json)：6,077,378 字节，SHA256 `03514a39ff48dd8de0262a6ec58a574435dc47faa62c2cabe2bd0d9a3c41141d`；手机保留 `/sdcard/NovelEditor-after-015-20261123.json`。
- 两次手机/电脑文件校验值分别相同。[逐字段核验报告](../backups/2026-11-23_update-0.1.5/verification.json)确认整个 workspace 完全一致，包括正文富文本、章节标题/顺序/备注/批注、其他分区、全部历史、已删除记录、主题和写作位置。备份外层导出时间不同，不影响内容相等。
- 主作品《还没想好叫什么名字》已写至 **30 章、74,345 字、10 份历史**；另有空“测试”作品及 1 份已删除作品正文。第十五章 `3515/3688` 选区保留。

正式编辑页已恢复原选区，显示“选中 146 字”；真实键盘打开/关闭后该计数及章节/全书字数不变，最后键盘关闭。已查看原生编辑与键盘截图；当前进程日志未见匹配的致命异常/崩溃。证据在 `test-results/android/install-0.1.5/`。本阶段未在正式作品插入测试文字，60 秒保存的 Android 实机计时与后台调度仍待验；本日已有 66 项单元、53 项无界面、2 项 Windows 布局及前期独立 QA 输入/拖选结果见 [进度记录](curr_update.md#2026-11-23)。

## 2026-11-23 原生编辑补丁验证，尚未发布 APK

以下保留当日正式发布前的阶段记录；最终 0.1.5 安装与数据保护结果以上节为准。

同日后续源码将正文自动保存改为每 60 秒合并写入，并在离开正文编辑页时立即补存；新增“待自动保存”状态。该调整已通过单元、无界面交互及 Windows 原生布局检查，尚未进行 Android 实机计时验收，也未进入下面的正式 APK 或本节先前的独立 QA APK。后续打包验收应包含持续输入满 60 秒、未满 60 秒返回、光标/格式恢复及重启；不要在仍显示“待自动保存”时强杀应用作为离页保存通过的依据。

源码新增 `editor.keyboard` 宿主能力及不失焦键盘开关、隐藏富文本输入退格路由/65 ms 最短间隔。`EditorInputPolicy.java` 保存可独立测试的退格策略，`input-box-methods.java.inc` 由固定版本打包脚本注入 InputBox，继续保留上游哈希校验。

可从项目根目录运行 `node scripts/package-android.mjs --check-native`，只编译/校验定制 Java 与 DEX，不替换下面已发布 APK。本轮该检查和本地 JDK 策略测试通过。用户授权设备后，另打包安装 `test-results/android/editor-20261123/EditorQA23.apk`，应用 ID 为 `app.noveleditor.editorqa23`，仅预置虚构数据；在 OPPO PLS120 / Android 15 验证键盘切换保留反选、单次/连续软键盘退格、拼音组词和长选区贴边拖动，详见 [本轮进度](curr_update.md#2026-11-23)。

本轮没有替换正式 APK 或安装到正式应用；正式作品未被读取、导入、清空或覆盖。实际已发布版本仍为下面的 **0.1.4 / build 5**，校验值不变。后续正式发布需更新版本/构建号并按用户安排保全届时最新作品；本轮一部设备、一种输入法的验证不能代替全部组合验收。

本轮完成后已卸载独立 QA 应用并清理手机临时 XML，保留本地测试 APK、截图及 UI 树供复查。正式应用版本只读复核仍为 0.1.4 / build 5。

## 2026-11-19 章节编辑修复与正式更新

当前交付为 **0.1.4 / build 5**：[NovelEditor.apk](../dist/android/NovelEditor.apk)，**49,283,751 字节**，SHA256 `2cbc3d25575046ac41f4665d233b3c88ad6adb26e442d59dab15c9601c6959e8`。应用 ID `app.noveleditor.shimo`，API 26+、目标 API 35、arm64-v8a，沿用本机 Debug 证书（SHA256 `f503f22613bcca9afc28fbb4d61a61393a2edef15d40ff7fc0db996fa0b10d94`）。签名 v2/v3 和 16 KB 对齐通过；旧 0.1.3 APK/记录保存在 `dist/android/0.1.3-build4/`。

2026-11-19 18:53（Asia/Singapore）已通过 `adb install -r` 保留数据覆盖安装，返回 `Success`；手机确认 versionName 0.1.4 / versionCode 5。冷启动和停止该应用后的重开均 `Status: ok`，已查看正式第十五章原生页面。包含固定末尾新章、可删除缩进、单一正文菜单/关闭键盘后选区拖动、贴边自动滚动及相邻章移动。测试范围见 [当日进度](curr_update.md#2026-11-19)。

### 最新正式工作区备份与核验

- [更新前完整备份](../backups/2026-11-19_1847_update-0.1.4/pre-update-workspace.json)：1,836,457 字节，SHA256 `d77a4cde5ea1ae0232e9473f7058eb8d84fbc031cfac38944074a5ec8cd3a83a`。手机另存 `/sdcard/NovelEditor-before-014-20261119.json`。
- [更新并重开后备份](../backups/2026-11-19_1847_update-0.1.4/post-update-reopened.json)：1,837,033 字节，SHA256 `0819e1c965db15308f8f47edefea7562262bd1682629e9249424dccf5990872b`。手机另存 `/sdcard/NovelEditor-after-014-20261119.json`。
- [逐字段核验报告](../backups/2026-11-19_1847_update-0.1.4/verification.json)：主作品 15 章、35,540 字、5 份历史；另有空测试书和 1 份已删除作品正文。更新后整体工作区与更新前相同，仅当前章节新增可编辑缩进标记 `editableIndent: true`，光标位置也完全一致。既有正文/格式/批注、笔记、历史和已删除记录均未改动。
- 文件保存为异步操作，必须等待应用报告成功/文件非空并验证 JSON 后再认为备份完成；本轮首次即时拉取遇到暂时空文件，等待完成后重新拉取并与手机 SHA256 比对通过。
- 构建清单、签名/对齐、安装/启动/重开日志及构建信息存于 `dist/android/`；本轮独立实机测试证据位于 `test-results/android/editing-20261119/`，真实作品备份不作为可清理缓存。

### 原生实现及验收限制

继续使用 `npm.cmd run package:android`。新增 InputBox 补丁仅针对隐藏正文输入抑制系统浮动菜单，笔记与普通输入框保留原生操作；`editor.cursorTap` 允许明确的短按定位唤起键盘，拖手柄/布局更新不主动唤起。所有上游 Java 仍校验固定 Git blob，定制 DEX 随源码指纹缓存。默认开发宿主不包含这些补丁。

本轮 56 项单元和 45 项无界面交互通过；真实软键盘退格、关闭后选择/贴边滚动、单菜单、双向跨章移动及追加章节在 OPPO PLS120 竖屏验证。测试应用已卸载，仅保留正式拾墨。其他机型/输入法、完整横竖屏及 Windows 原生渲染未在本轮验收。

## 2026-11-18 编辑修复与新版 APK

当前源码已打包为 **0.1.3 / build 4**，产物 [NovelEditor.apk](../dist/android/NovelEditor.apk)，49,279,655 字节，SHA256 为 `06f0983fb48699525040a7c0096e80e567aea64ce22454ba951284633423b619`。最低 API 26、目标 API 35、arm64-v8a，沿用本机 Android Debug 证书；v2/v3 签名与 16 KB 对齐检查通过。旧产物及当日安装记录保存在 `dist/android/0.1.2-build3/`。

**正式应用已覆盖安装，六章恢复完成**：2026-11-18 18:34:42（Asia/Singapore）按用户明确指令执行 adb install -r，Success；手机为 0.1.3 / build 4，冷启动和进程重开均正常。随后通过系统文件选择器追加导入原六章恢复包一次，原作品与空“测试”书均保留。当前打开导入版本的第六章；书架存在两本同名目标作品，原书作为安全副本保留。

新版包含选区近端拖动优先、单击定位保留键盘、正文两字缩进、全本替换确认及四分区编辑工具栏“存为历史”。正文缩进会在读取/输入/粘贴/导入/恢复时规范化；原始历史与留存备份保持原样。验证及边界见 [本日进度](curr_update.md#2026-11-18) 和 [功能说明](function.md)。

### 本次六章恢复核验与留存

安装前补存旧版完整备份，确认目标作品与 17:30 原稿完全一致。导入后及进程重开后分别从正式手机应用导出并回读 JSON，六章富文本结构、正文、标题、顺序、备注及批注全部与规范化缩进后的原稿一致；6 章共 **22,297 字**。原 **1 份六章历史快照**（2026-11-18 16:20:21）除新 ID 外全部字段完全一致，保留原始缩进/格式。重启前后所有作品和历史深度一致，不仅比较字数。

- [安装/恢复清单](../backups/2026-11-18_1832_install-and-restore/recovery-manifest.json)、[首次核验](../backups/2026-11-18_1832_install-and-restore/verification-initial.json)、[重启后逐章核验](../backups/2026-11-18_1832_install-and-restore/verification-reopened.json)。
- [安装前完整备份](../backups/2026-11-18_1832_install-and-restore/pre-update-workspace.json)：381,411 字节，SHA256 aed3e71b6d9bfdd35f6f216f4ba444e78e08991d07ff39f25422530cc4dcae72。
- [首次导入后备份](../backups/2026-11-18_1832_install-and-restore/post-import-initial.json)：765,881 字节，SHA256 b9771a8d5e904c56e93930c1ca06962cf021834806072eb07899695e09fc3f5a。
- [重启后完整备份](../backups/2026-11-18_1832_install-and-restore/post-import-reopened.json)：765,882 字节，SHA256 69c39951788c7eacb12675f3bae4c02b9cef37fd654462e2bedcb58e73189742。两次文件包含导出时间/当前章位置差异，作品及历史内容完全相同。
- [本轮压缩副本](../backups/2026-11-18_1832_install-and-restore.zip)：415,890 字节，SHA256 795cd4509eea0c33b80768935aa5613aec6d882e9661a49d3607e8da43eb2ea0；另存 C:\Users\LX\Documents\NovelEditor-Backups\2026-11-18_1832_install-and-restore.zip，两份一致。原 17:30 备份及其外部 ZIP 均未覆盖。
- 手机 Download 目录保留原恢复包 NovelEditor-six-chapters-20261118-1832-restore.json 和两次恢复后备份。验证日志/原生截图位于 test-results/android/install-0.1.3/；临时离线读取工具已卸载。

本轮验收覆盖安装、真实作品恢复、原生显示及进程重开；没有更改代码、重跑单元/无界面测试，也不扩大为所有机型/输入法验收。

### 安卓文件保存与迁移

- “导出 → 下载完整备份”打开系统保存窗口，选择“下载”等目录并保存 JSON；公共目录文件不依赖应用内部存储。分区导出和“历史 → 下载”同样可保存 HTML。
- 跨设备/版本迁移用 JSON，在目标端“书架 → 导入作品 → 选择备份文件 → 校验并导入”；原有作品保留，导入追加新 ID。数据格式仍为版本 4，兼容 1–4；未来版本应保留此兼容规则，不能以当前测试保证未知未来实现。HTML 供阅读，不作为完整备份导入。
- 当日 0.1.3 的 UTF-8 文件读写上限为 8 MiB；0.1.6 已增至 64 MiB，见本文最新记录。导入支持 UTF-8 BOM，读取失败不变更数据。取消保存/选择不报告成功。长 JSON 输入框固定高度，确认按钮可到达。
- 实现采用安卓 [Storage Access Framework](https://developer.android.com/training/data-storage/shared/documents-files) 的 ACTION_CREATE_DOCUMENT / ACTION_OPEN_DOCUMENT，由用户选定文件，不申请所有文件访问权限。

### Android 定制打包

从项目根目录加载 `. .\scripts\dev-env.ps1` 后，执行 `npm.cmd run package:android -- --name NovelEditor --out dist/android --abi arm64-v8a`。脚本自动发现项目 JDK/SDK；直接调用 ADB 等工具时加载 `. .\scripts\android-env.ps1`。

[package-android.mjs](../scripts/package-android.mjs) 按 [固定清单](../native/android/runtime-sources.json) 校验 NSH 0.5.1 的 52 个 Java 源文件，接入 [原生桥接](../native/android/NovelEditorFiles.java)，并为编辑页修正 ScrollBox 的键盘点击拦截；javac/D8 生成独立 DEX，再走原 CLI 的签名打包流程。上游 runtime 和原生 .so 不变；版本/哈希不匹配即失败。首次需要下载固定版本官方源码，随后复用校验后的本地缓存。普通 NSH 开发宿主不含该 Java 桥接，不能用其文件不支持提示判断独立 APK 的状态。

## 2026-11-18 六章作品备份与待恢复

本小节记录 17:30 的备份阶段：当时只备份数据，未修复下载、重新打包、覆盖安装或执行导入；之后的开发见上方新版记录。备份时手机为 `app.noveleditor.shimo` **0.1.2 / build 3**，现已按用户明确指令更新为 0.1.3 / build 4。用户要求在今天工作结束、新版 APK 安装完毕，且明确发出“导入备份”指令后，再恢复《还没想好叫什么名字》。恢复状态：**已于 2026-11-18 按用户明确指令完成**，核验结果见上方安装恢复记录。

备份时间为 **2026-11-18 17:30:10（Asia/Singapore）**。六章正文共 **22,297 字**（应用字数规则），附带原有的 **1 份六章正文历史快照**。JSON 保留完整富文本、标题、章节顺序、备注、批注、移动序号及作品其他字段；本次作品的人设、待定条目和大纲为空。

| 顺序 | 章节标题 | 字数 |
| --- | --- | ---: |
| 1 | 考公相亲是每个西水人的最终归宿 | 1,115 |
| 2 | 关于谢春红的二三事（上） | 3,894 |
| 3 | 关于谢春红的二三事（下） | 4,296 |
| 4 | 出师未捷 | 4,379 |
| 5 | 你看她的眼神，和看别人不一样 | 4,242 |
| 6 | 我们的名字 | 4,371 |

本地留存位置（作品文件已排除 Git，不放入构建清理目录）：

- 优先恢复包：[novel-six-chapters.json](../backups/2026-11-18_1730_before-update/novel-six-chapters.json)，380,645 字节，仅包含目标作品及其历史，SHA256 为 `ddbf9a6b8689d87ca8fd83e971127b568bc05cf1ff3767df227921198039acb9`。
- 手机原始完整备份：[workspace-full.json](../backups/2026-11-18_1730_before-update/workspace-full.json)，381,411 字节；还包含另一本空的“测试”作品。手机与电脑 SHA256 均为 `391a6aae2ac3f779eab67f14c8495c0748b9f0583fe5ade4d82d4116afdc8db6`。
- 可读正文：[TXT](../backups/2026-11-18_1730_before-update/manuscript.txt) / [HTML](../backups/2026-11-18_1730_before-update/manuscript.html)。恢复应使用 JSON，可读副本不替代完整数据。
- 逐章及文件核验：[manifest.json](../backups/2026-11-18_1730_before-update/manifest.json) / [SHA256SUMS.txt](../backups/2026-11-18_1730_before-update/SHA256SUMS.txt)。逐章保留原始结构、正文文本和去除导入 ID 差异后的内容校验值。
- [本地压缩副本](../backups/2026-11-18_1730_before-update.zip)，以及仓库外副本 `C:\Users\LX\Documents\NovelEditor-Backups\2026-11-18_1730_before-update.zip`，均为 242,414 字节，SHA256 为 `7596b082785e0c2c24ad0b627609fb0d2ced64f4424b50ab0827bc5c15d78490`。仓库外 ZIP 的六个文件已逐个读取并与原文件核对；两份副本位于同一电脑，不代表异机或云备份。

提取方式：通过真实应用“复制完整备份”获取数据。安装包不可 `run-as`，界面文本读取也在 100,000 字符处截断，因此未将截断文本作为备份；临时使用独立、无联网权限的 `app.noveleditor.backupreader` 在前台将剪贴板转存，再用 ADB 原字节读取。已核对完整 JSON 为 279,741 个 UTF-16 字符，解析后原工作区不变；仅作品恢复包与原书全部字段深度一致。临时工具及手机临时 UI XML 已移除，拾墨及作品保留，返回应用后仍显示全书 22,297 字与“已自动保存”。过程证据和临时工具源码位于忽略的 `test-results/backup-recovery/`，后续恢复不依赖该临时目录。

恢复约束（本次已满足，后续再次恢复仍应遵循）：

1. 必须等到新版 APK 安装完成且用户明确下达导入指令；不得提前导入，也不自动卸载含作品的应用。本次用户已明确要求恢复，安装和导入均已完成。
2. 更新或恢复前重新备份手机当时数据，另建时间目录；若 17:30 后继续写作，先比较并保存新内容，不把本次快照视为最新稿。
3. 校验上述 JSON 和清单，确认新版支持工作区版本 4；优先使用仅含目标作品的恢复包。现有导入会追加作品并重建 ID，原有作品保留，须检查同名作品避免重复导入，不直接覆盖应用存储。
4. 恢复后核对六章顺序、标题、每章正文及富文本、备注、批注和历史快照。正文应为上述各章字数及总数，并用逐章文本哈希/规范化内容校验排除仅字数相同但内容不同的情况；保存后重开应用再次检查。

17:30 备份阶段的验证边界：当时仅执行真实手机复制备份、原字节转存、模型解析及 ZIP 校验；当时未修复下载或进行新版导入。后续已完成下载修复、正式安装及真实六章恢复，最新结果见本页上方记录。

## 2026-11-17 最新独立 APK

- [NovelEditor.apk](../dist/android/NovelEditor.apk)：**0.1.2 / build 3**，应用 ID `app.noveleditor.shimo`，49,275,559 字节（约 47.0 MiB），`arm64-v8a`，最低 API 26、目标 API 35。包含当前功能清单的全部已实现功能，以及正文移动菜单、作品删除留存、横屏书架和批注的最新修复；工作区数据仍为版本 4。
- SHA256：`ac7cba67b83cddccb5d167f66066830ba88aaff570f351034330e1ef4ec77442`。沿用本机 Android Debug 证书，证书 SHA256 为 `f503f22613bcca9afc28fbb4d61a61393a2edef15d40ff7fc0db996fa0b10d94`；签名 v2/v3 与 16 KB 对齐检查通过。本包用于当前手机安装测试，未更换发布签名。
- 安装结果：2026-11-17 21:53（Asia/Singapore），OPPO A6 5G（PLS120，Android 15 / API 35）执行 `adb install -r` 返回 `Success`。旧版此前已按用户要求卸载，本次为独立应用新安装；手机包信息确认 `versionName=0.1.2`、`versionCode=3`。系统安装页联网检测失败后，通过“继续安装”完成安装。
- 启动验证：`com.longbridge.nsh.AppActivity` 冷启动成功；仅强制停止该独立应用后再次启动也成功，首页与“已自动保存”状态正常。实际查看 `test-results/android/apk-0.1.2-startup.png`，保存首次/重启 UI 树和各自进程日志，捕获日志中未见致命异常或原生崩溃。
- 本轮检查：NSH 类型检查、APK 构建、清单/签名/对齐及实机安装启动。此前横屏修复阶段的 46 项单元、32 项无界面交互、11 项实机自动化是既有功能验证，本次未重复执行，也未新增完整中文输入法/长正文或其他机型验收。
- 产物记录：`dist/android/build-info.json`、`NovelEditor.apk.sha256`、`manifest-info.txt`、`manifest-tree.txt`、`signature-verification.txt`、`install-log.txt`、`installed-package.txt`、`launch-log.txt` 与 `relaunch-log.txt`。此目录未纳入 Git。
- 数据与调试：保留 NSH 开发宿主及 QA 测试应用，原有 USB 转发和自动旋转设置保持不变。独立应用与开发宿主数据分开，新安装不会自动迁移宿主作品，可通过完整备份/导入迁移。本次结束时手机前台为独立应用。

下列记录保留各阶段的实际状态；“未打包”等表述属于当时阶段，当前独立 APK 已由上方版本替换。

## 较早构建与验证记录

**2026-11-17 正文移动独立实机验收：** 为保留正在运行的调试服务，使用本功能源码快照及预置测试作品构建 `IdeaMoveQA`，应用 ID 为 `app.noveleditor.ideamoveqa`，与正式应用和开发宿主分别存储数据。OPPO A6 5G / Android 15 上已验证长按/拖动后的移动按钮、删除前两条后接续第三条、应用进程重启后内容保留并继续第四条；修复 Android 系统菜单遮挡后，第五条也通过重启保留检查。详细步骤和边界见 [进度记录](curr_update.md#正文移入待定区实机验证与菜单修正)。

本次仅构建并安装独立测试包，常规 `dist/android/NovelEditor.apk` 没有更新。修正后测试包为 `test-results/android/idea-move-qa/menu-adjusted/IdeaMoveQA.apk`，SHA256 为 `52774019de8ce69811ff1ca89641f878d8e7e16478b71f0d2e87f36720c9a055`。首次安装由用户完成手机身份验证，修正包通过 `adb install -r` 保留测试内容；测试用 `am force-stop` 只针对 QA 包，不重启 8790 服务，也不安装、停止或清除开发宿主。测试应用暂留供复查；这不是正式发布包，不代表全部功能或其他机型验收通过。

**2026-11-17 横屏修复：** 已修复书架全部入口的滚动可达性、批注命中及关闭，增加长批注滚动与明确关闭按钮；横竖屏及连续旋转的验证结果见 [进度记录](curr_update.md#2026-11-17)。数据仍为版本 4，本次未重新打包独立 APK。

**2026-11-17 删除作品功能：** 当前源码增加书架左滑确认删除和独立的完整正文历史，数据版本升至 4，兼容版本 1/2/3。删除作品 4 项及原生展示/既有功能 3 项手机自动化通过，已检查 3 张新增竖屏截图；当时横屏问题尚待处理，现已由上方后续修复覆盖。本次没有重新打包独立 APK，手机已恢复端口 8790 的开发宿主会话。详细记录见下方功能调试历史及进度文档。

**2026-11-17 较早功能调试：** 待定条目、书架切换、两类条目左滑删除及正文批注浮层已在手机开发宿主验证，条目 5 项及批注/展示 2 项原生自动化通过，查看了 4 张原生截图。已恢复端口 8790 的开发会话。**本轮没有重新打包独立 APK**，下方的 APK 为同日较早构建，不包含这四项更新；当时源码使用数据版本 3，兼容版本 1/2。详细范围见 [进度记录](curr_update.md#2026-11-17)。

**2026-11-17 较早构建与实机调试：** 当时生成 [NovelEditor.apk](../dist/android/NovelEditor.apk)，包含人设分条和格式修复，49,263,271 字节；应用为 `0.1.1` / build `2`，应用 ID、ABI、最低/目标 API 及本机 Debug 证书与下方 2026-11-16 记录一致。当时 SHA256 为 `dafc234df6992fc8f2345e33f1ebe3df1861cf5c932b90acfa1c5faa7b0ddd43`，签名 v2/v3 和 16 KB 对齐检查通过；该路径现已替换为上方 0.1.2 包。

已连接 OPPO A6 5G（PLS120，Android 15 / API 35），普通 APK 覆盖安装返回 `INSTALL_FAILED_UPDATE_INCOMPATIBLE`，**确认该手机旧版与本机签名不匹配**。首次安装阶段保留旧应用，改用独立开发宿主启动项目；同日后按用户明确要求执行卸载并清除旧版数据，ADB 返回 `Success`，调试宿主保留，尚未重新安装独立 APK。详见 [实体手机热更新调试](#实体手机热更新调试)。本轮 29 项单元测试、13 项无界面交互测试及类型检查通过；已查看手机首页截图并检查启动日志，尚未验收真实输入法、键盘、选区及完整编辑流程。

**2026-11-16 本机验证结果：** 已初始化项目并升级到当日[最新稳定版 NSH 0.5.1](https://github.com/longbridge/nsh/releases/tag/v0.5.1)。已生成 [NovelEditor.apk](../dist/android/NovelEditor.apk)，49,259,175 字节（约 47.0 MiB），应用 ID `app.noveleditor.shimo`、版本 `0.1.1` / build `2`、`arm64-v8a`。实际 APK 清单为最低 API 26（Android 8.0）、目标 API 35。签名及 16 KB 对齐校验通过。构建信息和 SHA256 分别位于 `dist/android/build-info.json`、`dist/android/NovelEditor.apk.sha256`。

本机使用新生成的 `%USERPROFILE%\.android\debug.keystore`；证书 SHA256 为 `f503f22613bcca9afc28fbb4d61a61393a2edef15d40ff7fc0db996fa0b10d94`。没有历史 APK/密钥可比对，**不能保证覆盖安装原机器签名的旧版**；需要覆盖更新时应使用原密钥，不能直接卸载含有作品的应用。应用版本未因本次环境验证而递增，正式分发更新前需递增 build。

22 项单元测试、3 项通用无界面 UI 测试、4 项 Android 无界面交互测试、2 项 Windows 原生布局测试通过；另通过类型检查、原生/Web 构建、安装脚本重复执行，并实际查看 3 张原生布局截图。`adb devices` 无设备，本次未做 Android 实机安装、中文输入法或软键盘验收。

**2026-11-09 历史结果（原构建环境，NSH 0.4.0）：** 当时成功生成测试 APK（约 37.3 MB；本地路径现已由 2026-11-16 构建替换），应用 ID `app.noveleditor.shimo`，版本 `0.1.1` / build `2`，适用于 Android 9+ 的 `arm64-v8a` 设备。修复手机键盘遮挡、正文独立页面和触屏选区。使用与 0.1.0 相同的 Android Debug 测试签名，可覆盖安装同签名旧版；签名和 16 KB 原生库对齐校验通过。当前没有连接设备，尚未实机安装验证。构建信息和 SHA256 分别位于 `dist/android/build-info.json`、`dist/android/NovelEditor.apk.sha256`。`dist/` 未纳入 Git，其他机器需重新构建。

2026-11-16 本地工具已验证：Node.js `24.22.3`、npm `11.19.1`、NSH `0.5.1 (224d9a7)`，以及 Microsoft OpenJDK `21.0.13.0.2+1`、Command-line Tools `22.0`、SDK Platform API `35`、Build-Tools `35.0.1`、Platform-Tools `37.0.1`。后两节中的通用 Android Studio 安装方式可作为另一种环境选择；使用已配置的项目本地环境时，只需加载 `android-env.ps1`。

NSH 0.5.1 的 Android / Web runtime 改为独立组件，安装脚本分别执行 `nsh component add android` / `nsh component add web`，与 CLI 保持同版本。

本项目是纯 TSX 应用，入口为 `App.tsx`。NSH 将应用字节码与发行包自带的 Android runtime 合并，调用 Android SDK 构建工具生成 APK，无需创建 Gradle 工程，也无需安装 Rust / NDK。只有后续添加 Rust 原生扩展时才需要额外工具链。详见 [NSH 打包文档](https://nsh.dev/docs/packaging)。

## 项目本地安装方式

不需要 Android Studio 图形界面时，可使用仓库中的安装脚本。它安装 Microsoft OpenJDK 21.0.13、固定版本的 Google Command-line Tools，以及下文要求的 SDK 组件，全部保存在 `.tools/android/`。JDK 与 Command-line Tools 下载均校验固定 SHA256。来源：[Microsoft OpenJDK](https://learn.microsoft.com/en-us/java/openjdk/download)、[Android 官方工具下载](https://developer.android.com/studio)。

先按 [开发指南](dev.md#环境与初始化) 安装 Node.js/npm 和 NSH，并在当前终端加载 `dev-env.ps1`。阅读并同意 [Android SDK 许可](https://developer.android.com/studio#terms) 后执行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup-android.ps1 -AcceptAndroidSdkLicense
. .\scripts\android-env.ps1
```

`-AcceptAndroidSdkLicense` 表示同意下载和安装所需 SDK 组件的许可；首次运行时，在 SDK Manager 自身的 `Accept? (y/N)` 提示中输入 `y`。不传此参数时只准备 JDK，随后停止。脚本不修改系统 Java、持久 PATH 或系统执行策略；`-ExecutionPolicy Bypass` 仅影响本次 PowerShell 进程。`package:android` 和 `test:android` 在未显式设置 JDK/SDK 时自动加载项目本地路径；直接运行 `java`、`adb`、`sdkmanager` 时需加载 `android-env.ps1`。Java 8 不适合这套 SDK 工具。

也可通过 `npm.cmd run setup:android -- -AcceptAndroidSdkLicense` 调用同一脚本。本文带参数的 npm 命令使用 `npm.cmd`，避免部分 PowerShell/npm.ps1 组合丢失 `--` 参数分隔符。

## 1. 先确认 NSH CLI 可执行

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup.ps1
. .\scripts\dev-env.ps1
node scripts/nsh.mjs --version
node scripts/nsh.mjs component list
```

版本应为 `nsh 0.5.1 (224d9a7)`。项目工具位于 `.tools/nsh/`，无需全局安装 NSH。完成 Android 安装后 `component list` 应显示 `android` 和 `web` 为 installed。如果当前终端禁止点加载脚本，先运行 `powershell -NoProfile -ExecutionPolicy Bypass` 开启新会话。

**此前遇到的问题：** 2026-11-09 原机器首次执行未签名的 `nsh.exe` 时曾被 Windows 应用控制策略拦截；当时后续常规命令已成功完成检查、测试和 APK 打包，未修改安全策略。如果该错误再次出现，应由设备管理员按组织规则审核，或使用允许执行官方 NSH 的构建机器。`npm run build:web` 只能产出 Web 文件，不能替代 APK 打包。

## 2. 安装 Android SDK 与 JDK

安装官方 [Android Studio](https://developer.android.com/studio)，在 **SDK Manager** 中确认安装：

| 分类 | 组件 |
| --- | --- |
| SDK Platforms | Android 15 / API 35（`platforms;android-35`） |
| SDK Tools | Android SDK Build-Tools 35.0.1（勾选 Show Package Details 选择版本） |
| SDK Tools | Android SDK Platform-Tools（包含 `adb`） |
| SDK Tools | Android SDK Command-line Tools (latest) |

NSH v0.5.1 默认使用 API 35 构建，本次实际 APK 最低支持 Android 8.0 / API 26。它会选用 SDK 目录中版本最新的 Build-Tools；35.0.1 是该版本缺失工具时提示安装的版本。以上行为可核对 [v0.5.1 Android 打包实现](https://github.com/longbridge/nsh/blob/v0.5.1/crates/nsh-cli/src/android.rs)。

建议使用 Android Studio 自带的 JDK（通常在安装目录的 `jbr` 中），避免系统旧版 Java 与 SDK 工具不兼容。JDK 路径说明见 [Android 官方 JDK 配置文档](https://developer.android.com/studio/intro/studio-config#jdk)。

在当前 PowerShell 会话设置环境变量；如安装在其他位置，请替换为 SDK Manager 和实际安装目录显示的路径：

```powershell
$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\cmdline-tools\latest\bin;$env:Path"

java -version
keytool -help
adb version
Test-Path "$env:ANDROID_HOME\platforms\android-35\android.jar"
Test-Path "$env:ANDROID_HOME\build-tools\35.0.1\apksigner.bat"
```

最后两个检查应输出 `True`。如果已设置 `ANDROID_SDK_ROOT`，它应与 `ANDROID_HOME` 指向同一 SDK，避免混用。上述变量仅对当前终端有效；换终端后重新设置，或自行添加为用户环境变量。

已安装 Command-line Tools 时，也可以使用 SDK Manager 附带的命令补齐组件，并逐项阅读、接受适用的 SDK 许可：

```powershell
sdkmanager.bat 'platform-tools' 'platforms;android-35' 'build-tools;35.0.1'
sdkmanager.bat --licenses
```

这里沿用已实际验证可用的 `sdkmanager` 命令；Google 当前文档另提供了更新的 Android CLI 迁移说明。SDK Manager 图形界面也能完成上述安装。参考 [Android SDK Manager 文档](https://developer.android.com/tools/sdkmanager)。

## 3. 检查项目与 Android runtime

```powershell
npm test
npm run check:web
npm run check
npm run test:ui
npm run test:android:ui

Test-Path '.tools\nsh\runtime\android\release\classes.dex'
Test-Path '.tools\nsh\runtime\android\release\lib\arm64-v8a\libnsh.so'
```

`check:web` 检查 NSH Web 编译，不能替代 `check` 的原生类型检查；后者需要 CLI 可执行及 NSH 所需的 TypeScript 检查环境。若任一步失败，先解决错误。两个 runtime 路径应存在；若使用 `NSH_BIN` 指定外部 CLI，应检查其发行包旁边的 `runtime/android/release/`，不能只复制一个 `nsh.exe`。

`test:ui` 运行桌面行为的无界面测试，`test:android:ui` 运行 Android 平台的无界面测试；两者均不要求连接手机。已连接并授权测试设备后，可执行 `npm run test:android` 在设备上运行 Android 专用用例（会安装 NSH 测试宿主）。这与安装最终 APK 的手动验收是两个不同步骤。

应用信息由根目录 `nsh.json` 提供：

```json
{
  "name": "拾墨 · Novel Editor",
  "id": "app.noveleditor.shimo",
  "version": "0.1.2",
  "build": 3
}
```

这只是现有配置的相关字段，**不要用它覆盖整个 `nsh.json`**。正式分发前确定属于自己的唯一应用 ID；更新已安装应用时保持相同 ID、相同签名密钥，并递增 `build`。更改 ID 会成为独立应用，旧应用的数据不会自动迁移。可额外配置 `icon` 指向项目中的方形 PNG；不设置时使用默认图标。

## 4. 生成测试 APK

为方便定位输出，下面显式使用英文显示名和输出目录：

```powershell
npm.cmd run package:android -- --name NovelEditor --out dist/android --abi arm64-v8a
```

预期文件为 **`dist/android/NovelEditor.apk`**，覆盖绝大多数当前 64 位 ARM 手机。`--name` 同时影响应用显示名和输出文件名，不修改应用 ID。保留中文名称时去掉 `--name NovelEditor`，以构建日志打印的实际路径为准。

需要同时兼容旧款 32 位 ARM 设备时：

```powershell
npm.cmd run package:android -- --name NovelEditor --out dist/android --abi 'arm64-v8a,armeabi-v7a'
```

不指定 `--abi` 时，NSH 默认包含上述两种架构。Android Studio 的 x86_64 模拟器需要 `--abi x86_64`；也可让 NSH 针对当前连接设备补充 ABI 并安装运行：

```powershell
npm.cmd run package:android -- --name NovelEditor --out dist/android --run
```

未指定 `--keystore` 时，使用 `%USERPROFILE%\.android\debug.keystore` 测试签名，首次构建由 JDK 的 `keytool` 创建。它适合本机测试，不作为正式发布密钥。`npm run package:android` 会直接编译 TSX，无需先执行 Web 构建。默认未传 `--out` 时输出到 `.nsh/out/`。

## 5. 验证签名、安装与试用

```powershell
& "$env:ANDROID_HOME\build-tools\35.0.1\apksigner.bat" verify --verbose --print-certs '.\dist\android\NovelEditor.apk'
& "$env:ANDROID_HOME\build-tools\35.0.1\zipalign.exe" -c -P 16 4 '.\dist\android\NovelEditor.apk'
adb devices
adb install -r '.\dist\android\NovelEditor.apk'
```

`apksigner verify` 应成功退出。手机需开启开发者选项和 USB 调试，并在手机上授权自己的开发电脑；也可以启动 Android Studio Device Manager 中的模拟器。`adb devices` 必须列出状态为 `device` 的目标后再安装；有多个目标时使用 `adb -s <设备序列号> install -r ...`。安装后在设备上打开 NovelEditor。

检查新建书籍、中文输入、选区格式、搜索替换及撤销、切换章节、暗色模式、软键盘遮挡和横竖屏布局。等待界面显示“已自动保存”后关闭并重开应用，确认正文和光标可恢复。出现闪退可运行 `adb logcat` 获取错误日志。签名校验命令详见 [Android apksigner 文档](https://developer.android.com/tools/apksigner)。

## 实体手机热更新调试

手机开启开发者选项和 USB 调试，解锁并允许当前电脑。Windows 能看到文件传输设备不代表 ADB 已连接；`adb devices -l` 应显示 `device`。OPPO 本次另要求在手机上确认开发宿主安装，锁屏期间安装会等待。

```powershell
. .\scripts\dev-env.ps1
. .\scripts\android-env.ps1
adb devices -l
# 多设备时先设置：$env:ANDROID_SERIAL = '<目标设备序列号>'
npm.cmd run dev:android -- --port 8790
```

NSH 会构建并安装 `.nsh/android/NshDev.apk`，在独立应用 `com.longbridge.nsh.host` 的 `com.longbridge.nsh.DevActivity` 中运行项目，并建立 USB 反向端口转发。首次安装时在手机允许安装；终端出现 `Android (PLS120) connected, build 1` 表示本次设备已经连接并加载构建。保留运行终端和 USB 连接，源码修改由开发服务热更新；`Ctrl+C` 停止服务。同端口的新开发会话会替换原会话。

调试宿主与独立应用 `app.noveleditor.shimo` 的数据互不共享。签名不兼容时可以继续在宿主调试；需要保留作品时先核对完整备份，覆盖升级需匹配原签名。2026-11-17 用户明确要求不保留内容，当时执行 `adb uninstall app.noveleditor.shimo` 清除旧版及数据，调试宿主保留；同日 21:53 已新安装 0.1.2 / build 3 独立 APK，详见本页最新安装记录。

检查连接与启动状态（多设备时在 `adb` 后、子命令前添加 `-s <目标序列号>`）：

```powershell
adb reverse --list
adb shell pidof com.longbridge.nsh.host
adb shell am start -n com.longbridge.nsh.host/com.longbridge.nsh.DevActivity
```

2026-11-17 已确认 USB 转发 `tcp:8790`、开发宿主进程及前台 Activity；实际查看 `test-results/android/startup.png`，工作区、编辑正文入口和自动保存状态显示正常。`test-results/android/startup-logcat.txt` 保存了启动进程日志，未见 Java 致命异常或原生崩溃；设备厂商组件有部分警告/错误日志。本轮未执行 `npm.cmd run test:android`，不将首页显示或无界面测试作为中文输入法、真实键盘与选区的验收结果。

若受限工具进程运行 ADB 报 `Cannot mkdir '\.android': Permission denied`，应使用能够访问 Windows 用户配置和 USB 的正常宿主终端；本次通过该方式恢复。无需修改全局执行策略。

## 6. 使用自己的发布签名

仅首次发布前生成密钥，保存在仓库之外并妥善备份。下面使用 PKCS12；NSH v0.5.1 给密钥库与私钥传入同一个密码，因此两者必须一致。

```powershell
$signingDir = Join-Path $env:USERPROFILE 'NovelEditor-signing'
New-Item -ItemType Directory -Force -Path $signingDir | Out-Null
$keystorePath = Join-Path $signingDir 'novel-editor-release.p12'
# 只在该密钥不存在时执行；按 keytool 提示输入并保管密码。
keytool -genkeypair -v -storetype PKCS12 -keystore $keystorePath -alias novel-editor -keyalg RSA -keysize 2048 -validity 10000
```

后续版本继续使用同一密钥。不要将密钥、密码或含密码的脚本提交到 Git；项目已忽略 `.jks`、`.keystore` 和 `.p12`。忽略规则不能替代密钥备份。

在当前终端通过隐藏输入读入密码，临时传给 NSH，结束后清除。不要把密码直接写进命令历史：

```powershell
$keystorePath = Join-Path $env:USERPROFILE 'NovelEditor-signing\novel-editor-release.p12'
$signingSecret = Read-Host '发布密钥密码' -AsSecureString
$secretPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($signingSecret)
try {
    $env:NSH_KEYSTORE_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPointer)
    npm.cmd run package:android -- --name NovelEditor --out dist/android-release --abi arm64-v8a --keystore $keystorePath --key-alias novel-editor
    if ($LASTEXITCODE -ne 0) { throw 'APK 打包失败，请查看上方日志。' }
} finally {
    Remove-Item Env:NSH_KEYSTORE_PASSWORD -ErrorAction SilentlyContinue
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPointer)
    $signingSecret.Dispose()
}

& "$env:ANDROID_HOME\build-tools\35.0.1\apksigner.bat" verify --verbose --print-certs '.\dist\android-release\NovelEditor.apk'
```

确认使用自己的证书，并按上一节步骤安装验证。打包成功并不代表完成应用商店审核。

## 7. 常见问题与当前边界

| 现象 | 处理方式 |
| --- | --- |
| `nsh.exe` 被应用控制策略阻止 | 先按第 1 节解决可执行环境；更换 SDK 不会解决此问题。 |
| 找不到 SDK、API 35 或 Build-Tools | 核对 `ANDROID_HOME`、SDK Manager 中的组件和实际文件路径。 |
| 找不到 `java` / `keytool` 或 Java 版本不匹配 | 核对 `JAVA_HOME` 指向完整 JDK，且其 `bin` 排在 PATH 前面。 |
| 缺少 `classes.dex` / `libnsh.so` | 运行 `node scripts/nsh.mjs component add android` 或重新执行 `setup:android`，安装与 CLI 同版本的 runtime。 |
| 新机器找不到 npm / npx | 先执行 `scripts/setup.ps1`，再点加载 `scripts/dev-env.ps1`，使用 `npm.cmd`。 |
| 布局截图报路径不存在 | 使用 `npm.cmd run test:layout`，其前置步骤自动创建 `test-results/`。 |
| `INSTALL_FAILED_NO_MATCHING_ABIS` | APK 架构与设备不匹配，重新选择 `--abi`。 |
| 设备 `unauthorized` / 找不到设备 | 检查手机授权提示、USB 数据线、Windows 设备驱动或模拟器状态。 |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | 通常是已有应用与新 APK 签名不同。用原密钥重打包；如需独立测试，可用独立应用 ID。不要为修复安装问题直接卸载含有作品的应用。 |
| 版本降级被拒绝 | 增加 `nsh.json` 的 `build`，重新构建并保持原签名。 |

0.1.3 起 Android 定制包已接入系统文件选择/保存，系统分享未接入；未定制的开发宿主和 iOS 仍可用备份文本迁移。0.1.6 起工作区采用私有分块文件，Web 采用 IndexedDB，已迁出原 NSH Storage 5 MiB 总配额；历史数量和文件大小规则见本文最新记录。更新、卸载或切换签名前先导出并核对备份。Web 与 Android 的本机数据相互独立，不会自动同步。

2026-11-09 的历史验收记录：0.1.1 当时已通过 22 项核心测试、3 项通用无界面 UI 测试、4 项 Android 无界面交互测试、2 项 Windows 原生布局测试，以及 NSH 检查、Web 构建和 APK 签名/对齐校验。新增用例覆盖独立编辑页面、系统返回、输入后全选复制与加粗、长按选词、拖动选区、选区批注和缩小视口。原生截图已检查短正文与长正文在 390×360 可用空间中的布局及文末定位。Android 真实软键盘、中文输入法和触屏手势仍需按上述流程在实机验收。

返回 [项目首页](../README.md) · [开发指南](dev.md) · [进度记录](curr_update.md) · [修复记录](amend.md)
