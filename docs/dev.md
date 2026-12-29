# 开发指南

以下命令均从项目根目录执行。

## Android APK 体积优化

单独构建当前 Android 更新包用 `node scripts/client-versions.mjs --target android`，随后运行 `node scripts/build-sync.mjs updates android`。生成的 ARM64 APK 已压缩，命令只写本地产物。打包需要项目 JDK 21、Android SDK Build Tools 35.0.1 和随项目环境安装的 command-line tools（latest，含 Zipflinger）。首次压缩每个 ABI 可能耗时几分钟，之后按库内容复用 `.tools/nsh-android-java-0.5.1/zopfli/`。

[当前 ARM64 更新包](../dist/android/0.2.6-build31/NovelEditor.apk) · [旧版 build 26 双架构包](../dist/android/0.2.5-build26/dual-arm/NovelEditor.apk) · [同源码对照、复核与回退](ANDROID_APK.md#2026-12-23-安装包无损压缩)

## 客户端版本与手动发布

书架显示 `v正式版本号 · YYMMDD_HHmm`，例如 `v0.2.5 · 261208_2042`。定版时从 `nsh.json` 读取正式版本并记录到对应平台，时间戳使用 UTC+8。产品版本升级时同步修改 `nsh.json` 和 `package.json` 的 `version`。更新检查和 Android 覆盖安装继续使用递增的内部构建号，因此同一正式版本内的修订也能被已安装的客户端发现。相同源码重复打包沿用原记录。

在 Windows 运行以下命令，沿用项目已有的服务域名和 Android 签名配置。

```powershell
npm.cmd run package:updates
npm.cmd run release:sync
```

第一条命令计算源文件指纹，按需更新客户端版本记录和 NSH 清单，生成 `dist/updates/`。单独打包 Web、Windows 或 Android 时也会自动分配缺少的版本号。需要提前定版时可运行 `npm.cmd run version:clients`，源码一致时只打印已有版本。第二条命令生成 Linux 服务与自带 Web 的归档，供首次启用或升级服务使用。将版本记录随源码一同保存。[客户端版本记录](../lib/client-versions.ts) · [NSH 清单](../nsh.json)

只更新调试手机时，先运行 `node scripts/client-versions.mjs --target android` 单独为 Android 定版，再运行 Android 打包命令。将生成的 APK 通过 `adb install -r` 安装到调试机即完成交付。定版参数也接受 `web` 和 `windows`。[调试手机打包记录](ANDROID_APK.md#2026-12-08-调试手机版本)

安装支持更新的服务后，通过 SFTP 打开服务账号的 `~/.local/share/novel-editor-sync/updates/`。本地 `dist/updates/` 与该目录层级相同。以下为本轮版本。

```text
web/31-261229_1704/index.html       同目录含 app/、host.js、nsh.json、release.json
windows/24-261208_2042/NovelEditor-Windows-x64.zip
android/31-261229_1704/NovelEditor.apk
```

1. 将对应平台的整个版本目录上传为 `.incoming-<构建号>-<时间戳>`。Windows 和 Android 的目录含安装包及同级 `release.json`，Web 上传完整站点。
2. 上传完成后，在同一平台目录中将其改名为 `<构建号>-<时间戳>`。服务随即可以发现新包，服务器的 `novel-editor-updates.path` 会自动触发历史版本清理，单端发布同样生效。
3. 请求 `GET /v1/updates/web`、`/v1/updates/windows` 或 `/v1/updates/android` 核对结果。新包返回 `version`、`build` 和 `stamp`，早期无版本清单的包仍可按构建号发现，无发布包时返回 `null`。首页与 Web 发现接口共同选用上传站点和服务自带站点中最新的一版。

只发一端时，以 `node scripts/client-versions.mjs --target android` 定版，再用 `node scripts/build-sync.mjs updates android` 生成该端的完整上传目录，两处参数也支持 `web`、`windows`。同时升级服务且要复用现有网页时，运行 `node scripts/build-sync.mjs release --reuse-web-archive <当前服务对应的旧归档>`。旧归档旁需有同名 `.sha256`。[Android 单端发布记录](curr_update.md#三套主题与-android-单端发布)

2026-12-29 起使用 HTTPS 443，打开首页时去掉旧地址的 `:8443`。端口变化会隔离 Web 的 IndexedDB，旧站的本地稿件不能自动带到新站。保留原浏览器数据，已同步的作品可在新站登录后拉取。仍指向 8443 的 Android 旧包需手动下载下方 APK 覆盖安装。Windows build 24 未重打包，仍指向旧端口。只有能连接更新服务的原生客户端才会显示更新红点。

```text
/v1/updates/windows/24-261208_2042/NovelEditor-Windows-x64.zip
/v1/updates/android/31-261229_1704/NovelEditor.apk
```

完整部署在 HTTPS 健康检查和服务配置成功后，持部署锁清除三端过期的完整发布目录，以及 `releases/` 中已被取代的服务版本。单独上传客户端时，目录监听器使用同一把锁和版本判断规则。每个平台保留当前发布，暂存目录留给上传者。数据库和备份使用各自的保留规则。可运行 `systemctl --user status novel-editor-updates.path` 查看监听状态。[本轮发布记录](curr_update.md#正式版本号更新红点与自动清理)

本机运行 Go 服务时用 `-web` 指定站点，用 `-updates` 指定上传目录，后者默认是工作目录下的 `updates/`。可运行 `node scripts/nsh.mjs test tests/ClientUpdates.test.tsx` 验证启动和点击路径。实际 Web 升级验证先运行 `npm.cmd run build:sync` 和 `npm.cmd run package:updates`，设置下文的 Playwright 环境后运行 `node tests/test-client-updates.mjs`。仅验证版本发现、清理与保稿刷新时，可加 `--skip-downloads`。

## 既有开发记录

2026-11-26 后续缩进修复：工作区增加可选 `manuscriptIndentRepair: 1`（数据版本仍为 4），缺少标记的旧数据经 `normalizeWorkspaceManuscripts` 一次性规范化现有非空正文，即使章节已有 `editableIndent` 也修复；生产后端读取时保存结果和标记，旧备份导入同样修复。新工作区自带标记，普通保存与后续重开保留用户手动删缩进；不要删除标记或在每次输入时无条件规范化全篇。历史原稿不改写。`transferChapterSelection` 只规范化移入目标章的选区段落，不触发普通粘贴/输入的反复补空格。相关单元见 `tests/chapter-transfer.test.ts`、`tests/indentation.test.ts`，交互见 `test:chapter-editing`，持久化见 `test:storage:windows`。

2026-11-26 手机安装版本 **0.1.7 / build 9**，产物为 `dist/android/0.1.7-build9/NovelEditor.apk`，已完整备份后保留数据覆盖安装。Android 的 NSH 0.5.1 不支持 `fs/promises`，实际存储改走定制 Java 宿主 `workspace.file`；build 7/8 未包含此修复，不用于 Android 升级。验证及限制见 [最新进度](curr_update.md#2026-11-26)。

2026-11-23 已将 **0.1.5 / build 6** 保留数据覆盖安装至正式手机应用，包含选区计数、动态键盘、输入/拖选优化和 60 秒保存调整。安装前备份最新 30 章、74,345 字、10 份历史，更新重开后整个工作区逐字段一致。正式 APK 仍使用定制打包脚本与既有签名，安装/数据核验和验证边界见 [Android 指引](ANDROID_APK.md)。

## 账号与同步服务开发环境

Android arm64 和 Web 线上版本均为 **v0.2.6 / build 31**，Windows x64 保持 v0.2.5 / build 24。Web 更新目录优先于 Linux 服务自带的 build 25。[Web 站点目录](../dist/updates/web/31-261229_1704/) · [Windows x64 便携包](../dist/windows/0.2.5-build24/NovelEditor-Windows-x64.zip) · [Android arm64 APK](../dist/android/0.2.6-build31/NovelEditor.apk) · [Linux amd64 服务](../dist/sync/0.2.5-build25/novel-editor-sync-linux-amd64.tar.gz) · [Linux SHA-256](../dist/sync/0.2.5-build25/novel-editor-sync-linux-amd64.tar.gz.sha256)

本地 `.env` 和当前模板使用 `SYNC_PORT=443`。旧 Linux 归档中的模板沿用打包当时的端口，部署时核对私有配置。原生包内的 HTTPS 地址省略默认端口，Web 使用页面来源。仅修改 `.env` 不改变源码指纹。此次在 [版本记录](../lib/client-versions.ts) 中给 Android 和 Web 同步递增构建号、更新时间戳，并同步 [NSH 清单](../nsh.json) 的 build，再分别运行 `node scripts/build-sync.mjs updates android` 和 `node scripts/build-sync.mjs updates web`。

2026-12-23 起应用主域名的 A 记录使用 Cloudflare「仅 DNS」。网页、同步和下载共用原域名及 HTTPS 端口，无单独下载子域名。直连公开源站地址，流量不经过 Cloudflare 代理。证书续签仍使用 DNS-01。[排查与验证](ANDROID_APK.md#更新包下载超时排查)

Windows 使用 Go、Node 24 和 NSH。先在项目根目录复制 `.env.example` 为 `.env`，设置实际域名及端口。原生构建读取这份配置，Web 连接本页的来源。模板可供公开构建，真实配置受 Git 忽略。`SYNC_ORIGIN_IP` 和 `DEPLOY_SSH_TARGET` 是可选的本地诊断、传包信息。Linux 发布包只携带模板。分发原生包前应核对其中配置的目标地址。

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
node scripts/build-sync.mjs local
node scripts/web-build.mjs
node tests/test-account-sync.mjs
node tests/test-account-security.mjs
node tests/test-account-web.mjs
node tests/test-mobile-session.mjs
node tests/measure-web-startup.mjs current
python -B tests/test-cert-hook.py
node scripts/nsh.mjs test tests/Account.test.tsx
.\.tools\novel-sync-test.exe serve -db .tools/novel-dev.sqlite -web dist
```

另开一个终端，运行 `.\.tools\novel-sync-test.exe invite -db .tools/novel-dev.sqlite` 生成本地邀请码。开发服务器默认只监听回环。浏览器测试沿用本页的 Playwright 设置。`node tests/test-sync-tls.mjs` 在本机生成两套 localhost 证书，检查轮换后的严格 TLS 握手。`node scripts/build-sync.mjs windows` 生成含 DPAPI 助手的便携包，Android 使用[项目打包脚本](ANDROID_APK.md#2026-12-08-账号与同步)。

`node scripts/web-build.mjs` 使用 NSH 正式 Web 打包器，输出已裁剪的 WASM、合并的应用脚本和预压缩文件。Go 按请求选择 Brotli、gzip 或原始内容，带内容指纹的资源可长期缓存，入口页每次重新校验。首屏所需的浏览器模块通过 `modulepreload` 提前下载。两段启动脚本在构建时声明 `data-cfasync="false"`，可直接执行。开发命令 `npm.cmd run dev:web` 继续按请求编译模块。[Cloudflare 脚本加载说明](https://developers.cloudflare.com/speed/optimization/content/rocket-loader/ignore-javascripts/)

`tests/measure-web-startup.mjs` 用三个全新浏览器配置，在 20 Mbit/s 下载、50 ms 延迟下测量从导航到书架账号按钮出现后的首帧，再测同一标签页刷新。加 `--production` 会访问配置的 HTTPS 地址并记录一次实际公网样本。结果保存在 `test-results/account-sync/startup-<标签>.json`。隔离测试可用 `NOVEL_SYNC_WEB` 指向待验发布包的 `web` 目录。

### 账号服务的部署与维护

1. 在 Windows 运行 `node scripts/build-sync.mjs release`。将 `dist/sync/<版本>-build<编号>/` 里的 Linux amd64 压缩包和同名 `.sha256` 文件交给部署者。服务器使用支持用户级 systemd 的 Linux，以同一服务账号安装及升级。
2. 在服务器运行 `sha256sum -c novel-editor-sync-linux-amd64.tar.gz.sha256`，解压后复制 `.env.example` 为权限 600 的 `.env`。填写 `SYNC_DOMAIN`、`SYNC_PORT` 和所属 `DNS_ZONE`。域名应解析到服务入口。自备证书时填写链和私钥的绝对路径，确保服务账号能读取。
3. 使用自动证书时，两个 TLS 路径均留空，在私有 `.env` 中填写 `CLOUDFLARE_API_TOKEN`。Token 需要目标 `DNS_ZONE` 的 DNS 编辑权限。自动查找区域时还需区域读取权限，也可通过 `CLOUDFLARE_ZONE_ID` 明确指定区域。Linux 已安装的私有配置位于 `~/.config/novel-editor-sync/.env`，权限 600。升级旧版本时可从同一区域的旧凭据文件迁入。Go 服务只加载安装器生成的非敏感运行参数。
4. 在解压目录运行 `bash deploy.sh`。也可将脚本、归档和校验文件放在一起，运行 `bash deploy.sh --archive novel-editor-sync-linux-amd64.tar.gz --env /path/to/.env`。安装脚本按需通过终端申请管理员权限、开启 linger、配置启用中的 UFW、启动服务及定时器并严格校验本机 HTTPS。其他防火墙或云侧入站规则由部署者放行配置的 TCP 端口。
5. 二次部署仍由原账号执行 `bash deploy.sh`。要更改配置，编辑解压目录的 `.env` 或通过 `--env` 传入新文件。省略输入文件时沿用已安装配置。脚本先核对参数和文件，再暂停定时器，等已有续签和备份完成，停止旧服务并备份 SQLite，随后切换版本和配置。HTTPS 健康检查通过后恢复定时器。若端口由外部管理，可传 `--skip-firewall`。[服务启停命令](../README.md#部署与服务管理)
6. 在 DNS-01 模式下更改 `SYNC_DOMAIN` 并重跑脚本即可换域名。跨区域时须同步更新 `DNS_ZONE`、相应权限的 Token 和所用的区域 ID。每个域名使用独立证书目录，换域名会重新申请，原域名的证书文件保留用于回滚，定时器仅续签当前域名。同域名正常升级复用仍有效的证书。签发、启动或健康检查失败会恢复上一版本的服务、运行参数和定时器。改用自备证书会关闭本项目的续签定时器。

```sh
base="$HOME/.local/share/novel-editor-sync"
"$base/current/novel-editor-sync" invite -db "$base/data/workspace.sqlite"
"$base/current/novel-editor-sync" reset-code -db "$base/data/workspace.sqlite" -user 用户名
systemctl --user list-timers 'novel-editor-*'
sh "$base/current/deploy/certificate.sh" renew --dry-run
```

每次运行 `invite` 生成一个七天内可用一次的邀请码。`reset-code` 为指定账号生成半小时内有效的码，用户须在有效登录会话中使用。请单独交付这些码。最后一个命令适用于托管证书。当前 DNS 钩子读取服务器私有 `.env`，升级前已存在的独立凭据文件仍按原权限保留，供旧版本回退使用。部署后可用 `node tests/check-account-endpoint.mjs` 根据本机配置检查公网 HTTPS，或用 `node scripts/nsh.mjs test tests/account-native/Live.test.tsx --target windows` 复核原生网络请求。

从项目根目录运行 `bash tests/test-deploy.sh` 可在隔离目录验证安装、升级及回滚，会模拟 systemd、证书服务和网络。Windows 的 Git Bash 可将 `MSYS` 设为 `winsymlinks:sys`，将 `FIXTURE_PYTHON` 指向可用的 Python 3。完成三种打包后运行 `python -B tests/test-release-config.py` 核对 Linux/Web 归档、文件摘要与两种原生包的主机许可。

每日备份和部署前备份均用 SQLite `VACUUM INTO` 生成一致副本，目录为服务账号的 `~/.local/share/novel-editor-sync/backups/`。文件名分别形如 `novel-editor-20261208_1539.sqlite` 和 `pre-deploy-20261208_1539.sqlite`，固定使用 UTC+8。同类型在同一分钟再次备份会追加 `-2`、`-3` 等序号。

两种备份共用一把文件锁。新副本写完并发布后，统计该目录顶层所有普通 `*.sqlite` 文件，含旧版 UTC 文件名和手工放入的同扩展名副本。达到 100 份时全部保留，第 101 份写完后按文件最后修改时间从早到晚删除 50 份，余 51 份。升级时若已有更多，每次再删 50 份，直至不超过 100 份。符号链接、临时文件和子目录不参与计数。写备份失败时保留已有副本。

恢复时停止服务、保留原库及 WAL 文件，在独立目录验证副本和稿件，再对恢复副本运行 `restore-epoch -db 数据库路径`，替换数据库并重启。该命令撤销恢复副本内的旧会话与一次性码。

## 环境与初始化

项目使用 **NSH 0.5.1、Node.js 24.22.3 / npm 11.19.1**，应用不依赖 npm 运行时包。NSH 0.5.1 是 2026-11-16 核实的[官方最新稳定版](https://github.com/longbridge/nsh/releases/tag/v0.5.1)，安装脚本锁定此版本和官方 SHA256，便于复现。

首次安装不需要预先具备 Node.js/npm：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup.ps1
```

脚本安装项目本地 Node.js/npm、NSH CLI、同版本 Web runtime 和官方 playground 编译器，并执行 NSH 类型检查（首次会下载 NSH 指定的 TypeScript 7.0.2）。下载文件保存在 `.tools/`，校验 SHA256；NSH 版本不同会先验证新包，再将原安装保留在 `.tools/nsh-backup-*` 后替换。不会修改系统或用户 PATH。

新开终端后，加载项目环境再运行命令。如果 Windows PowerShell 禁止脚本，可先开启仅本进程允许脚本执行的会话：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass
```

在该会话中：

```powershell
. .\scripts\dev-env.ps1
npm.cmd run dev:web
```

打开 **http://127.0.0.1:4173**；开发服务器仅监听本机，修改源码后刷新页面。`dev-env.ps1` 为当前终端添加项目 Node.js、npm 和 NSH 路径，npm 缓存放在 `.tools/npm-cache/`。无需执行 `npm install`，项目没有 npm 包依赖。

当前开发流程（2026-11-16）：先在浏览器的手机视口中开发和测试，确认通过后再打包 APK。可使用 390×844 视口；Chrome/Edge 中打开开发者工具，切换设备工具栏并选择手机尺寸。Web 服务按请求编译源码，没有自动热刷新，修改代码后手动刷新。持续使用相同浏览器及 `http://127.0.0.1:4173`，避免切换 origin 导致测试作品看起来丢失。手机视口适合布局与 Web 交互检查，不能替代最终 Android 输入法、软键盘和触屏实机验收。

新增、删除或移动源码文件后，需要停止并重新执行 `npm.cmd run dev:web`，再刷新页面：开发服务的模块清单在启动时建立。仅修改已有文件内容时刷新即可。自动化测试可设置 `$env:PORT='4174'` 后在另一终端启动独立测试服务，避免写入日常使用的 4173 origin；测试结束后停止该服务。

原生 Windows 开发使用 `npm.cmd run dev`。工具执行失败会明确报错，不再把 CLI 初始化失败报告为成功。上述 `-ExecutionPolicy Bypass` 仅影响启动的 PowerShell 进程，不会修改持久执行策略或 Windows 应用控制规则。

官方 playground 编译器端点会更新；项目同时在安装脚本与 Web 编译脚本中锁定 2026-11-16 验证过的 SHA256。校验失败时核对兼容性后同步更新，不能跳过校验。

## 开发命令

2026-11-26 存储优化：`lib/storage.ts` 统一平台后端；Windows 使用 `process.dataDir/workspace-v2/`，Android 通过 `workspace.file` 使用 `activity.getFilesDir()/workspace-v2/`。共同由 `lib/file-storage.ts` 每 512 Ki UTF-16 字符分块（避开代理对）、逐块回读校验，再重命名发布 `workspace.json` 索引，只回收模块自己生成且未被索引引用的文件。块控制在 1.5 MiB 内；Windows NSH 单次写入限 8 MiB，Android `WorkspaceFiles.java` 单文件限 2 MiB、只接受本模块文件名、写后同步文件描述符、原子替换索引。Web 的 `web/host.js` 通过 `workspace.read/write` 桥接到 `${appId}.workspace-v2` IndexedDB，等待事务完成。工作区不再受原 Storage 5 MiB 总配额限制，设备/浏览器资源限制仍存在；这些措施不能当作断电零丢失保证。

`lib/storage-migration.ts` 优先读取新后端；无新数据时读取原 `STORAGE_KEY`，校验/迁移/裁剪历史后写入新后端，回读一致才将旧键替换为迁移标记。迁移标记存在但新文件丢失时拒绝回退；原始导出与读取重试保留。`lib/history-retention.ts` 按时间倒序保留每本作品 10 条历史、已删除作品区 10 条，手动与自动合计；初始化、导入及非延迟结构提交执行，普通正文输入不逐次排序。`lib/workspace-storage.ts` 在 256 Ki 字符以上尝试共享章节修订，只在更小时采用；完整备份始终展开。保存队列/`flushSave` 返回 `Promise<boolean>`，历史成功提示和错误清除必须以实际成功落盘为准。

编辑 UI 回归通过 `tests/TestApp.tsx` 加载 `tests/ui-storage-fixture.ts`，用 NSH Storage 注入种子数据并验证重新打开后的状态。独立 `tests/native/` 使用 `app.noveleditor.storageqa` 验证 Windows 生产后端。Android 默认 NshDev 缺少 `workspace.file`，不能用上述用例证明定制 APK 可保存；改用 `tests/android-storage/` 的独立包 `app.noveleditor.storageqa017`，与正式包使用相同 Java 与生产 TS 存储模块，只生成虚构数据。`tests/android-workspace.test.ts` 用 JDK 测试文件边界与索引失败保护，属于单元测试。

Android 后端实机复现：先运行 `npm.cmd run package:storage:android`，再加载 `. ./scripts/android-env.ps1`，执行 `adb install -r test-results/android-storage/NovelStorageQA.apk` 及 `adb shell am start -n app.noveleditor.storageqa017/com.longbridge.nsh.AppActivity`。首次应显示 `QA_INITIAL_PASS`（迁移、缩进、12→10 条历史、9,100,000 字节正文写入/替换/回读）；执行 `adb shell am force-stop app.noveleditor.storageqa017` 后再次启动，应显示 `QA_REOPEN_PASS`。命令只打包，不自动宣告测试通过；须观察两个结果，重跑首次分支需先卸载该独立 QA 包。验收后可执行 `adb uninstall app.noveleditor.storageqa017`，不要对正式包执行卸载或清空。

Android 定时/离页保存实机复现：`npm.cmd run package:autosave:android` 构建 `test-results/android-autosave/AutosaveQA.apk`，应用 ID 固定为 `app.noveleditor.autosaveqa017`，仅首次预置虚构稿件。安装后通过实际「继续写作」进入正式 `WorkspacePage`；输入文字，观察「待自动保存」，继续输入后确认首次修改约 60 秒保存，再分别输入并在未满 60 秒时使用页面返回、系统返回。每次成功后仅强制停止该 QA 包并重启，比对正文、位置及 `DISK_LOAD`；不要用导出、存历史或主动调用 `flushSave` 代替定时/离页边界。系统返回测试先关闭键盘，避免把仅隐藏键盘误认为已离开编辑页。

该 QA 包使用正式 `store.ts`、`lib/persistence.ts` 和 Java 文件后端，未替换时钟或保存实现；观察包装器只输出 `AUTOSAVE_QA` 日志（`LIVE`、`WRITE_BEGIN`、`WRITE_OK`、`DISK_LOAD`），`QA 只读核对磁盘` 不调用保存。用 `adb logcat -v raw -s nsh:I *:S` 持续收集，避免环形日志覆盖早期记录。测试键盘/光标闪烁时 UIAutomator 可能无法导出树，此时保留实际截图，不复用旧 XML。单独类型检查：`node scripts/nsh.mjs check tests/android-autosave`。验收结束仅卸载该 QA 包，正式应用无需重打包或覆盖；本轮脚本、截图与事件记录位于 `test-results/android/autosave-20261126/`。

`npm.cmd run test:storage:web` 运行 `tests/test-web-storage.mjs`，用 Playwright 启动独立浏览器及临时本地服务器验证实际 IndexedDB，不访问日常 origin。运行前设置 `PLAYWRIGHT_MODULE` 为本机已安装的 Playwright 模块绝对路径；可选 `PLAYWRIGHT_BROWSER_EXECUTABLE` 指定浏览器可执行文件，否则使用 Playwright Chromium。该脚本不自动下载依赖；结果写入 `test-results/storage-20261126/web-storage.json`。

`npm.cmd test` 递归运行 `tests/` 下的 `*.test.ts` 单元测试。NSH 交互用例使用 `*.test.tsx`，项目的 `tsconfig.json` 通过 `tests/**/*.tsx` 检查用例、夹具入口和平台测试应用。可用 `node scripts/nsh.mjs test tests/App.test.tsx` 单独运行一套，从测试文件打开同目录的 `./TestApp.tsx`。多套按文件依次执行。

原生渲染回归先执行 `New-Item -ItemType Directory -Force test-results/recovery-20261126`，再执行 `node scripts/nsh.mjs test tests/RecoveryLayout.test.tsx --target windows`。该用例通过测试夹具触发 Storage 配额，生成 390×844 与 390×360 的 4 张弹窗/错误布局截图；用于渲染检查，生产文件后端另用 `test:storage:windows` 验证，不读取/改写日常作品。

2026-11-23 保存调整：正文 `updateDocument` / `saveCursor` 只更新内存并标记待保存；`lib/persistence.ts` 在首次变化后 60 秒取最新快照，持续输入不延后期限，显式 `flushSave` 取消期限并提交最新稿。`Writer` 的离页/卸载调用同步正文、选区及补存；其他笔记、结构变更及历史等显式操作仍即时提交。不要将普通正文更新改回全工作区 JSON 序列化/写盘，也不要将固定期限改为每次输入重置的防抖。

`npm.cmd run test:autosave` 使用 NSH 手动时钟覆盖期限、两种返回、重开、格式/选区及撤销保持；旧交互测试在持久化断言前快进 60 秒或离页。连续退格用屏幕即时断言，保留原撤销分组。`tests/persistence.test.ts` 使用 Node 模拟定时器验证惰性快照、无重复保存、慢写入和失败重试。实际手机的后台/前台调度需另做实机验收。

2026-11-23：`node scripts/package-android.mjs --check-native` 只校验固定上游 Java 源码、编译项目补丁并生成 DEX，不重新生成正式 APK。`nsh.json` 新增 `editor.keyboard` 宿主能力，定制 Android 包直接显示/隐藏输入法，保留焦点、选区和工具栏。普通 IME 向后删除由单个编辑器命令处理，最短间隔 65 ms，正在组词和普通输入框不套用此策略。

`npm.cmd test` 新增 JDK 输入策略测试：优先使用 `JAVA_HOME`，否则使用项目 Android JDK；缺少 JDK 时显式跳过该项，不应视为原生验证通过。`test:chapter-editing` 新增选区计数、键盘宿主调用保持状态、Unicode 退格和拖选松手保存回归；Android Java/DEX 编译、无界面按键和真实软键盘验收需分别记录。

Android 0.1.3 起必须使用 「npm.cmd run package:android」（[定制打包脚本](../scripts/package-android.mjs)）。它校验 NSH 0.5.1 Java 源文件 Git blob 哈希，添加系统文件与编辑键盘桥接，经 javac/D8 生成独立 DEX；保留上游原生库和原 runtime。源码/DEX 缓存分别在 「.tools/nsh-android-java-0.5.1/」、定制 CLI 在 「.tools/nsh-android-editor/」。首次打包需要访问固定版本 GitHub 原始源码，缓存后无需重复下载；版本不匹配时明确失败，不能跳过校验。默认调试宿主没有这些 Java 改动，文件/键盘实机验收须安装独立测试 APK。

新增回归：「npm.cmd run test:editor-updates」检查缩进、全本替换与四分区历史按钮；「npm.cmd run test:chapter-editing」检查末尾新章、可删除缩进、退格合段、跨章移动/批注/历史与重开。底层单元测试包含一次性迁移、用户缩进保留、新段识别及边缘滚动速度。

2026-11-19 Android 定制补丁增加 InputBox 隐藏正文输入的菜单抑制及键盘唤起许可：`editor.keepKeyboard` 携带 `customMenu`，只有正文抑制原生浮动菜单；`editor.cursorTap` 由正文短按完成时调用。笔记和普通字段保留原生菜单。2026-11-23 拖动更新改为 16 ms 合并触点，缓存滚动容器范围，每 40 ms 检查边缘滚动且仅实际滚动时重新测量正文原点；结束/取消/卸载清理定时器和过期任务，保存最终位置。相关实机验收仍需独立定制 APK，默认开发宿主不包含 Java 补丁。


| 命令 | 用途 |
| --- | --- |
| `npm.cmd run setup` | 安装/校验本地 Node.js、NSH、Web 组件并运行类型检查 |
| `npm.cmd run setup:android -- -AcceptAndroidSdkLicense` | 安装本地 JDK、Android SDK 与同版本 NSH Android runtime |
| `npm.cmd run dev:web` | 启动 Web 预览，默认 4173 端口 |
| `npm.cmd run check:web` | 用官方 playground 编译器检查应用模块；不是类型检查 |
| `npm.cmd run build:web` | 生成 `dist/` 静态 Web 程序，需通过 HTTP(S) 访问 |
| `npm.cmd test` | Node 单元测试：模型、导入、导出、保存队列、搜索、选区与格式同步 |
| `npm.cmd run dev` | Windows 原生开发 |
| `npm.cmd run dev:android` | 连接手机后安装/启动独立 NSH 开发宿主，开启原生热更新调试 |
| `npm.cmd run check` | NSH 类型检查 |
| `npm.cmd run build` | NSH 原生应用构建 |
| `npm.cmd run test:ui` | 通用无界面 UI 测试 |
| `node scripts/nsh.mjs test tests/AccountAndroid.test.tsx` | 模拟 Android 慢同步、加载圆环、超时退避、离线改稿与回执 |
| `npm.cmd run test:account:web` | 设置 `PLAYWRIGHT_MODULE` 和 `NOVEL_SYNC_WEB` 指向 Playwright 入口与打包站点目录，用隔离服务验证明暗主题、同步动效、减少动态效果和离线冲突 |
| `node tests/test-conflicts-web.mjs` | 沿用上一行环境及本地同步服务，验证逐块合并、刷新、上传失败、再次冲突和采用本地版。可用 `PLAYWRIGHT_BROWSER_EXECUTABLE` 指定浏览器 |
| `node --test tests/sync-conflicts.test.ts` | 仅运行冲突合并单元测试，也包含在 `npm.cmd test` 中 |
| `node scripts/nsh.mjs test tests/Conflict.test.tsx` | 无界面模拟 Android，恢复待处理冲突并验证返回、暂停同步和完整提交 |
| `node scripts/nsh.mjs test tests/ConflictLayout.test.tsx --target windows` | 用隔离稿件检查 Windows 原生明暗对照页，运行前确保 `test-results/account-sync/` 存在 |
| `node scripts/nsh.mjs test tests/BackupImport.test.tsx` | 模拟 Android 文件桥和剪贴板，核对大文件导入、取消、报错和分块保存 |
| `node tests/test-mobile-backup.mjs` | 先用 `node scripts/web-server.mjs` 启动预览，两个终端使用相同的 `PORT`（默认 4173）。沿用上文 Playwright 环境变量，桌面下载与触屏回导使用隔离上下文，产物写入 `test-results/mobile-backup/`。 |
| `npm.cmd run test:formatting` | 格式无界面交互回归：组合装饰、输入、替换、撤销、保存和段落/标题对齐；显示位置另需浏览器或原生渲染验证 |
| `npm.cmd run test:idea-move` | 正文移入待定区的无界面交互回归：选区菜单、格式、删除后续号、重开/导入及分区隔离 |
| `npm.cmd run test:chapter-editing` | 末尾追加/前插、退格合段和缩进保留、相邻章移动的边界/富文本/批注/历史/重开 |
| `npm.cmd run test:autosave` | 正文 60 秒合并保存、持续编辑不延期、返回/系统返回补存、重开及选区/撤销保持 |
| `npm.cmd run test:save-recovery` | 保存故障注入、重试保存最新稿、历史成功提示及删除失败恢复 |
| `npm.cmd run test:empty-chapter` | 清空后删除确认、取消/新空章豁免、空目录及大历史持久性 |
| `npm.cmd run test:history-retention` | 每本作品 10 条、恢复最早记录及导入/重开 |
| `npm.cmd run test:storage:windows` | Windows 生产文件后端迁移及超过 8 MiB 写入/替换/回读 |
| `npm.cmd run package:storage:android` | 构建带定制 Java 后端的独立 Android 存储 QA 包；按上文安装及重启观察结果 |
| `npm.cmd run package:autosave:android` | 构建独立虚构作品保存验收包；真实计时、输入/返回后重启核对，打包本身不代表测试通过 |
| `npm.cmd run test:storage:web` | 实际 IndexedDB / 宿主桥接的大数据、事务失败及重新打开；需 Playwright 环境 |
| `npm.cmd run test:book-deletion` | 无界面交互回归：作品删除确认、正文历史、空书架及重开/备份迁移 |
| `npm.cmd run test:collections` | 无界面交互回归：作品切换、待定条目、左滑删除确认、旧数据迁移和备份导入 |
| `npm.cmd run test:collections -- --target android` | 同一组条目流程在连接手机上通过原生输入运行 |
| `npm.cmd run test:android:features` | 手机书架滚动/全部入口、批注点击/关闭/隐藏/长内容、条目与作品删除，共 5 项；自动创建 `test-results/android/` |
| `npm.cmd run test:android:ui` | Android 平台无界面交互测试 |
| `npm.cmd run test:android` | 已连接 Android 设备上的专用用例，会安装测试宿主 |
| `npm.cmd run test:windows` | Windows 原生 UI 测试 |
| `npm.cmd run test:layout` | 运行 Windows 原生三套主题、编辑器窄屏、缩小视口与长正文截图测试，自动创建 `test-results/themes/` |
| `node tests/test-themes-web.mjs` | 先运行 `npm.cmd run dev:web`。用 Playwright 检查实际配色、刷新恢复、键盘与触控，截图写入 `test-results/themes/`。可在脚本名后传本地站点地址。 |
| `npm.cmd run package:windows` | 打包 Windows 程序 |
| `npm.cmd run package:android` | 打包 Android APK；自动使用已安装的项目本地 JDK/SDK，显式环境变量优先 |
| `npm.cmd run package:web` | NSH CLI 正式 Web 打包链路 |

带参数的命令使用 `npm.cmd`，避免部分 Windows PowerShell/npm.ps1 组合丢失 `--` 参数分隔符。可用 `NSH_BIN` 指定其他 CLI 安装位置；其 runtime 必须匹配 CLI 版本。

从根目录运行 `node scripts/nsh.mjs test tests/BookDeletion.test.tsx --target android --filter "mobile:"` 可验证手机删除作品的交互。`npm.cmd run test:android:features` 同时包含作品左滑、删除弹窗和独立历史截图。

横竖屏回归需分别执行同一组 5 项用例。ADB 可临时使用 `adb shell cmd window user-rotation lock 1` 固定横屏、`lock 0` 固定竖屏；测试前先用 `adb shell cmd window user-rotation` 记录设置，结束后恢复原值（原先为 `free` 时执行 `adb shell cmd window user-rotation free`）。截图先分存到 `test-results/android/landscape/` 或 `portrait/`，避免下一方向覆盖。

手机原生测试按顺序执行，避免多个 NSH 会话同时占用同一设备。`tests/MobileFeatures.test.tsx` 依赖真实文字排版及截图，应通过 `test:android:features` 运行。需要复验同一编辑页双向旋转时，运行 `node scripts/nsh.mjs test tests/RotationProbe.test.tsx --target android`，按控制台提示依次转至横屏、竖屏。Android 测试 API 目前不支持直接 `app.paste`，大段备份文本通过应用的「复制完整备份」和「粘贴备份」流程验证，避免逐字输入触发单步骤超时。测试结束后使用 `dev:android` 恢复日常开发会话。

## Android 环境与验证

**2026-11-17 最新打包安装：** 当前 `nsh.json` 和 `package.json` 同步为 `0.1.2`，Android build 为 `3`。已生成并安装独立 APK，包含目前全部已实现功能及横屏/批注修复；NSH 类型检查、签名和 16 KB 对齐检查通过，手机首次冷启动与进程重启正常。产物、SHA256、安装日志及验证边界见 [最新独立 APK](ANDROID_APK.md#2026-11-17-最新独立-apk)。下方未打包/未安装状态保留为较早阶段历史。

**2026-11-17 删除作品验证：** 46 项单元、32 项无界面交互及 7 项 Android 原生测试通过；已查看 3 张新增竖屏截图。数据版本 4，兼容版本 1/2/3，独立 APK 未重打包。当时横屏低高度布局尚待处理，后续修复与验证见本日进度。

**2026-11-17 较早功能验证：** 待定条目、分区选择、左滑删除和批注浮层已完成；当前工作区 39 项单元测试、本轮 19 项无界面交互及 7 项 Android 原生功能测试通过，4 张手机截图已查看。已恢复 8790 手机开发会话，未重打包独立 APK；下方安装阶段的构建信息保留为历史记录。详见 [本日进度](curr_update.md#2026-11-17)。

**2026-11-17 实机调试：** OPPO A6 5G（PLS120，Android 15）已连接，独立 NSH 开发宿主已安装，项目通过 USB 在端口 `8790` 运行。已确认手机首页渲染；中文输入法、键盘和完整编辑流程仍待验收。普通 APK 起初因旧版签名不匹配无法覆盖；同日后按用户明确要求卸载了旧版及其数据，调试宿主保留，尚未重新安装独立 APK。

重新启动手机调试（先开启 USB 调试、解锁并授权电脑；如出现手机安装提示需允许）：

```powershell
. .\scripts\dev-env.ps1
. .\scripts\android-env.ps1
adb devices -l
npm.cmd run dev:android -- --port 8790
```

保留终端和 USB 连接，修改源码后由 NSH 热更新；停止时在运行终端按 `Ctrl+C`。若端口上已有本项目会话，直接使用现有会话；重复运行同端口会替换前一会话。多个设备时先设置 `$env:ANDROID_SERIAL = '<adb 列出的目标序列号>'`。详细排错与数据边界见 [Android 指引](ANDROID_APK.md#实体手机热更新调试)。

打包独立 APK：

```powershell
npm.cmd run setup:android -- -AcceptAndroidSdkLicense
npm.cmd run package:android -- --name NovelEditor --out dist/android --abi arm64-v8a
```

首次安装需在 SDK Manager 提示中接受所需 SDK 许可。纯 TSX APK 构建需要 JDK、SDK 和 NSH Android runtime，无需 Gradle、Rust、NDK 或 Android Studio。直接调用 `adb`、`keytool`、`sdkmanager` 时，先执行 `. .\scripts\android-env.ps1`。

**2026-11-16 验证：** 22 项单元测试、3 项通用无界面 UI 测试、4 项 Android 无界面交互测试及 2 项 Windows 原生布局测试通过；检查了 390×844、390×360 与长正文文末定位截图。NSH 类型检查、原生构建、Web 编译/构建，以及初始化重复执行通过。

已生成 [Android 测试 APK](../dist/android/NovelEditor.apk)（应用 `0.1.1` / build `2`，NSH 0.5.1，Android 8.0+ / API 26，`arm64-v8a`，49,259,175 字节，约 47.0 MiB）。签名和 16 KB 对齐校验通过。此机器新生成的 Debug 签名尚未与历史 APK 比较，不能据此保证覆盖旧机器构建的版本。没有连接 Android 设备，未做实机验收；本次未验证 Windows 安装包或 iOS。构建信息和 SHA256 保存在 `dist/android/`，该目录不提交到 Git。

SDK/JDK 版本、签名、安装和排错见 [Android APK 打包指引](ANDROID_APK.md)。

同日后续格式修复验证：25 项单元测试及 10 项无界面交互测试通过，并完成 Web 手机视口实际渲染检查、类型检查和 Web 编译/构建。当时未更新 APK；上面的 2026-11-16 APK 与原生布局结果属于初始化阶段，完整分阶段记录见 [进度记录](curr_update.md#2026-11-16)。2026-11-17 已重新构建包含格式及人设功能的 APK，29 项单元测试和 13 项无界面交互测试通过；最新安装结果见本节开头及 [当日记录](curr_update.md#2026-11-17)。

## 参考资料

[NSH 安装](https://nsh.dev/docs/installation) · [RichEditor](https://nsh.dev/elements/rich-editor) · [Storage](https://nsh.dev/modules/nsh#storage) · [打包](https://nsh.dev/docs/packaging)

返回 [项目首页](../README.md) · [项目结构](structure.md) · [Android APK 指引](ANDROID_APK.md)
