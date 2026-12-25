<p align="center">
  <img src="build/appicon.png" width="96" height="96" alt="TermGod" />
</p>

<h1 align="center">TermGod</h1>

<p align="center">
  <strong>轻量级、跨平台、Apple HIG 风格 SSH / Telnet / SFTP 与全能终端工作台</strong><br />
  纯 Go（<code>CGO_ENABLED=0</code>）+ Wails v2 原生架构 · 集成式会话文件预览 · 端到端加密云同步 · 内置应用内自动更新
</p>

<p align="center">
  <a href="https://github.com/wutianxiang991216/TermGod/releases"><img src="https://img.shields.io/badge/Release-v0.1.4-007AFF?style=flat-square&logo=github" alt="Release v0.1.4" /></a>
  <a href="https://github.com/wutianxiang991216/TermGod/actions"><img src="https://img.shields.io/badge/GitHub%20Actions-Release-2088FF?style=flat-square&logo=githubactions&logoColor=white" alt="GitHub Actions Release" /></a>
  <a href="#download"><img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-4B5563?style=flat-square" alt="Platform: Windows | macOS | Linux" /></a>
  <a href="#features"><img src="https://img.shields.io/badge/Core-Go%20%2B%20Wails%20v2%20(~16%20MB)-10B981?style=flat-square&logo=go&logoColor=white" alt="Core: Go + Wails v2 (~16 MB)" /></a>
  <a href="#screenshots"><img src="https://img.shields.io/badge/UI-Apple%20HIG%20%2B%20React%20%2B%20xterm.js-47848F?style=flat-square&logo=react&logoColor=white" alt="UI: Apple HIG + React + xterm.js" /></a>
</p>

<p align="center">
  <a href="#download">立即下载</a> ·
  <a href="#screenshots">界面预览</a> ·
  <a href="docs/README.md">操作手册</a> ·
  <a href="docs/cloud-sync-and-security.md">云同步与安全</a> ·
  <a href="docs/shortcuts-and-faq.md">快捷键与 FAQ</a> ·
  <a href="CHANGELOG.md">更新日志</a>
</p>

---

<a id="screenshots"></a>

## ✨ 界面预览（Screenshots）

<p align="center">
  <img src="docs/images/hero-unified.png" alt="TermGod 苹果简洁统一顶栏与一体化终端会话" width="100%" />
  <br />
  <sub><b>苹果 40px 简洁统一顶栏 + 一体化终端会话（浅色默认）</b>：WindTerm 语义高亮、底部跟随目录文件Dock 与右侧免 Agent 实时系统监控</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/sftp-preview-dark.png" alt="深色模式双栏 SFTP 与底部 Markdown 分栏预览编辑" width="100%" />
      <br />
      <sub><b>深色模式双栏 SFTP + 底部多格式文件预览编辑</b>：本地 ↔ 远程拖拽传输、6 大格式即时预览与 <code>Ctrl+S</code> 原地保存</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/nettools-and-batch.png" alt="MobaXterm 风格网络诊断工具箱 TCP Ping 实时延迟趋势图" width="100%" />
      <br />
      <sub><b>MobaXterm 风格网络诊断工具箱</b>：TCP Ping 实时延迟折线图、并发端口扫描、DNS 多记录查询与本机网卡速查</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/images/settings-fonts-sync.png" alt="偏好设置外观与布局及本机系统字体自定义" width="68%" />
      <br />
      <sub><b>自定义字体与布局系统</b>：枚举 120+ 款本机已安装字体、11–16px 全局字号实时生效预览，并支持「统一顶栏 / 经典工作台」一键切换</sub>
    </td>
  </tr>
</table>

---

<a id="features"></a>

## 🚀 核心特性

- **⚡ 极致轻量、纯 Go 原生架构（零人工数量上限）**
  - 基于 **Wails v2 + 纯 Go 后端（Windows 全量 `CGO_ENABLED=0`，无需 MSVC / GCC）+ 系统原生 WebView + React 19 / TypeScript / xterm.js 原生渲染**，安装包精简、主程序仅约 **16 MB**。
  - **无任何商业授权阉割**：对同时打开的终端会话数、分屏窗格数、主机会话库数量、端口转发隧道数量**零人工上限**。
- **🎨 Apple HIG 美学 + 双布局模式 + 本机系统字体自由定制**
  - 默认启用 **Apple 40px 简洁统一顶栏（`unified`）** 与 **44px 最左侧功能导航竖条**（主机树独占 100% 侧栏高度），将菜单、浮动标签页与控制胶囊融为一体，释放 **`+84px`** 宝贵终端垂直视野；习惯传统大图标操作时，也可一键切换至 **SQLGod 经典双行工作台（`classic`）**。
  - 纯 Go 枚举 Windows 注册表 / macOS 与 Linux `fc-list` 已安装系统字体，软件界面字体与终端等宽字体相互独立设置、11–16px 字号实时预览生效，支持浅/深/跟随系统外观、7 套系统强调色、6 套终端配色与 `75%–150%` 全局界面缩放。
- **🧩 Xterminal 一体化会话 + 6 大格式在线文件预览编辑**
  - 终端页内集成可自由停靠在**底部 / 右侧**的文件管理器（SSH 会话自动连通远程 SFTP，本地终端自动打开本机目录），支持**跟随目录 (`跟随目录`)**、拖拽本地文件直丢终端上传、以及右侧 34px 极细竖条呼出 **系统监控 / AI 助手 / 快捷命令 / 历史命令 / 主机笔记** 5 合 1 抽屉。
  - 内置独立双栏 SFTP（支持跨栏拖拽与传输队列），以及**代码/日志/配置高亮、Markdown 渲染与分栏编辑、JSON 格式化/压缩、图片透明棋盘格缩放与 SVG 源码、PDF 内嵌阅读、二进制 Hex+ASCII** 六大格式本地/远程实时预览引擎，修改后 `Ctrl/⌘+S` 原地保存回远程或本机，支持底部/右侧/独立全屏标签三种预览位置。
- **🛠️ WindTerm + Warp + Xshell + MobaXterm 全家桶运维工作流**
  - **WindTerm 级终端提效**：ANSI 安全流式关键字高亮（错误红 / 警告橙 / 成功绿 / IPv4 青 / URL 蓝 + 自定义正则）、去重 500 条智能命令补全条、断线自动重连、一键会话录制与 `.log` 导出、透传 `Ctrl+D/W/L/R/K` 不劫持原生 Shell 热键。
  - **Warp 风格 AI 与参数化工作流**：直连 **DeepSeek / OpenAI / 免 Key 本地 Ollama / 任意 OpenAI 兼容接口**，自然语言生成命令或一键诊断终端最近报错；支持 `{{变量名:默认值}}` 动态填参弹窗（智能兼容 `{{.Names}}` Go 模板防误判）。
  - **Xshell 级分屏广播与批量并发**：无限递归纵/横分屏与拖拽调比、同标签/跨标签全局广播输入、以及独立 **批量执行** 工作台（10 路并发池 + 逐机退出码与耗时结果卡片）。
  - **MobaXterm 诊断与纯 Go 协议栈**：免 Agent 采集远程 Linux `/proc` 与本机 Windows/macOS/Linux 硬件监控（CPU SVG 曲线、内存/Swap、磁盘、网卡 RX/TX、Top 进程）；内置纯 Go **TCP Ping**、**端口扫描**、**DNS 查询**、**网卡速查**、**Telnet (IAC/NAWS)** 与 **Local `-L` / Remote `-R` / Dynamic SOCKS5 `-D`** 端口转发。
- **☁️ 免费零知识端到端加密云同步 & 本地加密保险库**
  - 全部主机密码、私钥口令、API Key 使用 **Argon2id + AES-256-GCM**（`TERMGOD1` 信封）加密写入本地 `vault.tgod`；支持免密快速模式与主密码锁定（`Ctrl+Alt+L` / `⌘L`）、SSH 主机指纹 **TOFU** 校验、~/.ssh/config 一键导入及 Ed25519 / RSA-4096 密钥生成。
  - 支持 **GitHub 私有 Gist / Gitee 私有代码片段 / WebDAV 网盘（坚果云 / Nextcloud / Alist）** 端到端加密同步，云端仅存密文，零账号绑定与收费墙。
- **🔄 SQLGod 同款应用内自动更新**
  - 启动静默检测 GitHub Releases 新版本，顶栏亮起「`新版本 vX.Y.Z`」胶囊提示，支持软件内流式下载、实时速率进度、`SHA256SUMS.txt` 真 SHA-256 校验；Windows 安装版（`setup.exe`）支持提权静默原地覆盖并自动重启，Windows 便携版（`portable.zip`）支持自动解压验证并原地替换重启（`v0.1.2+` 起生效）。

---

<a id="download"></a>

## 📥 快速下载与安装（30 秒上手）

前往 GitHub Releases 获取最新正式版本 **v0.1.4**：

> 👉 **[立即下载 TermGod v0.1.4（GitHub Releases Latest）](https://github.com/wutianxiang991216/TermGod/releases/latest)**

| 平台 | 架构 / 适用系统 | 安装包文件名（v0.1.4） | 软件内自动更新 | 说明 |
| :--- | :--- | :--- | :---: | :--- |
| **Windows** | `amd64`（安装版，推荐） | `TermGod-0.1.4-windows-amd64-setup.exe` | ✅ 一键下载校验并静默升级重启 | 标准中文 NSIS 安装向导，记忆原安装路径、支持开始菜单/桌面快捷方式与自动退出原地升级 |
| **Windows** | `amd64`（便携版） | `TermGod-0.1.4-windows-amd64-portable.zip` | ✅ 一键自动解压替换并重启 | 单文件可执行程序（约 16 MB，`CGO_ENABLED=0`），解压即用免安装（`v0.1.2+` 支持软件内自动替换） |
| **macOS** | `Universal` (`arm64` + `x64`) | `TermGod-0.1.4-macos-universal.dmg` | 下载校验后自动打开 | 通用原生镜像，兼容 Apple Silicon (M 系列) 与 Intel Mac |
| **macOS** | `Universal`（压缩包） | `TermGod-0.1.4-macos-universal.zip` | 下载校验后自动打开 | 解压即得 `TermGod.app`，方便脚本或备份还原 |
| **Linux** | `amd64` 通用便携 | `TermGod-0.1.4-linux-amd64.AppImage` | 下载校验并赋权 | 单文件便携镜像，`chmod +x` 后即可直接运行 |
| **Linux** | Ubuntu / Debian / 统信 / 麒麟 | `TermGod-0.1.4-linux-amd64.deb` | 下载校验后定位目录 | 执行 `sudo apt install ./TermGod-0.1.4-linux-amd64.deb` 自动注册桌面图标 |
| **Linux** | Fedora / RHEL / openEuler | `TermGod-0.1.4-linux-amd64.rpm` | 下载校验后定位目录 | 执行 `sudo dnf install ./TermGod-0.1.4-linux-amd64.rpm` 安装 |
| **Linux** | `amd64` 便携归档 | `TermGod-0.1.4-linux-amd64.tar.gz` | 下载校验后定位目录 | 包含二进制文件、`termgod.desktop` 与图标资源 |

<details>
<summary>首次运行安全提示（Windows / macOS / Linux）</summary>

- **Windows**：由于开源发布包尚未购买商业 EV 代码签名证书，若 Microsoft Defender SmartScreen 提示“Windows 已保护你的电脑”，点击「更多信息」→「仍要运行」即可。覆盖安装后若资源管理器短暂残留旧图标，在目录中按 `F5` 刷新即可更新系统图标缓存。
- **macOS**（未配置 Apple 开发者签名证书时默认采用 ad-hoc 签名）：将 `TermGod.app` 拖入「应用程序」后，若提示“无法验证开发者”或“已损坏”，请在终端运行以下命令后再打开，或在「系统设置 → 隐私与安全性」点击「仍要打开」：
  ```bash
  xattr -cr /Applications/TermGod.app
  ```
- **Linux**：
  - Debian / Ubuntu 24.04+ 等基于 WebKitGTK 4.1 的系统推荐优先使用 `.deb` 或 `.rpm` 安装，可自动配置 `libwebkit2gtk-4.1-0` 依赖与系统菜单图标。
  - 使用 `AppImage` 时需先赋予执行权限：`chmod +x TermGod-0.1.4-linux-amd64.AppImage` 后直接运行。

</details>

---

## 📚 完整操作手册（Documentation）

我们为你准备了对照 TermGod 源码编写的 7 章简体中文完整用户手册，建议从 [文档中心总览](docs/README.md) 开始阅读：

| 手册章节 | 内容概要 | 适合读者 |
| :--- | :--- | :--- |
| [📖 文档中心总览](docs/README.md) | 章节总览、3 条推荐阅读路线（3 分钟上手 / 日常运维 / 多设备加密同步） | 所有用户 |
| [🚀 快速入门与界面导览](docs/getting-started.md) | 安装包选型与首次放行、应用内自动更新、统一顶栏 vs 经典工作台、自定义系统字体与 3 分钟实战 | 新手入门 |
| [🖥️ 主机管理、终端与一体化会话](docs/hosts-and-terminal.md) | 树形分组与跳板机、密钥管理、SSH/Telnet 与断线重连、递归分屏/跨标签广播、WindTerm 高亮与 Xterminal 文件 Dock | 日常运维 |
| [📂 SFTP 与多格式在线预览编辑](docs/sftp-and-preview.md) | 独立双栏 SFTP 与拖拽队列、6 大格式（Code/Markdown/JSON/图片/PDF/Hex）预览及 `Ctrl+S` 原地保存、3 种停靠位置 | 文件管理 / 研发 |
| [🧰 监控、AI、隧道与运维工具箱](docs/ops-and-ai-tools.md) | 免 Agent 系统监控、Warp AI 助手（DeepSeek/OpenAI/Ollama）、`{{变量}}` 参数化片段、10 路批量执行、端口转发与网络工具箱 | 进阶 / SRE |
| [🔐 端到端加密云同步与本地安全](docs/cloud-sync-and-security.md) | `TERMGOD1` Argon2id + AES-256-GCM 金库架构、GitHub Gist / Gitee / WebDAV 零知识云同步配置、SSH TOFU 校验与 `--vault-path` 隔离 | 多设备 / 安全 |
| [⌨️ 快捷键大全与常见 FAQ](docs/shortcuts-and-faq.md) | Windows / Linux 与 macOS 全量快捷键对照（含 Shell 原生态按键透传）、三端数据目录与高频问题排障 | 效率提升 / 排障 |

---

## ⌨️ 常用快捷键速查

| 功能 | Windows / Linux | macOS | 说明 |
| :--- | :---: | :---: | :--- |
| 命令面板 / 快速搜索 | `Ctrl + Shift + P` / `Ctrl + Shift + K` | `⌘ K` | 支持搜索主机/标签/片段及 `ssh user@host:22` 直连（非终端区可用 `Ctrl+K`） |
| 新建本地终端标签页 | `Ctrl + Shift + T` | `⌘ T` | 启动自动探测的本机默认 Shell（工作台区也支持 `Ctrl+T`） |
| 关闭当前标签页 / 窗格 | `Ctrl + Shift + W` | `⌘ W` | 优先关闭当前分屏窗格，固定「工作台」标签不可关闭 |
| 向右纵分屏 / 向下横分屏 | `Ctrl + Shift + D` / `Ctrl + Shift + E` | `⌘ D` / `⌘ ⇧ D` | 也支持 `Alt + Shift + D` / `Alt + Shift + H`，支持无限递归拆分 |
| 终端内搜索输出 | `Ctrl + Shift + F` | `⌘ F` | 窗格右上角浮动查找栏，支持大小写与正则表达式匹配 |
| 智能复制 / 粘贴 | `Ctrl + C` / `Ctrl + V` | `⌘ C` / `⌘ V` | 有选区复制、无选区发送 `^C` 中断；始终复制请按 `Ctrl + Shift + C` |
| 同标签广播输入开关 | `Ctrl + Shift + B` | `⌘ ⇧ B` | 同步向当前标签全部窗格广播输入；侧条另有跨标签全局广播按钮 |
| 显示 / 隐藏左侧边栏 | `Ctrl + Shift + S` | `⌘ ⇧ S` | 展开或收起主机树与功能导航 |
| 打开偏好设置 | `Ctrl + ,` | `⌘ ,` | 调整布局模式、外观主题、系统/终端字体、AI、云同步与主密码 |
| 锁定加密保险库 | `Ctrl + Alt + L` | `⌘ L` | 立即清空内存密钥并锁屏（非终端区可用 `Ctrl+L`） |
| 终端字号 / 全局界面缩放 | `Ctrl + = / - / 0` | `⌘ = / - / 0` | 终端聚焦时调整当前终端字号（10–24px）；非终端聚焦或状态栏 `- 100% +` 缩放全局（75%–150%） |

> [!TIP]
> 在 Windows / Linux 终端聚焦状态下，TermGod **绝不劫持** `Ctrl+D`、`Ctrl+W`、`Ctrl+L`、`Ctrl+R`、`Ctrl+K` 等原生 Shell 热键。完整快捷键与文件预览编辑器热键请见 [快捷键大全与常见 FAQ](docs/shortcuts-and-faq.md)。

---

<a id="development"></a>

## 🛠️ 本地开发与源码打包

**技术栈**：Go 1.27 (`CGO_ENABLED=0` on Windows) · Wails v2 · React 19 · TypeScript · Tailwind CSS · Zustand · xterm.js 原生渲染

```bash
# 1. 安装前端依赖
cd frontend && npm install && cd ..

# 2. 启动 Wails 桌面热重载开发模式
wails dev

# 3. 或启动独立后端 API/WS 服务 + 浏览器联调（可配合 --vault-path 隔离数据）
go run . --dev-server --vault-path ./tmp-vault.tgod
# 另开终端：cd frontend && npm run dev

# 4. 类型检查与全量 Go 单元测试（Windows 无需 C/C++ 编译器）
cd frontend && npm run typecheck && npm run build && cd ..
CGO_ENABLED=0 go vet ./...
CGO_ENABLED=0 go test -count=1 ./...
```

<details>
<summary>跨平台本地打包与 GitHub Actions 自动化发布说明</summary>

### 本地打包命令

```bash
# Windows：生成单文件 TermGod.exe 与 NSIS 安装包 (TermGod-amd64-installer.exe)
CGO_ENABLED=0 wails build -clean -platform windows/amd64 -nsis -ldflags "-X termgod/internal/updater.CurrentVersion=0.1.4"

# macOS（需在 macOS 环境执行）：生成 Universal (arm64 + x64) 应用包
wails build -clean -platform darwin/universal -ldflags "-X termgod/internal/updater.CurrentVersion=0.1.4"

# Linux（需安装 libgtk-3-dev 与 libwebkit2gtk-4.1-dev）：生成可执行文件
wails build -clean -platform linux/amd64 -tags webkit2_41 -ldflags "-X termgod/internal/updater.CurrentVersion=0.1.4"
```

### GitHub Actions 自动化发布

仓库通过 [`.github/workflows/release.yml`](.github/workflows/release.yml) 与 [`scripts/extract-release-notes.mjs`](scripts/extract-release-notes.mjs) 实现 Windows / macOS / Linux 三端矩阵并行构建与自动发布：

1. **推送 `v*` 标签自动发布**：例如执行 `git tag -a v0.1.4 -m "Release TermGod v0.1.4"` 并推送后，CI 会注入 `-ldflags "-X termgod/internal/updater.CurrentVersion=..."` 编译三端产物、生成 `.exe` / `.zip` / `.dmg` / `.deb` / `.rpm` / `.AppImage` / `.tar.gz` 及 `SHA256SUMS.txt`，并从 [`CHANGELOG.md`](CHANGELOG.md) 自动抽取当期更新日志发布 GitHub Release。
2. **手动验证构建**：可在仓库 **Actions → Release → Run workflow** 手动触发三端构建检查。

</details>

---

## 🔒 安全与数据隐私

- **纯本地隔离与强加密**：主密码通过 **Argon2id**（`64 MiB` 内存，快速免密模式采用独立 `0600` 随机密钥文件 `vault.tgod.key` + `16 MiB` Argon2id）派生 **AES-256-GCM** 密钥原子写入 `vault.tgod`，所有凭据仅驻留本机应用数据目录，绝不回传第三方遥测。
- **可选零知识端到端云同步**：云同步前在本地以独立同步口令完成加密封装，GitHub / Gitee / WebDAV 仅保存无法解密的密文快照。
- **SSH 指纹 TOFU 信任验证与防脱敏机制**：首次连接校验密钥指纹并在指纹变更时阻断警告；命令历史录制自动跳过含密码/Token 环境变量及 `echo` 敏感赋值行。

---

## 💬 问题反馈与支持

- 🐞 **提交 Bug 或功能建议**：欢迎前往 [GitHub Issues](https://github.com/wutianxiang991216/TermGod/issues) 使用预设的 Bug 反馈 / 功能需求模板提交详细信息。
- 📋 **查看历史版本记录**：[CHANGELOG.md](CHANGELOG.md)
- 🧩 **兄妹项目**：同团队轻量跨平台多引擎数据库桌面客户端 👉 **[SQLGod](https://github.com/wutianxiang991216/SQLGod)**
- ⭐ 如果 **TermGod** 提升了你的服务器运维与研发效率，欢迎在仓库右上角点亮一颗 **Star** 支持项目持续迭代！
