[← 上一章：端到端加密云同步与本地安全](./cloud-sync-and-security.md) · [返回手册目录](./README.md) · [查看更新日志 →](../CHANGELOG.md)

# ⌨️ 快捷键大全与常见 FAQ

本页整理了 **TermGod** 经源码核实的 Windows / Linux 与 macOS 跨平台快捷键对照表、原生数据存储路径，以及首次启动、系统签名、Linux 依赖、Shell 控制键防冲突和超大文件预览等高频问题解答。

---

## 一、全量快捷键对照表

> [!IMPORTANT]
> **Windows / Linux 绝不劫持 Shell 控制键**：当焦点位于终端内部（`.xterm`）时，TermGod 刻意避开了原生终端常用控制组合——`Ctrl+D`（EOF 退出）、`Ctrl+W`（删除前词）、`Ctrl+L`（清屏）、`Ctrl+R`（反向历史搜索）、`Ctrl+K`（删至行尾）及无选区时的 `Ctrl+C`（发送 `^C` 中断）全部**原样透传给远端 Shell / PowerShell**！应用级分屏、关闭与命令面板操作已映射为不冲突的组合键。

### 1. 全局导航与工作区快捷键

| 功能描述 | Windows / Linux | macOS | 补充说明 |
| :--- | :---: | :---: | :--- |
| **打开 / 关闭命令面板（快速搜索）** | `Ctrl + Shift + P`<br>`Ctrl + Shift + K`<br>*（非终端区域也支持 `Ctrl + K`）* | `⌘ K` | 支持搜索主机、已打开标签页、命令片段、快捷操作，或直接输入 `ssh user@host:22` 回车快速直连 |
| **显示 / 隐藏左侧边栏** | `Ctrl + Shift + S` | `⌘ ⇧ S` | 展开或收起主机树与功能导航 |
| **打开偏好设置** | `Ctrl + ,` | `⌘ ,` | 配置外观与布局、界面/终端字体、高亮规则、AI 助手、云同步与安全 |
| **新建本地终端标签页** | `Ctrl + Shift + T`<br>*（工作台区域也支持 `Ctrl + T`）* | `⌘ T` | 启动本机默认 Shell（PowerShell 7 / Windows PowerShell / CMD / Zsh / Bash 等） |
| **关闭当前标签页或分屏窗格** | `Ctrl + Shift + W`<br>*（非终端标签也支持 `Ctrl + W`）* | `⌘ W` | 固定的「工作台」标签不受影响；多窗格分屏时先关闭当前聚焦窗格 |
| **新建 SSH / Telnet 主机** | `Ctrl + N`<br>*（非终端聚焦时）* | `⌘ N` | 自动切回工作台并打开右侧主机配置检查器 |
| **锁定加密保险库** | `Ctrl + Alt + L`<br>*（非终端聚焦也支持 `Ctrl + L`）* | `⌘ L` | 立即清零内存凭据并锁屏 |
| **全局界面放大 / 缩小 / 重置（75%–150%）** | `Ctrl + =` / `Ctrl + -` / `Ctrl + 0`<br>*（非终端聚焦时，或点状态栏 `- 100% +`）* | `⌘ =` / `⌘ -` / `⌘ 0`<br>*（非终端聚焦时，或点状态栏）* | 全局缩放所有面板文字与图标，并实时触发终端自适应重排 |

---

### 2. 终端仿真、分屏与广播快捷键

> 在 **「偏好设置 → 快捷键」** 页面随时可查看根据当前操作系统动态生成的本地快捷键列表。

| 功能描述 | Windows / Linux | macOS | 补充说明 |
| :--- | :---: | :---: | :--- |
| **向右纵分屏（左右拆分）** | `Ctrl + Shift + D`<br>或 `Alt + Shift + D` | `⌘ D` | 将当前聚焦终端窗格左右一分为二，支持无限递归嵌套 |
| **向下横分屏（上下拆分）** | `Ctrl + Shift + E`<br>或 `Alt + Shift + H` | `⌘ ⇧ D` | 将当前聚焦终端窗格上下一分为二 |
| **在终端输出中查找** | `Ctrl + Shift + F` | `⌘ F` | 唤起窗格右上角浮动查找条（支持区分大小写、正则匹配与上一个/下一个） |
| **终端智能复制** | `Ctrl + C` *（有选区时复制 / 无选区发送 `^C`）*<br>`Ctrl + Shift + C` *（始终复制）* | `⌘ C` *（有选区时复制）* | 与 Windows Terminal / macOS Terminal 习惯一致；亦可通过右键菜单复制 |
| **粘贴到终端** | `Ctrl + V` 或 `Ctrl + Shift + V` | `⌘ V` | 直接从系统剪贴板安全粘贴文本至当前活动窗格 |
| **切换广播输入（向同标签所有窗格群发）** | `Ctrl + Shift + B` | `⌘ ⇧ B` | 开启后顶部出现橙色提醒栏，亦可点击「跨标签广播」勾选跨标签同步目标 |
| **单独调整当前终端字体大小（10–24px）** | `Ctrl + =` / `Ctrl + -` / `Ctrl + 0`<br>*（焦点位于终端内部时）* | `⌘ =` / `⌘ -` / `⌘ 0`<br>*（焦点位于终端内部时）* | 仅临时缩放当前活动终端窗格字号并弹出提示，按 `0` 一键还原默认字号 |

---

### 3. 命令面板、弹窗与文件预览编辑器快捷键

| 使用场景 | 按键 | 作用说明 |
| :--- | :---: | :--- |
| **命令面板 (`Ctrl+Shift+P` / `⌘K`)** | `↑` / `↓` | 在检索结果中上下高亮移动 |
| | `Enter` | 连接选中主机 / 跳转标签 / 执行命令或触发片段 |
| | `Shift + Enter` | 当高亮项为已保存主机时，直接为该主机打开 **双栏 SFTP** 标签页；为命令片段时仅粘贴 |
| | `Esc` | 关闭命令面板 |
| **SFTP / 文件预览面板 & 独立预览标签** | `Ctrl + S` / `⌘ S` | 将当前编辑修改保存回本地文件或远程 SFTP 文件 |
| | `Ctrl + F` / `⌘ F` | 在代码、文本、JSON、Markdown 或 SVG 源码预览中打开页内查找栏 |
| **全局弹窗（设置 / 片段填参 / 增量更新）** | `Esc` | 关闭当前弹窗（增量更新下载中状态或已打开子面板时自动保护防止误关） |

---

## 二、本地数据目录与隔离配置

TermGod 基于操作系统标准配置目录（Go `os.UserConfigDir()`）持久化加密保险库 `vault.tgod` 与本地快速密钥 `vault.tgod.key`：

| 操作系统 | 默认本地数据路径 |
| :--- | :--- |
| **Windows** | `%APPDATA%\TermGod\vault.tgod` |
| **macOS** | `~/Library/Application Support/TermGod/vault.tgod` |
| **Linux** | `$XDG_CONFIG_HOME/TermGod/vault.tgod`（通常为 `~/.config/TermGod/vault.tgod`） |

> [!TIP]
> 若无法获取标准系统配置目录，TermGod 会自动回退写入用户主目录 `~/.termgod/vault.tgod`。此外，你也可以在启动时通过 `--vault-path <路径>` 参数或 `TERMGOD_VAULT_PATH` 环境变量指向自定义 `.tgod` 文件，实现多套环境完全隔离。

---

## 三、常见问题 FAQ 与排障指南

### Q1：Windows 首次运行遇到「Windows 已保护你的电脑」或显示旧版本图标怎么办？

- **SmartScreen 拦截提示**：开源安装程序尚未购买商业 EV 代码签名证书，首次双击 `setup.exe` 或绿色版 `TermGod.exe` 时 Windows 可能弹出 SmartScreen 蓝框提醒。点击 **「更多信息」→「仍要运行」** 即可安全启动。
- **桌面或文件管理器显示旧图标**：这是 Windows Explorer 本地缩略图缓存尚未刷新导致的，对功能无任何影响；可以在桌面或文件夹按 `F5` 刷新，或重新固定快捷方式即可显示最新图标。

---

### Q2：macOS 提示“无法验证开发者”或“TermGod 已损坏，无法打开”怎么办？

开源编译的通用架构应用（`arm64 + x64`）在未签署商业 Apple Developer 公证时采用 ad-hoc 签名，首次打开会被系统 Gatekeeper 拦截。将 `TermGod.app` 拖入「应用程序」文件夹后，在终端执行以下命令移除下载隔离标记，然后正常打开即可：

```bash
xattr -cr /Applications/TermGod.app
```

也可以进入 **系统设置 → 隐私与安全性**，在页面下方找到拦截记录并点击 **「仍要打开」**。

---

### Q3：Linux 环境下 `.deb` / `.rpm` / `.AppImage` 启动或依赖需要注意什么？

- **`.deb`（Ubuntu / Debian）与 `.rpm`（Fedora / RHEL / openSUSE）**：安装包已在元数据中声明依赖 `libgtk-3-0` + `libwebkit2gtk-4.1-0`（RPM 为 `gtk3` + `webkit2gtk4.1`），会自动注册系统菜单与图标（可执行路径 `/usr/bin/termgod`）。若底层系统版本偏新或最小化安装缺少 WebKitGTK 4.1，使用 `sudo apt --fix-broken install` 或 `sudo dnf install webkit2gtk4.1` 补齐即可。
- **`.AppImage` 便携运行**：下载后请先赋予执行权限再启动：
  ```bash
  chmod +x TermGod-0.1.0-linux-amd64.AppImage
  ./TermGod-0.1.0-linux-amd64.AppImage
  ```
  如果在较新的 Ubuntu `24.04` 等默认未预装 `libfuse2` 的系统上启动 AppImage 报错，可安装 `libfuse2`（`libfuse2t64`），或者改用 `--appimage-extract-and-run` 参数免 FUSE 运行，亦或直接下载 `.deb` / `.tar.gz` 包。

---

### Q4：为什么在终端里面按 `Ctrl+W`、`Ctrl+D`、`Ctrl+C` 没有关闭标签页或复制？

这并不是 Bug，而是 TermGod 为重度终端用户做的**防劫持保护**：
- 在 Bash / Zsh / Vim / tmux 等命令行工具中，`Ctrl+W`（删前词）、`Ctrl+D`（结束输入）、`Ctrl+L`（清屏）、`Ctrl+R`（搜历史）、`Ctrl+C`（发 `SIGINT` 中断进程）都极其高频。
- 因此在终端聚焦时：
  - **复制**：有鼠标选区时按 `Ctrl+C` 会自动复制；无选区时发送 `^C` 中断信号；任何时候都可用 `Ctrl+Shift+C` 强制复制。
  - **关闭当前窗格/标签**：请按 `Ctrl+Shift+W`（macOS 为 `⌘W`）。
  - **纵/横分屏**：请按 `Ctrl+Shift+D` / `Ctrl+Shift+E`（或 `Alt+Shift+D` / `Alt+Shift+H`；macOS 为 `⌘D` / `⌘⇧D`）。

---

### Q5：TermGod 有没有主机数量、SSH 会话并发数或端口转发规则上限？

**完全没有上限，全部功能免费本地解锁**。你可以在个人设备中保存任意数量的主机、SSH 密钥、分组、参数化片段、端口转发规则，并同时开启多个终端标签与任意层级分屏（仅批量执行模块为保护本机与远端并发负载，单批执行内部采用最多 `10` 路信号量有序调度）。

---

### Q6：为什么部分大日志或大文件打开预览时会提示截断（只读）或变成十六进制界面？

为了避免意外打开几百 MB 的线上归档日志或二进制文件卡死客户端，TermGod 在文件预览引擎（`internal/sftp/preview.go`）中设置了分级安全阈值：
- **文本 / 代码 / JSON / Markdown 文件**：完整预览与在线编辑支持上限为 **`2 MB`**；超出 `2 MB` 时会自动截取前 **`256 KB`** UTF-8 安全内容供快速只读浏览，此时不允许在线覆盖保存以防截断写坏原文件（请使用 SFTP 下载或终端命令处理完整大文件）。
- **图片文件**：预览上限为 **`10 MB`**（超限自动转为十六进制视图）。
- **PDF 文档**：内嵌预览上限为 **`15 MB`**。
- **二进制文件（含 NUL 空字节或未知格式）**：自动截取前 **`4 KB`** 以 `16` 字节偏移 + ASCII 对照的十六进制检视器（Hex Dump）安全展示。

---

### Q7：AI 助手如何零费用离线接入本地 Ollama？

1. 在本机安装并运行 [Ollama](https://ollama.com/)（默认会在 `http://127.0.0.1:11434` 启动服务），例如先拉取一个代码/运维轻量模型：`ollama pull qwen2.5-coder:7b`。
2. 在 TermGod 打开 **「偏好设置 → AI 助手」**，点击顶部预设 **「本地 Ollama」**。
3. 确认 `Base URL` 为 `http://127.0.0.1:11434/v1`，**`API Key` 保持留空**，将模型名称设为与本机一致的标签（如 `qwen2.5-coder:7b`），点击 **「保存 AI 配置」** 即可全离线免费使用。

---

### Q8：如何快速导入已有的 `~/.ssh/config` 与多级跳板机（ProxyJump）？

1. 点击顶部工具栏（或菜单栏 `文件` / `Ctrl+K` 命令面板）中的 **「导入 SSH Config」**，TermGod 会自动扫描本机 `~/.ssh/config` 与 `~/.ssh/` 私钥目录。
2. 所有 `Host` 别名、端口、用户名、`IdentityFile` 私钥以及 `ProxyJump` 跳板引用都会自动关联入库并持久化保存。
3. 如需手动设置或串联多级跳板机，双击编辑对应主机，在 **「认证与跳板机」** 下拉框中选择前置跳板主机即可；建立连接时后端会自动按跳板链顺序建连，并自带环路检测以防止配置成死循环。

---

[← 上一章：端到端加密云同步与本地安全](./cloud-sync-and-security.md) · [返回手册目录](./README.md) · [查看更新日志 →](../CHANGELOG.md)
