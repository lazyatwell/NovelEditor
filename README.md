# 拾墨 · Novel Editor

一个以本机保存为基础的个人小说编辑器，支持独立书架、章节管理、富文本写作、搜索替换、批注、历史记录与备份导出。
使用 [Native Shell / NSH](https://github.com/longbridge/nsh)，同一套 TSX 用于桌面、移动端和 Web。

## 文档导航

| 文档 | 内容 |
| --- | --- |
| [需求](docs/demand.md) | 原始需求与后续需求 |
| [账号登录与多端同步方案](docs/account-sync.md) | 服务端、同步协议、域名证书及验收范围 |
| [书架、账号与编辑界面设计](docs/DESIGN.md) | 更新徽标、账号页、冲突处理与编辑器底栏 |
| [修复记录](docs/amend.md) | 按实际日期记录的需求落实、修复与验证 |
| [开发指南](docs/dev.md) | 环境与启动、开发命令 |
| [客户端更新发布](docs/dev.md#客户端版本与手动发布) | 三端版本号、上传目录和发布步骤 |
| [项目结构](docs/structure.md) | 文件目录与模块职责 |
| [进度记录](docs/curr_update.md) | 按时间记录的当前进度、验证与下一步 |
| [已完成功能清单与使用说明](docs/function.md) | 固定功能记录、使用规则、验证边界与现有限制 |
| [Android APK 指引](docs/ANDROID_APK.md) | 环境准备、打包、签名、安装与排错 |

## 部署与服务管理

在 Windows 运行 `node scripts/build-sync.mjs release`。将 Linux amd64 发布包传到目标服务器并解压，在解压目录运行以下命令。将 `.env` 中的示例域名换成自己的域名。新模板默认使用 HTTPS 443，部署账号需能监听该端口。

```sh
umask 077
test -f .env || cp .env.example .env
chmod 600 .env
${EDITOR:-vi} .env
bash deploy.sh
```

以部署账号运行。自备证书时填写 `TLS_CERT_FILE` 和 `TLS_KEY_FILE`。两项均留空时，在私有 `.env` 填入 `CLOUDFLARE_API_TOKEN`，脚本会通过 DNS-01 申请并自动续签。

升级或换域名仍运行 `bash deploy.sh`。脚本检查并停止旧服务、备份数据库、切换配置，再启动并验证 HTTPS。托管域名变更时会重新签发，成功后仅续签新域名。日常可用以下命令控制服务和开机自启。

```sh
systemctl --user start novel-editor-sync        # 立即启动
systemctl --user stop novel-editor-sync         # 立即停止
systemctl --user enable novel-editor-sync       # 开机启动
systemctl --user disable novel-editor-sync      # 取消开机启动
systemctl --user status novel-editor-sync       # 查看状态
```

在书架点「账号」，用管理员提供的一次性邀请码开户。登录后点右上角的用户名可再次进入账号页。生成邀请码、备份保留规则、配置 DNS-01 续签及升级步骤见[部署与维护](docs/dev.md#账号服务的部署与维护)。Windows 便携包、Android APK 和 Linux 发布包见[下载入口](docs/dev.md#账号与同步服务开发环境)。
