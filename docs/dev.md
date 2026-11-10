# 开发指南

以下命令和代码中的项目路径均以项目根目录为基准，请在根目录执行命令。

## 环境与启动

要求 **Node.js 24+**。应用本身不依赖 npm 运行时包；开发脚本使用 Node 内置功能。

Windows PowerShell：

```powershell
npm run setup
npm run dev:web
```

打开 **http://127.0.0.1:4173**。开发服务器仅监听本机；修改源码后刷新页面。首次安装下载约 402 MiB 的 NSH 官方 Windows 发行包和官方 Web 编译器，写入项目 `.tools/`，校验 SHA256，不修改系统 PATH。

原生 Windows 开发（系统允许执行 NSH CLI 时）：

```powershell
npm run dev
```

**本机验证状态：** NSH v0.4.0 已完成原生检查、无界面 UI 测试与 Android APK 打包。首次执行时曾遇到 Windows 应用控制策略拦截，后续常规构建已成功；项目未修改系统安全策略。Web 开发使用 NSH 官方 playground WebAssembly 编译器和官方 Web runtime，运行相同的组件代码。Windows 程序打包与 Android 实机安装仍待验证。

官方 playground 编译器端点会更新；项目用 SHA256 锁定本次验证的文件。校验失败时应核对 NSH 版本兼容性后更新锁定值，不应跳过校验。

## 开发命令

| 命令 | 用途 |
| --- | --- |
| `npm run setup` | 安装/校验项目本地开发工具 |
| `npm run setup:android` | 准备项目本地 JDK；接受 SDK 许可后按 [APK 指引](ANDROID_APK.md) 安装 Android SDK |
| `npm run dev:web` | 启动本机 Web 预览，默认 4173 端口 |
| `npm run check:web` | 用 NSH 官方编译器检查全部应用模块；不是 TypeScript 类型检查 |
| `npm run build:web` | 生成 `dist/` 静态 Web 程序，需通过 HTTP(S) 服务访问 |
| `npm test` | Node 原生测试：数据模型、导入校验、导出、保存队列、搜索替换 |
| `npm run dev` | NSH Windows 原生开发 |
| `npm run check` | NSH 类型检查，需 CLI 可执行及其 TypeScript 检查环境 |
| `npm run build` | NSH 原生应用构建 |
| `npm run test:ui` | NSH 无界面 UI 测试 |
| `npm run test:android:ui` | Android 平台的无界面搜索替换/撤销测试 |
| `npm run test:android` | 在已连接的 Android 设备上运行专用用例，会安装测试宿主 |
| `npm run test:windows` | NSH Windows 原生 UI 测试 |
| `npm run test:layout` | Windows 原生渲染验证 390×844 / 390×360 编辑页及长正文光标，截图保存在 `test-results/` |
| `npm run package:windows` | 打包 Windows 程序 |
| `npm run package:android` | 打包 Android 程序，需 Android SDK/JDK 环境 |
| `npm run package:web` | 使用 NSH CLI 的正式 Web 打包链路 |

原生工具版本固定为 **NSH v0.4.0**。也可以用 `NSH_BIN` 指定其他安装位置。iOS 构建需要 macOS / Xcode；本仓库尚未完成 Android/iOS 实机验证。

Android 的 SDK/JDK 准备、测试 APK、发布签名、安装和排错步骤见独立文档：**[Android APK 打包指引](ANDROID_APK.md)**。

本地已生成 [Android 测试 APK](../dist/android/NovelEditor.apk)（`0.1.1` / build `2`，Android 9+，`arm64-v8a`，约 37.3 MB）。已通过签名及对齐校验，并确认签名与旧版一致，可覆盖同签名旧版；尚未实机安装。构建信息与 SHA256 位于 `dist/android/`。该目录不提交到 Git。

## 参考资料

参考：[NSH 安装](https://nsh.dev/docs/installation)、[RichEditor](https://nsh.dev/elements/rich-editor)、[持久化 Storage](https://nsh.dev/modules/nsh#storage)、[打包](https://nsh.dev/docs/packaging)。

返回 [项目首页](../README.md) · [项目结构](structure.md) · [Android APK 指引](ANDROID_APK.md)
