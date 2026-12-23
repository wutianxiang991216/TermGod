# 更新日志 (Changelog)

本文件记录 **TermGod** 各正式版本的功能新增、体验优化与问题修复；语义化版本遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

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
