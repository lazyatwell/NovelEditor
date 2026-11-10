# 项目结构

以下路径均相对项目根目录。最近更新：2026-11-10。

```text
README.md                       项目简介、文档导航和本地产物入口
AGENTS.md                       后续变更的文档同步维护约定
App.tsx                         应用入口及加载/恢复错误界面
store.ts                        工作区状态与写入入口
components/Writer.tsx           原生富文本编辑会话、格式工具栏与正文滚动
components/TouchSelection.tsx   手机长按选字与选区拖动手柄
components/SearchReplace.tsx    搜索面板、定位、高亮和替换事务
components/ui.tsx               通用输入与按钮
pages/Workspace.tsx             书架、目录、独立编辑页面、批注与弹窗
lib/model.ts                    文档模型、章节规则、快照及备份校验
lib/persistence.ts              串行保存与失败重试
lib/search.ts                   富文本位置映射、字面搜索与替换步骤
lib/selection.ts                手机选字的 Unicode 边界与末尾文本位置
lib/export.ts                   HTML 文档输出与文本转义
lib/files.ts                    Web / 桌面文件操作
web/                            NSH Web 宿主与下载/选择文件桥接
scripts/                        工具安装、CLI 启动、Web 编译与服务
tests/                          数据模型、保存队列、搜索与选区边界测试
App.test.tsx                    NSH 通用 UI 测试
Android.test.tsx                Android 无界面交互与设备测试用例
Layout.test.tsx                 原生窄屏渲染、键盘缩小视口及长正文光标截图
package.json                    项目信息、Node 版本要求与开发命令
tsconfig.json                   TypeScript 检查配置
nsh.json                        应用标识、打包及能力范围
docs/demand.md                  原始需求与后续需求
docs/amend.md                   按实际日期记录的需求落实与问题修复
docs/dev.md                     开发环境、启动和命令
docs/structure.md               项目结构与模块职责
docs/curr_update.md             按时间记录的进度、验证与下一步
docs/function.md                功能使用说明、搜索替换、数据与导出
docs/ANDROID_APK.md             Android 环境、APK 打包、签名与安装指南
```

本地生成目录 `.tools/`（开发工具）、`.nsh/`（编译与类型缓存）、`dist/`（Web/APK 产物）和 `test-results/`（验证日志与截图）由 [.gitignore](../.gitignore) 排除，不作为源码提交。

新增、删除、移动文件或改变模块职责时，在同一次变更中同步维护本表与相关文档链接，规则见 [AGENTS.md](../AGENTS.md)。

返回 [项目首页](../README.md) · [开发指南](dev.md) · [进度记录](curr_update.md)
