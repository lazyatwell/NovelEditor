# 拾墨 · Novel Editor

一个以本机保存为基础的个人小说编辑器，支持独立书架、章节管理、富文本写作、搜索替换、批注、历史记录与备份导出。
使用 [Native Shell / NSH](https://github.com/longbridge/nsh)，同一套 TSX 用于桌面、移动端和 Web。

## 文档导航

| 文档 | 内容 |
| --- | --- |
| [需求](docs/demand.md) | 原始需求与后续需求 |
| [修复记录](docs/amend.md) | 按实际日期记录的需求落实、修复与验证 |
| [开发指南](docs/dev.md) | 环境与启动、开发命令 |
| [项目结构](docs/structure.md) | 文件目录与模块职责 |
| [进度记录](docs/curr_update.md) | 按时间记录的当前进度、验证与下一步 |
| [功能说明](docs/function.md) | 搜索替换、数据保存与导出 |
| [Android APK 指引](docs/ANDROID_APK.md) | 环境准备、打包、签名、安装与排错 |

本地已构建的 [Android 测试 APK](dist/android/NovelEditor.apk) 位于 `dist/android/`；该目录不提交到 Git，其他机器请按打包指引生成。

后续需求、修复与开发文档统一维护在 `docs/`，同步维护规则见 [AGENTS.md](AGENTS.md)。
