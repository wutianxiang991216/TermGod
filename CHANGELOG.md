# 更新日志 (Changelog)

本文件记录 **TermGod** 各正式版本的功能新增、体验优化与问题修复；语义化版本遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [0.1.4] - 2026-12-25

### 🎨 S09 轻盈叠色圆弧几何·斜金冠家族图标与文档截图焕新
- **全新 `S09` 轻盈叠色圆弧几何·斜金冠图标**：采用深祖母绿多层次半透明同心圆弧几何叠色（零高斯模糊）搭配左肩 `-20°` 一体无球暖金王冠与高对比纯白 `>` / 亮金光标 `_`，与 **SQLGod v1.4.3** 构成全新成对家族视觉形象；同步重制 `build/appicon.png`、多分辨率 Windows `build/windows/icon.ico` 与应用内 `frontend/public/favicon.png`。
- **文档与全套实机截图更新**：同步更新 `README.md`、7 章中文用户手册及版本下载说明至 `v0.1.4`，并基于最新构建版本重新采集 4 张实机 UI 展示截图。

## [0.1.3] - 2026-12-24

### 🎨 01-A 扁平 2D 皇冠家族图标与文档截图焕新
- **全新 01-A 极简扁平 2D 一体皇冠图标**：回归经典 SQLGod 家族纯粹扁平 2D 设计语言——Apple Squircle 深海蓝渐变圆角底搭配无缝一体化暖金皇冠（去除顶珠圆点，零立体凹凸）与高对比纯粹白色粗体 `>_` 终端提示符；同步与 **SQLGod v1.4.2** 保持对称姐妹视觉体系，重制 `build/appicon.png`、多分辨率 Windows `build/windows/icon.ico` 与应用内 `favicon.png`。
- **文档中心与全套界面截图同步刷新**：更新 `README.md`、7 章中文操作手册与版本下载说明（完整涵盖 `v0.1.2` 起新增的 Windows 安装包/便携版应用内自动替换重启机制），并基于隔离数据目录重新采集 4 张实机 UI 展示截图。

## [0.1.2] - 2026-12-24

### 🎨 品牌图标升级
- **全新 F1 茶杯头风格 2D 无脸戴冠图标**：采用 1930s 复古手绘墨线与水粉晕染工艺（深蓝宝石舞台底 + 暖金背光 + 复古斜戴金冠与纯净青光 `>_` 提示符），与 **SQLGod v1.4.1** 形成高度统一的成对家族图标，同步重制 `appicon.png`、Windows 多分辨率 `.ico` 与界面图标。

### 🛠️ 修复 Windows 应用内自动更新与安装向导体验
- **修复下载 `.exe` 安装包后界面无法正常拉起更新的问题**：将旧版 `exec.Command`（`CreateProcessW` 对带管理员清单的 NSIS 安装程序会触发 Windows **Error 740** 提权拒绝并引发旧进程文件锁定）全面重构为 `ShellExecuteW` 原生提权调度，并支持在**退出当前进程 → 静默覆盖原安装目录（`/S /D=`） → 以普通用户权限自动重启新版**。
- **修复便携版（`-portable.zip`）点击安装仅弹出资源管理器的问题**：下载校验通过后改为自动提取并验证 zip 内最新的 `TermGod.exe`（PE `MZ` 头与体积校验），在应用退出后安全备份旧文件并跨盘覆盖替换，随即自动重启新版；另外说明：由于 Wails 已将 Go 后端与前端界面静态单文件打包进 `TermGod.exe`，便携包与安装目录下仅含单文件可执行程序属正常精简设计。
- **全面优化 Windows NSIS 安装包向导（`project.nsi`）**：改为中文主引导界面、记忆并沿用用户上次自定义的安装目录（`InstallLocation`）、安装前自动清理残留占用进程，并在安装完成页支持一键勾选并启动 TermGod。
- **首次升级提示**：由于 `v0.1.1` 及更早版本内置的仍是旧版更新启动器，请先手动安装或解压替换一次 `v0.1.2`；自 `v0.1.2+` 起即可全程在应用内点击「立即重启并更新」一键完成升级。

## [0.1.1] - 2026-12-24

### 🛠️ 问题修复与交互体验升级
- **彻底修复 Windows 终端字符乱码问题**：移除在 Windows WebView2 分数 DPI 与多标签隐藏切换下易引发 GPU 纹理图集（Texture Atlas）索引错位的 WebGL 附加组件，切换为 `@xterm/xterm` 原生 DirectWrite DOM 高清渲染；同步加固 `TextDecoder` UTF-8 分片流连续性、重连状态重置及标签/字体切换重绘，并彻底解除浏览器 WebGL 上下文数量上限。
- **多窗格分屏顶栏容器自适应**：在 `TerminalPane` 顶栏引入基于自身宽度的 `ResizeObserver`（≥560px 全量展示 / 400–559px 收纳次要图标 / <400px 极简保留），放不下的工具自动收拢至 `...` 苹果毛玻璃下拉菜单，避免窄分屏下标题与延迟标签重叠。
- **右侧停靠文件管理顶栏优化**：`SessionFileDock` 顶栏改为基于面板实际宽度的三档自适应（宽栏完整图文 / 340–679px 紧凑 `24×24` 图标按钮 + 状态指示灯 / <340px `...` 溢出菜单），彻底消除右侧窄栏下状态文字撞击操作按钮的问题。
- **全新 01 号应用图标**：采用与 SQLGod 家族呼应的深海蓝底 + 棱面金冠 + 裸白 `>_`（去除多余白底框），同步重制 `appicon.png`、多分辨率 Windows `.ico` 与网页图标。
- **界面导航与文档体系完善**：新增极简 44px 最左侧 `ActivityRail`（主机树独占 100% 侧栏高度）、软件字体与终端字体独立设置引导，以及完整的 SQLGod 风格中文操作手册与界面截图展示；补全全局键盘监听 `Element.closest` 边界防护。

## [0.1.0] - 2026-12-23

### ✨ 核心亮点 (All-Stars Terminal Studio)
- **Apple-HIG 桌面专业工作台与多平台原生体验**
  - 轻量级 **Wails v2 + 纯 Go 后端 + React 19 / TypeScript / xterm.js WebGL** 架构，Windows 端采用原生无边框 DWM 圆角 + Mica 材质与原生右上角标题栏窗口按钮（`CGO_ENABLED=0` 零 C/C++ 编译依赖，单文件体积约 **16 MB**）。
  - 自动探测本机可用终端（Windows 自动识别 **PowerShell 7 / Windows PowerShell / CMD / WSL / Git Bash**；macOS / Linux 自动识别 **Zsh / Bash / Fish / sh**），提供浅色默认与一键深色切换、7 套系统强调色、6 套终端配色及状态栏 UI 缩放（75%–150%）。
- **Xterminal 集成式会话工作区与多格式文件预览**
  - 终端页内集成可自由停靠在**底部 / 右侧**的文件管理器（SSH 会话自动连接远程 SFTP，本地终端自动浏览本地文件系统）与**跟随目录 (`跟随目录`)**、拖拽本地文件直传 SFTP、以及内嵌/独立标签页**多格式文件预览编辑器**（代码/日志/配置语法高亮、Markdown 实时渲染/分栏对照、JSON 格式化/压缩、图片透明棋盘格缩放与 SVG 源码切换、PDF 内嵌阅读、二进制 Hex + ASCII 十六进制检视器，支持 `Ctrl+S` 原地保存本地及远程文本）。
  - 右侧模块化抽屉集合 **实时服务器监控**（无 Agent 采集远程 Linux `/proc` 与本机 Windows/macOS/Linux CPU 折线图、内存/Swap、网卡 RX/TX 速率、磁盘分区、Top 进程）、**AI 助手**、**快捷命令**、**命令历史** 与 **主机 Markdown 笔记**。
- **WindTerm + Warp + Xshell + MobaXterm 运维效率工具集**
  - **WindTerm 语义高亮与历史**：ANSI 安全流式正则关键字高亮（错误红 / 警告橙 / 成功绿 / IPv4 青 / HTTP 蓝，支持自定义规则）、去重命令历史与终端底部智能补全条、会话录制与 `.log` 日志导出、实时 RTT 延迟显示与断线自动重连。
  - **Warp AI 助手与参数化工作流**：支持 DeepSeek / OpenAI / 本地 Ollama / 任意 OpenAI 兼容接口，一键诊断最近终端报错并生成可执行命令；支持 `{{变量名:默认值}}` 参数化命令片段弹窗。
  - **Xshell 级分屏与跨标签广播 + 批量并发执行**：递归水平/垂直分屏、同标签多窗格与跨标签多主机并发广播输入；独立**批量执行**工作台并发执行命令并展示各主机退出码、耗时与输出。
  - **MobaXterm 网络工具箱与 Telnet**：内置纯 Go **TCP Ping 实时趋势图**、**并发端口扫描**、**DNS 多记录解析**、**本机网卡信息** 及纯 Go **Telnet (IAC/NAWS)** 客户端与局部/远程/SOCKS5 端口转发管理。
- **Argon2id + AES-256-GCM 加密本地金库与零信任云同步**
  - 支持快速免密模式（`0600` 本机密钥文件）与主密码锁定模式、`~/.ssh/config` 与 `~/.ssh` 密钥一键导入、Ed25519 / RSA-4096 密钥生成、JumpHost 多跳代理与 TOFU 主机指纹校验弹窗。
  - 内置 **GitHub Gist / Gitee Gist / WebDAV** 端到端加密云同步，云端仅保存加密 `.tgod` 密文快照。

### 📦 全平台安装包支持
- **Windows (`amd64`)**：`TermGod-0.1.0-windows-amd64-setup.exe`（NSIS 安装包）与 `TermGod-0.1.0-windows-amd64-portable.zip`（便携免安装版）。
- **macOS (`Universal: arm64 + x64`)**：`TermGod-0.1.0-macos-universal.dmg`（拖拽安装镜像）与 `.zip`。
- **Linux (`amd64`)**：`TermGod-0.1.0-linux-amd64.deb`、`TermGod-0.1.0-linux-amd64.rpm`、`TermGod-0.1.0-linux-amd64.AppImage` 与 `.tar.gz`。
