# Android APK 打包指引

本指南对应本仓库的 **NSH v0.4.0、Node.js 24+、Windows PowerShell**。目标是生成可安装的 APK；不包含 Google Play 的 AAB / 上架流程。命令均在项目根目录执行。

**2026-11-09 本机验证结果：** 已成功生成 [NovelEditor.apk](../dist/android/NovelEditor.apk)（约 37.3 MB），应用 ID `app.noveleditor.shimo`，版本 `0.1.1` / build `2`，适用于 Android 9+ 的 `arm64-v8a` 设备。修复手机键盘遮挡、正文独立页面和触屏选区。使用与 0.1.0 相同的 Android Debug 测试签名，可覆盖安装同签名旧版；签名和 16 KB 原生库对齐校验通过。当前没有连接设备，尚未实机安装验证。构建信息和 SHA256 分别位于 `dist/android/build-info.json`、`dist/android/NovelEditor.apk.sha256`。`dist/` 未纳入 Git，其他机器需重新构建。

本地工具已验证：Microsoft OpenJDK `21.0.13.0.2+1`、Command-line Tools `22.0`、SDK Platform API `35`、Build-Tools `35.0.1`、Platform-Tools `37.0.1`。后两节中的通用 Android Studio 安装方式可作为另一种环境选择；使用已配置的项目本地环境时，只需加载 `android-env.ps1`。

本项目是纯 TSX 应用，入口为 `App.tsx`。NSH 将应用字节码与发行包自带的 Android runtime 合并，调用 Android SDK 构建工具生成 APK，无需创建 Gradle 工程，也无需安装 Rust / NDK。只有后续添加 Rust 原生扩展时才需要额外工具链。详见 [NSH 打包文档](https://nsh.dev/docs/packaging)。

## 项目本地安装方式

不需要 Android Studio 图形界面时，可使用仓库中的安装脚本。它安装 Microsoft OpenJDK 21.0.13、固定版本的 Google Command-line Tools，以及下文要求的 SDK 组件，全部保存在 `.tools/android/`。JDK 与 Command-line Tools 下载均校验固定 SHA256。来源：[Microsoft OpenJDK](https://learn.microsoft.com/en-us/java/openjdk/download)、[Android 官方工具下载](https://developer.android.com/studio)。

阅读并同意 [Android SDK 许可](https://developer.android.com/studio#terms) 后执行：

```powershell
powershell -NoProfile -File scripts/setup-android.ps1 -AcceptAndroidSdkLicense
. .\scripts\android-env.ps1
```

`-AcceptAndroidSdkLicense` 表示同意下载和安装所需 SDK 组件的许可；首次运行时，在 SDK Manager 自身的 `Accept? (y/N)` 提示中输入 `y`。不传此参数时只准备 JDK，随后停止。脚本不修改系统 Java、系统 PATH 或安全策略；每次新开终端需重新加载 `android-env.ps1`。本机原有 Java 8 不适合这套新版 SDK 工具。

也可通过 `npm.cmd run setup:android -- -AcceptAndroidSdkLicense` 调用同一脚本。本文带参数的 npm 命令使用 `npm.cmd`，避免部分 PowerShell/npm.ps1 组合丢失 `--` 参数分隔符。

## 1. 先确认 NSH CLI 可执行

```powershell
npm run setup
node scripts/nsh.mjs --version
```

版本应为 `0.4.0`。项目工具位于 `.tools/nsh/`，无需全局安装 NSH。

**此前遇到的问题：** 本机首次执行未签名的 `nsh.exe` 时曾被 Windows 应用控制策略拦截；本次后续常规命令已成功完成检查、测试和 APK 打包，未修改安全策略。如果该错误再次出现，应由设备管理员按组织规则审核，或使用允许执行官方 NSH 的构建机器。`npm run build:web` 只能产出 Web 文件，不能替代 APK 打包。

## 2. 安装 Android SDK 与 JDK

安装官方 [Android Studio](https://developer.android.com/studio)，在 **SDK Manager** 中确认安装：

| 分类 | 组件 |
| --- | --- |
| SDK Platforms | Android 15 / API 35（`platforms;android-35`） |
| SDK Tools | Android SDK Build-Tools 35.0.1（勾选 Show Package Details 选择版本） |
| SDK Tools | Android SDK Platform-Tools（包含 `adb`） |
| SDK Tools | Android SDK Command-line Tools (latest) |

NSH v0.4.0 使用 API 35 构建，APK 最低支持 Android 9 / API 28。它会选用 SDK 目录中版本最新的 Build-Tools；35.0.1 是该版本缺失工具时提示安装的版本。以上行为可核对 [v0.4.0 Android 打包实现](https://github.com/longbridge/nsh/blob/v0.4.0/crates/nsh-cli/src/android.rs)。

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

这里使用 NSH v0.4.0 文档中沿用的 `sdkmanager` 命令；Google 当前文档另提供了更新的 Android CLI 迁移说明。SDK Manager 图形界面也能完成上述安装。参考 [Android SDK Manager 文档](https://developer.android.com/tools/sdkmanager)。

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
  "version": "0.1.1",
  "build": 2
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

## 6. 使用自己的发布签名

仅首次发布前生成密钥，保存在仓库之外并妥善备份。下面使用 PKCS12；NSH v0.4.0 给密钥库与私钥传入同一个密码，因此两者必须一致。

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
| 缺少 `classes.dex` / `libnsh.so` | 保持 NSH CLI 与同版本 Android runtime 的完整发行目录。 |
| `INSTALL_FAILED_NO_MATCHING_ABIS` | APK 架构与设备不匹配，重新选择 `--abi`。 |
| 设备 `unauthorized` / 找不到设备 | 检查手机授权提示、USB 数据线、Windows 设备驱动或模拟器状态。 |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | 通常是已有应用与新 APK 签名不同。用原密钥重打包；如需独立测试，可用独立应用 ID。不要为修复安装问题直接卸载含有作品的应用。 |
| 版本降级被拒绝 | 增加 `nsh.json` 的 `build`，重新构建并保持原签名。 |

当前移动端原生文件选择、系统分享尚未接入；可先使用应用里的备份文本迁移。NSH `Storage` 总容量为 5 MB，正文与历史共用；更新、卸载或切换签名前先导出并核对备份。Web 与 Android 的本机数据相互独立，不会自动同步。

0.1.1 已通过 22 项核心测试、3 项通用无界面 UI 测试、4 项 Android 无界面交互测试、2 项 Windows 原生布局测试，以及 NSH 检查、Web 构建和 APK 签名/对齐校验。新增用例覆盖独立编辑页面、系统返回、输入后全选复制与加粗、长按选词、拖动选区、选区批注和缩小视口。原生截图已检查短正文与长正文在 390×360 可用空间中的布局及文末定位。Android 真实软键盘、中文输入法和触屏手势仍需按上述流程在实机验收。

返回 [项目首页](../README.md) · [开发指南](dev.md) · [进度记录](curr_update.md) · [修复记录](amend.md)
