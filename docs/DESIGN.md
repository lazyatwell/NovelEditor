# 书架、账号与编辑界面

## 同步冲突的选择与逐块处理

作者在「账号与同步」选择采用哪一版，或进入「手动解决冲突」逐块核对。账号控制器保管两版和待上传操作，手动页只保管本轮选择。桌面、Web 和手机共用文字按钮，支持触控、Tab、Enter 和系统返回。长稿在比较区滚动，保留取消、逐块选择和提交入口。

| 变化 | 呈现与动效 |
| --- | --- |
| 检出冲突、选择整版 | 同步操作下方显示方案。两种覆盖都先原位提示影响，再确认或取消。沿用 `Action` 的悬停、按下透明度、焦点环和禁用态。 |
| 进入手动处理、取消或返回 | 沿用 `NavStack` 的平台进退场与系统减弱动态效果设置。取消只销毁本轮选择，返回原账号页。 |
| 切换冲突块、改选 | 本地用绿色、云端用蓝色，另标来源。块号、处理进度和选中按钮同步更新。长文切换直接回到块首，避免跳动干扰对照。 |
| 提交、重试与失败 | 未选完禁用提交。提交时锁定重复操作，沿用同步圆环和状态文字，减少动态效果时圆环静止。错误在操作附近显示。无额外拖拽、持续动画或弹窗。 |

2026-12-29 在 Edge 检查[亮色方案页](../test-results/account-sync/conflict-choices-light.png)、[暗色窄屏方案页](../test-results/account-sync/conflict-choices-dark.png)、[亮色对照](../test-results/account-sync/conflict-light.png)和[暗色对照](../test-results/account-sync/conflict-dark.png)。Windows 原生渲染覆盖[正文首块](../test-results/account-sync/conflict-windows-light.png)和[窄屏选完](../test-results/account-sync/conflict-windows-dark.png)。两种配色下圆角、字号、间距、页首与比较区对齐正常，底部操作完整。已检查悬停、点击、Enter、触控模拟、逐块切换、选中与禁用、进退场、上传等待及失败重试。未逐帧核对按压样式及转场，未验系统读屏和 Android 原生渲染。

## 账号页同步动效

- 手动或自动同步开始时，页首状态行显示「正在同步」和 16 像素的主题色圆环。沿用 NSH 的 `animate-spin` 匀速循环，开启减少动态效果时保留静态提示。同步完成、失败或退出账号时立即移除圆环，原位显示结果。等待重试期间不转动。
- 「同步云端」沿用 `Action` 的悬停、按压、键盘焦点与禁用反馈，同步期间禁用，保持位置与名称。打开账号页时读取当前任务状态，离开页面只卸载动效。无新增弹窗、拖拽或选择切换。

2026-12-23 在 Edge 检查[亮色桌面](../test-results/account-sync/spinner-light.png)与[暗色窄屏](../test-results/account-sync/spinner-dark.png)。圆环轮廓、字号、间距、对齐、主题色与按钮禁用状态符合设计，长用户名正常换行。已用悬停、点击和 Enter 触发操作，验证旋转、静态提示和结束移除。未逐帧检查按压及悬停样式，未验系统读屏和 Android 原生渲染。

## 导入作品

沿用现有弹窗与按钮反馈。选文件或读取大段剪贴板内容后，在输入框原位显示来源和「改用文本」，不将整份书稿送入系统输入框。取消文件选择保留上次内容，关闭窗口清空待导入内容。校验失败在窗口内说明如何重新下载，重新选择时清除旧提示。状态切换不添加动画。

2026-12-23 在 Edge 390 × 844 触屏视口核对[亮色](../test-results/mobile-backup/light.png)和[暗色](../test-results/mobile-backup/dark.png)。弹窗圆角、字号、间距、对齐和主题配色沿用现有样式，来源提示和确认按钮完整可见。选择、关闭和确认已操作。未单独检查悬停、按下瞬间、过渡动画、读屏或 Android 原生渲染。

## 主题选择

书架顶栏保留一个「主题」入口，依次列出东方国风、专业效率、暗色模式。新工作区默认东方国风。菜单显示各项名称和主色，已选项另标「当前」。窄屏使用短标签，为账号名和导出操作留出空间。[默认国风书架](../test-results/themes/windows-default-oriental.png) · [三项菜单](../test-results/themes/web-three-picker-360.png)

| 状态变化 | 呈现与交互 |
| --- | --- |
| 打开或取消选择 | 桌面在入口下展开列表，触屏使用 NSH 的选择面板。可用键盘移动、确认或取消。取消后保留原主题。 |
| 选择主题 | 当前页面原位换色并收起列表。书架、编辑器与账号页共用背景、正文、主色、辅助色和反馈色。 |
| 恢复之前的工作区或切换账号 | 读取工作区的主题后更新界面。保存和同步继续用红绿圆点及文字区分。 |

2026-12-08 在 Windows 原生渲染和 Edge 中检查了最初四套配色的卡片边界、按钮圆角、字号、层级和对齐。360 像素宽时可完整显示访客账号、主题和导出。四套配色各核算了 12 组文字与底色，最低对比度为 4.84∶1。Edge 在减弱动态效果下验证了键盘选择、取消和焦点环，另用触控模拟验证底部面板。Android 真机及系统读屏播报待验。[专业效率](../test-results/themes/windows-light.png) · [改版前的创意现代](../test-results/themes/windows-creative.png) · [东方国风](../test-results/themes/windows-oriental.png) · [暗色模式](../test-results/themes/windows-dark.png) · [窄屏选择器](../test-results/themes/web-picker-360.png) · [触控面板](../test-results/themes/web-touch-picker.png)

### 简约米色

此配色已于同日从主题列表移除，以下是调整过程的本地渲染记录。页面、侧栏与主按钮使用米色 `#F9F5EE`。主按钮的纯黑文字与底色对比度为 19.32∶1。当前作品、分区和章节使用纯黑底配纯白字，对比度为 21∶1。[当时的 Windows 书架](../test-results/themes/windows-beige.png) · [当时的 Edge 书架](../test-results/themes/web-beige.png)

编辑区采用白色纸面、黑色插入光标和半透明黑色选区。批注、普通搜索匹配与当前匹配使用不同深浅的米灰色，保存与同步继续使用带文字的红绿状态点。[编辑器选区](../test-results/themes/web-beige-editor.png)

### 简约黑白

改为「简约米色」前，「编辑正文」和「导出」使用炭灰 `#323232` 底与雾白 `#F7F7F7` 文字，对比度为 11.97∶1。当前作品、分区和章节使用银灰 `#D6D6D6` 底色，选中章节的深灰 `#303030` 标题与底色对比度为 9.08∶1。正文用 `#242424`，页面用 `#F3F3F3`，卡片用 `#FAFAFA`。底栏沿用红绿圆点和对应的保存、同步文字。[当时的 Windows 书架](../test-results/themes/windows-monochrome.png) · [当时的 Edge 书架](../test-results/themes/web-monochrome.png)

## 编辑器底栏

| 状态变化 | 呈现与交互 |
| --- | --- |
| 修改正文或光标位置 | 字数随输入更新。本机保存与云端同步各用圆点和文字显示，竖线分隔。改动后两项立即转为红点，写盘成功后保存项转绿，云端确认后同步项转绿。文字原位切换，兼容减弱动态效果。 |
| 保存失败或云端暂不可用 | 保留「保存失败」或「待同步」文字及红点。保存失败沿用原有的错误说明和重试按钮。访客看到「待同步」。 |
| 旋转、窄屏或弹出键盘 | 底栏位于系统安全区内，内容从手机底部和两角向内留白。宽度不足时选中字数先单独成行，章节与全书字数尽量和状态同排。更窄时两项状态与竖线整体换行。键盘打开时收紧底部留白。 |

2026-12-08 在 OPPO PLS120 竖屏和真实输入法上方核对了字数与两个绿点的边界、基线和分隔线。Windows 原生明暗截图覆盖红点、绿点、12 点字号和窄屏换行。状态原位更新，圆点旁的文字同时表达含义。底栏为只读内容，不增加键盘焦点和按压动作。系统读屏播报待验。[OPPO 编辑页](../test-results/android/editor-footer-20261208/build20-editor.png) · [OPPO 键盘](../test-results/android/editor-footer-20261208/build20-keyboard.png) · [明色](../test-results/editor-selection-phone.png) · [暗色](../test-results/editor-footer-dark.png)

## 书架版本入口

| 状态变化 | 呈现与交互 |
| --- | --- |
| 打开书架 | 页脚显示本端正式版本号和东八区发布时间，预留更新按钮的高度。 |
| 发现本端新版 | 版本号旁出现 8 点红色圆点。按钮沿用待处理状态色，桌面点击区域为 32 点，窄屏触控区域为 48 点。圆点即时出现，兼容减弱动态效果。 |
| 悬停、键盘聚焦或按下 | 按钮有悬停底色、可见焦点和按下反馈。读屏标签包含「发现新版本」及本端的下载或刷新动作。 |
| 执行更新 | 操作进行时禁止重复点击。Web 保存失败时留在原页，系统无法打开下载时保留按钮，错误沿用现有提示。 |

2026-12-08 核对了圆角、字号、间距、基线和明暗主题的文字对比。204 点宽的原生侧栏和 390 像素宽的浏览器书架都可同排显示版本与徽标。Edge 已通过键盘激活更新。系统读屏播报与 Android 真机触控留待实机验收。[Windows 明色](../test-results/updates/windows-light.png) · [Windows 暗色](../test-results/updates/windows-dark.png) · [Web 明色](../test-results/updates/shelf-light.png) · [窄屏暗色](../test-results/updates/shelf-dark-mobile.png)

同日改为正式版本号和红点后，Windows 明暗主题与 Edge 桌面、窄屏均已目视核对。8 点圆点与版本文字垂直居中，形状和间距在主题切换后保持一致。Edge 已通过读屏名称定位按钮，并用回车触发保稿刷新。系统读屏、Android 真机触控待验。[Windows 明色红点](../test-results/updates/version-dot-windows-light.png) · [Windows 暗色红点](../test-results/updates/version-dot-windows-dark.png) · [Web 明色红点](../test-results/updates/version-dot-web-light.png) · [窄屏暗色红点](../test-results/updates/version-dot-web-dark-mobile.png)

## 账号页

书架为访客和账号共用的写作入口，账号页用现有操作按钮、文本框、标题和状态提示。登录、邀请码开户、密码重设各自只显示所需字段。密码使用系统遮挡输入。手机使用纵向滚动和系统返回，桌面表单限制宽度并保留键盘焦点顺序。

| 状态变化 | 呈现与交互 |
| --- | --- |
| 打开账号页或返回书架 | 标题与返回按钮位于系统安全区域内，表单可在键盘上方滚动。登录成功沿用原生返回转场回到主页，云端同步在后台继续。 |
| 书架上的账号身份变化 | 登录或恢复有效会话后，在原按钮显示服务器返回的用户名。退出或会话失效后显示「账号」。长名在可用宽度内单行省略，按钮的无障碍名称保留全文。 |
| 刷新或重开后的书架 | 当前标签页刷新或移动端重启时，先显示本机恢复的账号和书架，随后在后台核对会话。确认设备已被撤销时提示重新登录。 |
| 提交登录或同步 | 登录失败在原表单显示错误并允许重试。手动核对使用「同步云端」，同步状态沿用账号页的文字反馈。 |
| 选择本机作品或冲突处理 | 按钮选中态即时反映选择。采用云端版和采用本地版均需再次确认，手动处理可取消。 |
| 密码显隐 | 输入框末端的眼睛按钮在原位切换，保留已输入内容。切换表单后恢复遮挡，屏幕阅读器读出下一步操作。 |
| 重设密码 | 仅在会话有效时展开本账号的改密表单。成功后收起表单并回到登录状态。 |

2026-12-08 用 50 字符用户名验证了 360 像素宽的书架。登录后窄屏收起品牌英文副标题，为用户名留出宽度。明暗两种主题均可辨认名字开头，主题与导出按钮完整可见。按钮的无障碍名称保留完整用户名。[明色](../test-results/account-sync/username-light.png) · [暗色](../test-results/account-sync/username-dark.png)

build 18 的标题栏按设备安全区留白。在 OPPO PLS120 上核对了标题、状态栏和返回按钮边界，实际点击返回成功。移动 Web 在 44 像素顶部安全区下检查了明暗两种主题的对齐、字号、圆角和输入框间距，并用 Enter 返回主页。[OPPO 标题栏](../test-results/android/account-navigation-20261208/after-header.png) · [明色表单](../test-results/account-sync/mobile-account-light.png) · [暗色表单](../test-results/account-sync/mobile-account-dark.png)

2026-12-08 在 Windows 原生渲染中核对了桌面登录表单和窄屏邀请码表单，两种宽度的操作按钮均完整可见。独立浏览器验证了实际离线冲突与副本操作。[桌面渲染](../test-results/account-sync/account-desktop.png) · [窄屏渲染](../test-results/account-sync/account-narrow.png)
