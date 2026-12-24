[← 返回项目首页](../README.md) · [更新日志](../CHANGELOG.md)

<p align="center">
  <img src="../build/appicon.png" width="72" height="72" alt="TermGod" />
</p>

# TermGod v0.1.3 中文用户手册

欢迎使用 **TermGod**！TermGod 是一款基于 **Wails v2 + 纯 Go (`CGO_ENABLED=0`) + React + TypeScript + xterm.js 原生渲染** 构建的轻量化跨平台桌面终端与 SFTP 工作台（安装包精简、单文件二进制约 **16 MB**），在 Apple-HIG 简洁精致美学之上，融合了 **Xterminal** 一体化文件会话、**WindTerm** 语义高亮与命令历史、**Warp** AI 助手与参数化工作流、**MobaXterm** 网络诊断工具箱、**Xshell** 分屏广播与 **Electerm** 端到端加密云同步能力，且对**会话、分屏与隧道数量不做任何人工上限**。

> [!TIP]
> **开箱即用**：TermGod 安装启动后即可直接打开本机 PowerShell / CMD / Git Bash / WSL（Windows）或 Zsh / Bash（macOS / Linux）终端，或从 `~/.ssh/config` 与 `~/.ssh/` 一键导入现有主机与密钥，3 分钟内完成第一台服务器的 SSH 连接与在线文件预览编辑。[立即开始 →](./getting-started.md#6-3-分钟上手实战打开本地终端并连接首台主机)

---

## 推荐阅读路线

根据你的日常运维场景，可以按以下推荐顺序快速掌握 TermGod：

| 使用目标 | 推荐阅读顺序 |
| :--- | :--- |
| **3 分钟快速上手与界面定制** | [快速入门与界面导览](./getting-started.md) → [快捷键大全与常见 FAQ](./shortcuts-and-faq.md) |
| **日常 SSH/Telnet 运维与文件在线编辑** | [主机管理、终端仿真与一体化会话](./hosts-and-terminal.md) → [SFTP 文件管理与多格式在线预览编辑](./sftp-and-preview.md) |
| **AI 排障、实时监控与网络诊断** | [系统监控、AI 助手、端口转发与运维工具箱](./ops-and-ai-tools.md) |
| **多设备零知识加密同步与安全配置** | [端到端加密云同步与本地安全](./cloud-sync-and-security.md) → [快捷键大全与常见 FAQ](./shortcuts-and-faq.md) |

---

## 手册章节目录

| 章节 | 文件 | 内容概要 |
| :--- | :--- | :--- |
| **1. 快速入门与界面导览** | [getting-started.md](./getting-started.md) | Windows / macOS / Linux 安装包选型与首次运行提示、应用内自动更新与 SHA-256 校验、苹果 40px 统一顶栏 vs 经典双行工作台切换、本机已安装字体扫描与界面字号定制、3 分钟实战教程。 |
| **2. 主机管理与终端仿真** | [hosts-and-terminal.md](./hosts-and-terminal.md) | 树形分组与收藏筛选、SSH / Telnet 协议与多跳跳板机、密钥生成与导入、递归分屏与跨标签全局广播、WindTerm 语义高亮/补全/历史/录制，以及 Xterminal 底部与右侧一体化会话架构。 |
| **3. SFTP 与多格式预览编辑** | [sftp-and-preview.md](./sftp-and-preview.md) | 独立双栏 SFTP 与会话内嵌文件面板、面包屑与可编辑路径栏、拖拽上传下载队列、代码/Markdown/JSON/图片/PDF/Hex 六大格式预览及 `Ctrl+S` 原地保存、底部/右侧/独立标签停靠切换。 |
| **4. 监控、AI 与运维工具箱** | [ops-and-ai-tools.md](./ops-and-ai-tools.md) | 免 Agent 远程与本机资源监控、Warp 风格 AI 命令生成与报错诊断、参数化命令片段工作流（`{{var:default}}`）、多主机并发批量执行、端口转发隧道与 MobaXterm 网络工具箱。 |
| **5. 加密云同步与本地安全** | [cloud-sync-and-security.md](./cloud-sync-and-security.md) | Argon2id + AES-256-GCM 本地金库与主密码锁定、`.tgod` 备份导出导入、GitHub/Gitee 私有 Gist 与 WebDAV 端到端零知识同步配置、SSH TOFU 指纹校验与隔离参数 `--vault-path`。 |
| **6. 快捷键与常见 FAQ** | [shortcuts-and-faq.md](./shortcuts-and-faq.md) | Windows/Linux 与 macOS 全量快捷键对照表（保留终端内原生态 `Ctrl` 序列）、数据目录路径、各平台权限与字体/显卡/更新排障指南。 |

---

## 相关项目文档与资源

- **项目首页与快速预览**：[../README.md](../README.md) — 界面截图展示、核心特性汇总、全平台发布包下载与源码编译指南。
- **版本更新日志**：[../CHANGELOG.md](../CHANGELOG.md) — 查看每个版本的详细新增能力与改进记录。
- **最新安装包下载**：前往 [GitHub Releases](https://github.com/wutianxiang991216/TermGod/releases/latest) 获取对应平台的 `.exe` / `.dmg` / `.deb` / `.rpm` / `.AppImage`。
- **问题反馈与需求建议**：欢迎通过 [GitHub Issues](https://github.com/wutianxiang991216/TermGod/issues) 提交 Defect 或功能建议。

---

[← 返回项目首页](../README.md) | 下一章：[快速入门与界面导览 →](./getting-started.md)
