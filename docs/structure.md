# 项目结构

以下路径均相对项目根目录。最近更新于 2026-12-23。

所有测试源码统一放在 `tests/`，包括新增用例、测试入口、夹具、浏览器验证脚本和平台专用测试工程。运行生成的截图、日志与验收报告保存在 `test-results/`。测试命令见[开发指南](dev.md#开发命令)。

`dist/updates/<平台>/<构建号>-<时间戳>/` 保存可上传的客户端产物，每端的 `release.json` 记录正式版本号、构建号和东八区时间。`test-results/updates/` 保存各次发布的校验清单、线上版本和清理结果。[产物入口](dev.md#账号与同步服务开发环境) · [本轮发布记录](curr_update.md#正式版本号更新红点与自动清理)

```text
README.md                       项目简介、文档导航和本地产物入口
AGENTS.md                       测试文件位置与文档同步维护约定
.env.example / .env             公开配置模板 / Git 忽略的实际配置
deploy.sh                       停服务备份、切换与回滚；成功部署后清除过期客户端和旧服务版本
scripts/sync-config.mjs         读取环境配置，生成原生构建入口及精确主机许可
scripts/client-versions.mjs     根据公共源码与适配层指纹分配构建号和东八区时间戳，支持仅为指定平台定版
lib/client-versions.ts          随源码保存的各端正式版本号、构建号、发布时间戳和源文件指纹
lib/updates.ts                  每次启动一次的延迟检查、版本比较、原生下载与 Web 刷新
server/updates.go               按平台发现、按版本提供资源；prune-updates 用相同规则清理过期包
server/deploy/novel-editor-updates.path     监听三个平台的发布目录
server/deploy/novel-editor-updates.service  在部署锁内运行客户端版本清理
tests/client-versions.test.ts   相同源码、共享变更、单端差异、跨日和同分钟的版本分配
tests/ClientUpdates.test.tsx    三端更新操作、单次检查、异常响应和保存失败回归
tests/ClientUpdateLayout.test.tsx  Windows 原生书架版本与徽标的明暗渲染
tests/test-client-updates.mjs   隔离服务中的目录发布、下载续传及真实浏览器跨版本刷新
lib/account-origin.ts           原生客户端的 HTTPS 服务地址
server/access.go                实际连接 IP 的滚动五分钟计数、触发请求 429 及持久封禁
server/assets.go                正式 Web 文件范围、静态资源内容协商及缓存策略
server/deploy/config.py         解析私有 .env、迁入旧凭据、生成不含 DNS Token 的服务运行配置
server/deploy/certificate.sh    按当前域名的证书目录签发与续签
server/deploy/backup.sh         定时及部署前备份共用的写入锁、东八区命名、发布与数量清理
tests/test-account-security.mjs 独立 SQLite 中的邀请码、IP 封禁及恢复验证
tests/test-deploy.sh            隔离验证部署与回滚、备份跨日命名、同分钟重试和超量批次清理
tests/test-release-config.py    归档完整性、公开发布包隐私和原生主机许可验证
App.tsx                         应用入口及加载/恢复错误界面
pages/Account.tsx               登录、开户、同步进度与结果、设备列表、首次选书、续写与冲突方案选择
pages/ManualConflict.tsx        双色冲突对照、逐块选择与复查、取消和最终上传
lib/account-controller.ts       账号切换、同步任务、冲突暂停、持久化草稿与未确认操作、回执与重试
lib/account-platform.ts         同源 Web 请求、原生 HTTPS 及设备凭据接口
lib/sync-model.ts               工作区对象键、拆分/重建、首次拉取及增量合并、冲突基线与草稿结构
lib/conflict-diff.ts            按行或富文本段落对齐两版、比较共同版本并分离重叠改动
lib/sync-conflicts.ts           按作品和条目组织冲突块、校验选择并生成最终工作区
lib/sync-api.ts                 增量/快照分页、分块、SHA-256 校验与幂等提交
server/                         Go 服务、SQLite 初始化、认证、结构校验与同步事务
server/cmd/                     Windows DPAPI 助手及设置子进程搜索路径的启动器
server/deploy/                  用户级 systemd 单元、备份、Certbot DNS 钩子及发布切换
scripts/build-sync.mjs          本机 Go 构建、Windows 便携包、Linux 服务归档和三端上传目录，可复用已发布的 Web 文件
native/android/AccountVault.java Android Keystore 加密的本机会话
tests/account-native/           独立 Windows QA 程序，验证 DPAPI、摘要及账号目录
tests/Account*.test.tsx         账号页、Android 慢同步、超时重试、离线保存与回执的无界面用例
tests/android-files-fixture.ts   Android 私有文件桥的内存模拟，检查账号与访客作用域
tests/BackupImport.test.tsx     Android 大文件、错误与取消、长剪贴板、追加导入和分块回读
tests/test-mobile-backup.mjs    桌面浏览器下载完整备份及移动视口导入、存储与明暗布局验证
tests/sync-model.test.ts        基线合并、操作组及复制作品关联 ID 的回归
tests/sync-conflicts.test.ts    段落、格式、批注、目录、删除和旧冲突稿的合并回归
tests/Conflict.test.tsx         模拟 Android 恢复冲突、系统返回、暂停上传和提交队列
tests/ConflictPreview.tsx       Windows 原生对照页的隔离稿件和测试入口
tests/ConflictLayout.test.tsx   Windows 明暗主题、窄屏对照与提交状态渲染
tests/sync-service.mjs          独立 SQLite 测试服务和仅限回环的临时端口
tests/test-account-sync.mjs     多账号、并发、真实大稿、历史和备份恢复集成测试
tests/test-account-web.mjs      同步动效和减少动态效果、桌面刷新与账号隔离、双浏览器离线冲突、退出与 IndexedDB
tests/test-conflicts-web.mjs    隔离服务下多块处理、取消、重载、重试、再次冲突与采用本地版
tests/test-legacy-theme-web.mjs 已发行亮暗版 Web 读取和修改国风书架的兼容回归
tests/test-mobile-session.mjs   移动账号页安全区与明暗渲染、浏览器重启、长期离线、撤销和重设密码
tests/measure-web-startup.mjs   测量正式书架的首次显示和刷新，记录 WASM 下载字节与时间
tests/test-cert-hook.py         DNS 验证钩子的模拟 Cloudflare 请求与凭据作用域
tests/check-account-endpoint.mjs 公网证书和浏览器健康、登录页及匿名权限检查
tests/test-sync-tls.mjs         本机更换证书后同一 Go 进程的新 TLS 握手
docs/DESIGN.md                  书架、账号与编辑器底栏的布局、交互状态及渲染记录
store.ts                        实时工作区、正文待保存与显式补存、章节/条目原子写入、位置及导入 ID 映射
components/Writer.tsx           富文本编辑、选区/键盘/菜单、正文移动、拖选位置同步及离页/卸载补存
components/TouchSelection.tsx   手机长按、按帧合并手柄拖选、缓存测量/Unicode 边界、贴边滚动与清理
components/SwipeEntry.tsx       作品/人设/待定条目的左滑操作、右滑收起与滑动后点击抑制
components/HistoryRecords.tsx   当前正文快照与已删除作品正文的预览、导出、恢复
components/SearchReplace.tsx    搜索面板、定位、高亮、替换事务与全本确认
components/ui.tsx               通用输入、按钮、书架主题选择器、加载圆环及带圆点的状态文字
pages/Workspace.tsx             书架/分区、独立编辑、字数与保存/同步底栏、空目录、清空删除确认及失败重试/导出入口
lib/model.ts                    文档/条目模型、章节及移动序号规则、快照、备份校验及旧版迁移
lib/themes.ts                   三个主题的顺序、默认值、名称、语义配色及偏好校验
lib/book-history.ts             作品移除及完整正文独立留存、空书架位置与恢复为新作品
lib/chapter-transfer.ts         章首尾边界、相邻章原子移动、富文本/批注标识迁移与自动历史
lib/persistence.ts              60 秒固定期限、惰性快照、串行写入/真实结果、失败稿保留及新稿继续提交
lib/workspace-storage.ts        大工作区章节修订共享封装、无损解码与旧 JSON 读取
lib/storage.ts                  原生文件/Web IndexedDB 后端选择、模型规范化及测试注入
lib/file-storage.ts             私有目录分块、回读校验、索引发布和无引用块回收
lib/storage-migration.ts        旧 Storage 校验迁移、成功标记、读取失败保护与原始数据导出
lib/history-retention.ts        每本作品/已删除作品区分别保留最近 10 条，时间倒序稳定裁剪
lib/search.ts                   富文本位置映射、字面搜索与替换步骤
lib/selection.ts                手机选字、缓存 Unicode 边界/选区计数索引、末尾位置与选区富文本摘取
lib/formatting.ts               重叠文字装饰同步及派生格式属性的存储清理
lib/annotations.ts              按文字位置及字形坐标命中批注，排除未染色文字与行尾空白
lib/export.ts                   HTML 文档输出（含全部人设/待定标题和内容）与文本转义
lib/files.ts                    Web / 桌面及 Android 宿主文件操作、取消处理
lib/indentation.ts              旧章/现有正文一次性缩进修复、新段/移动段默认缩进、手工删除及位置映射
lib/selection-gesture.ts        选区/手柄扩大命中、最近端点及上下边缘滚动速度
native/android/NovelEditorFiles.java  Android SAF 文件、workspace.file 桥接、不失焦键盘开关/唤起许可与正文菜单范围
native/android/WorkspaceFiles.java  Android 私有分块文件、路径/大小限制、同步写入与原子索引发布
native/android/EditorInputPolicy.java  普通 IME 退格适用范围与 65 ms 最短间隔，可由 JDK 单独测试
native/android/input-box-methods.java.inc  注入固定 InputBox 的单次退格路由，复用编辑器删除命令
native/android/runtime-sources.json  固定 NSH Java 源码版本和完整性清单
scripts/package-android.mjs     定制 DEX、APK 打包与压缩、清单对照、对齐和签名核验；--check-native 只验证原生补丁
native/android/packaging/OptimizeApk.java  打包机 JDK 工具，设置安装时解压、按库缓存 Zopfli 压缩结果、核验内容，不编入应用
tests/test-android-apk.py       比较同源签名 APK 文件、清单布尔值、原生库压缩与 ELF 加载段对齐、体积
web/                            NSH Web 宿主、加密会话、IndexedDB 工作区、文件桥接与书架启动页
scripts/setup.ps1               本地 Node.js/npm、NSH 升级、Web 组件安装与类型检查
scripts/dev-env.ps1             当前终端的本地 Node.js/npm、NSH 路径与 npm 缓存
scripts/setup-android.ps1       本地 JDK、Android SDK 与 NSH Android runtime 安装
scripts/android-env.ps1         当前终端的 JDK/SDK/adb 环境
scripts/nsh.mjs                 CLI 启动与 Android 命令的本地 JDK/SDK 自动发现
scripts/web-*.mjs               按模块开发预览和 NSH 正式站点打包、预加载与入口页生成
tests/                          全部测试源码及测试专用工程
tests/TestApp.tsx               编辑 UI 测试入口，先注入 Storage 夹具再加载正式界面
tests/ui-storage-fixture.ts     为交互测试注入种子数据，支持重开后的状态断言
tests/App.test.tsx              通用 UI 与人设创建/编辑/迁移/导入的无界面回归
tests/Android.test.tsx          Android 无界面交互与设备测试用例
tests/Autosave.test.tsx         手动时钟验证 60 秒期限、两类返回、重开、光标/格式与撤销保持
tests/BookDeletion.test.tsx     作品左滑/确认、空书架、正文留存、恢复及备份导入回归
tests/ChapterEditing.test.tsx   章节移动/持久性、选区计数、键盘桥接保留状态、字素退格与拖选松手保存
tests/Collections.test.tsx      作品切换、待定条目、左滑删除、位置及迁移/备份回归
tests/EditorUpdates.test.tsx    缩进、全本替换和四分区历史按钮的交互回归
tests/EmptyChapter.test.tsx     四种清空确认/取消、新空章豁免、空目录及大历史持久性
tests/Formatting.test.tsx       组合文字装饰、对齐、撤销和保存的无界面回归
tests/HistoryRetention.test.tsx 历史上限、恢复最早记录、导入与重新打开
tests/IdeaMove.test.tsx         正文移动、选区菜单、删除后续号、重开/导入和分区隔离回归
tests/Layout.test.tsx           Windows 原生三套配色、明暗底栏、宽窄屏切换、缩短视口及长正文光标截图
tests/MobileFeatures.test.tsx   Android 横竖屏书架入口、批注命中/关闭/长内容、选区与删除回归及截图
tests/RecoveryLayout.test.tsx   Windows 窄屏/短窗口弹窗与真实配额错误截图
tests/RotationProbe.test.tsx    Android 同一编辑页双向旋转时的批注命中、正文及格式保持
tests/SaveRecovery.test.tsx     Storage 故障注入、实际重试、历史状态清除及删除失败重开
tests/android-input.test.ts     本地 JDK 编译执行退格策略，验证组词/字段隔离与连续删除间隔
tests/android-workspace.test.ts 本地 JDK 验证私有文件适配器、Unicode/路径边界和索引失败保护
tests/book-history.test.ts      删除隔离、完整历史、迁移/校验、恢复与 HTML 导出单元测试
tests/chapter-transfer.test.ts  双向选区未带缩进、多段不重复、格式/批注与移动前原稿保护
tests/collections.test.ts       待定条目迁移、校验、导出及批注命中的单元回归
tests/file-storage.test.ts      分块失败/损坏/迁移重试保护及真实文件系统大于 8 MiB 往返
tests/formatting.test.ts        文字装饰组合与派生格式属性清理
tests/history-retention.test.ts 每本作品与已删除区独立数量上限、稳定排序及归档
tests/idea-move.test.ts         移动序号持久性、章节位置、旧数据校验与富文本摘取单元测试
tests/indentation.test.ts       正文与跨章段首缩进、旧稿修复及位置映射
tests/model.test.ts             数据模型、备份导入校验与文档导出
tests/persistence.test.ts       串行队列、定时合并、慢写入/序列化失败、真实保存结果与新稿恢复
tests/search.test.ts            富文本搜索与替换
tests/selection.test.ts         选区边界、Unicode 字素和选区计数
tests/selection-gesture.test.ts 手柄命中与边缘滚动
tests/workspace-storage.test.ts 大历史配额/无损封装、引用校验、空白判定与空目录备份
tests/test-web-storage.mjs      Playwright 实际 IndexedDB 大数据、事务中断、隔离和新页面回读
tests/test-themes-web.mjs       浏览器实际取色、刷新、键盘选择及窄屏触控主题回归
tests/native/                   Windows 生产文件后端大数据迁移/读写测试，使用独立应用标识
tests/android-storage/          独立 Android QA 包，验证迁移、缩进、历史上限、大数据写入及进程重开
tests/android-autosave/         用虚构作品验证正式编辑页、真实计时器、Java 写盘及冷启动读取
package.json                    项目信息、Node 版本要求与开发命令（含 dev:android 实机热更新）
tsconfig.json                   TypeScript 检查配置
nsh.json                        应用标识、打包、能力范围及 NSH 主题色角色声明
docs/demand.md                  原始需求与后续需求
docs/account-sync.md            账号登录与多端同步的协议、迁移、开发部署边界、域名证书及验收方案
docs/amend.md                   按实际日期记录的需求落实与问题修复
docs/dev.md                     开发环境、启动和命令
docs/structure.md               项目结构与模块职责
docs/curr_update.md             按时间记录的进度、验证与下一步
docs/function.md                固定的已完成功能清单、使用说明、数据规则与验证边界
docs/ANDROID_APK.md             Android 环境、APK 打包、签名与安装指南
```

2026-11-26 保存/空章回归及 4 张 Windows 原生截图位于 `test-results/recovery-20261126/`；存储迁移/历史上限证据位于 `test-results/storage-20261126/`；跨章缩进/现有正文修复的早期验证位于 `test-results/indent-20261126/`。最终已安装的 0.1.7 / build 9、签名与校验记录位于 `dist/android/0.1.7-build9/`；build 8、0.1.6 与 0.1.5 保留为历史产物。临时导出修复包及载荷差异检查、Android 存储 QA、正式升级/重开截图和核验脚本位于 `test-results/android/install-0.1.7/`。最新完整备份及逐字段核验报告位于 `backups/2026-11-26_update-0.1.7/`，不得作为缓存删除。

本地生成目录 `.tools/`（开发工具）、`.nsh/`（编译与类型缓存）、`dist/`（Web/APK 产物）和 `test-results/`（验证日志与截图）由 [.gitignore](../.gitignore) 排除，不作为源码提交。`test-results/account-sync/` 保存账号同步入口的 DNS、端口和公开证书核验记录。

2026-11-26 独立手机定时/离页保存验收证据位于 `test-results/android/autosave-20261126/`，包含虚构数据 APK、实际输入/返回脚本、累计事件时间戳、4 场景重启核验报告及截图。可复用入口保存在 `tests/android-autosave/`，不同应用 ID 隔离正式作品，生成缓存继续忽略；正式 build 9 APK 未重打包。

2026-11-23 本轮独立 Android QA 入口、虚构数据包、触屏/输入法截图及成功的 UI 树保存在 `test-results/android/editor-20261123/`；Windows 选区字数截图为 `test-results/editor-selection-phone.png` 等。正式 `dist/android/NovelEditor.apk` 未替换。

`backups/` 单独保存用户作品备份，已加入 Git 忽略；它不是构建缓存，清理构建产物时应保留。2026-11-18 六章作品的原始/恢复 JSON、TXT/HTML、逐章清单和校验值位于 `backups/2026-11-18_1730_before-update/`，同级 ZIP 另复制至仓库外 `C:\Users\LX\Documents\NovelEditor-Backups\`。恢复入口及规则见 [Android 备份记录](ANDROID_APK.md#2026-11-18-六章作品备份与待恢复)。临时转存工具源码和操作证据位于 `test-results/backup-recovery/`，手机临时工具已移除，备份恢复不依赖临时工具目录。

本轮正式安装与六章恢复证据位于 test-results/android/install-0.1.3/；安装前/恢复后/重启后的完整备份、两次逐章核验、清单与 SHA256 位于 backups/2026-11-18_1832_install-and-restore/，同名 ZIP 另存个人文档备份目录。此目录同样不是可清理的构建缓存。

2026-11-19 章节编辑与 0.1.4 更新证据位于 `test-results/android/editing-20261119/`；当时十五章作品的更新前/更新重开后完整 JSON 与逐字段核验报告保存在 `backups/2026-11-19_1847_update-0.1.4/`。正式旧版 APK/构建记录保存在 `dist/android/0.1.3-build4/`。完整备份保留，不随测试证据清理。

2026-11-23 最新正式产物为 `dist/android/NovelEditor.apk`（0.1.5 / build 6），签名、对齐、版本、安装/重开日志与构建清单位于同目录；旧 0.1.4 产物在 `dist/android/0.1.4-build5/`。更新前/重开后 30 章作品完整备份和逐字段相等报告在 `backups/2026-11-23_update-0.1.5/`，正式原生截图/XML/进程日志在 `test-results/android/install-0.1.5/`；备份不作为测试缓存清理。

实机启动截图和进程日志保存在 `test-results/android/`；NSH 开发宿主 APK 位于 `.nsh/android/NshDev.apk`，与 `dist/android/NovelEditor.apk` 的独立应用包用途不同。独立包的清单、签名、SHA256、安装结果、手机版本和启动记录统一保存在 `dist/android/`，便于将实际安装版本与构建产物对应。

`.tools/` 包含固定版本 Node.js、NSH、Android JDK/SDK、已校验下载缓存及 npm 缓存。升级时的旧 NSH 保存在 `.tools/nsh-backup-*`；APK 构建信息与 SHA256 位于 `dist/android/`。默认 Android Debug 密钥位于用户目录 `%USERPROFILE%\.android\debug.keystore`，不属于项目源码。

新增、删除、移动文件或改变模块职责时，在同一次变更中同步维护本表与相关文档链接，规则见 [AGENTS.md](../AGENTS.md)。

返回 [项目首页](../README.md) · [开发指南](dev.md) · [进度记录](curr_update.md)
