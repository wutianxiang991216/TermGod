# TermGod

[![GitHub Repository](https://img.shields.io/badge/GitHub-wutianxiang991216%2FTermGod-007aff?style=flat-square&logo=github)](https://github.com/wutianxiang991216/TermGod)
[![License: MIT](https://img.shields.io/badge/License-MIT-30d158?style=flat-square)](https://github.com/wutianxiang991216/TermGod)

A fast, local-first, lightweight desktop **SSH, Telnet, SFTP, and Terminal Studio** built with **Wails v2**, **Go (`CGO_ENABLED=0` on Windows)**, and **React 19 + TypeScript + xterm.js WebGL**, pairing Apple-HIG-inspired Windows Pro Studio aesthetics with integrated session workflows.

Repository: **https://github.com/wutianxiang991216/TermGod**

---

## Core Capabilities

- **Integrated Session Workspace:** Recursive horizontal/vertical split terminals (`xterm.js` WebGL), dockable bottom/right SFTP & local file browser with directory follow (`跟随目录`), drag-and-drop SFTP uploads, and a collapsible right modular drawer (Agentless Live Server Monitor, AI Assistant, Quick Snippets, Command History, Host Markdown Notes).
- **Multi-Format File Preview & Online Editing:** Preview both local and remote SFTP files across Syntax-Highlighted Code/Config/Log, Markdown (rendered + split editor), JSON (formatted/minified), Images (zoom + SVG source), PDF, and Binary Hex + ASCII dump (`Ctrl+S` direct save).
- **Power-User Terminal Features:** WindTerm-style ANSI-safe keyword highlighting + command history auto-complete strip + transcript `.log` recording, Warp-style `{{var:default}}` parameterized snippets + OpenAI/DeepSeek/Ollama AI assistant, Xshell-style cross-tab broadcast & multi-host batch execution, and MobaXterm-style Network Toolbox (TCP Ping latency chart, Concurrent Port Scanner, DNS Lookup, Local Interfaces) + pure-Go Telnet (`IAC/NAWS`).
- **Encrypted Local Vault & Cloud Sync:** Argon2id + AES-256-GCM encrypted `.tgod` vault (quick mode or master password lock), `~/.ssh/config` & `~/.ssh` key import, Ed25519 / RSA-4096 keygen, multi-hop JumpHost, TOFU host verification, Local/Remote/SOCKS5 port forwarding, and E2E encrypted sync via GitHub Gist, Gitee Gist, or WebDAV.

---

## Installers & Downloads

Pre-built installers for all three desktop platforms are published on [GitHub Releases](https://github.com/wutianxiang991216/TermGod/releases):

| Platform | Architecture | Installer / Package | Notes |
| :--- | :--- | :--- | :--- |
| **Windows** | `amd64` | `TermGod-<ver>-windows-amd64-setup.exe` | NSIS desktop installer (Start Menu/Desktop shortcuts + uninstaller) |
| **Windows** | `amd64` | `TermGod-<ver>-windows-amd64-portable.zip` | Portable single executable (`TermGod.exe`, ~16 MB, `CGO_ENABLED=0`) |
| **macOS** | `Universal` (`arm64` + `x64`) | `TermGod-<ver>-macos-universal.dmg` / `.zip` | Apple Silicon & Intel Universal bundle (`xattr -cr /Applications/TermGod.app` if ad-hoc signed) |
| **Linux** | `amd64` (Debian / Ubuntu / UOS / Kylin) | `TermGod-<ver>-linux-amd64.deb` | `sudo apt install ./TermGod-<ver>-linux-amd64.deb` |
| **Linux** | `amd64` (Fedora / RHEL / openEuler) | `TermGod-<ver>-linux-amd64.rpm` | `sudo dnf install ./TermGod-<ver>-linux-amd64.rpm` |
| **Linux** | `amd64` (Universal) | `TermGod-<ver>-linux-amd64.AppImage` / `.tar.gz` | `chmod +x` and run directly |

---

## Architecture

- `main.go`, `app.go`, `dev_server.go`, `shells.go` — Wails v2 entry point, native Windows Mica/DWM & macOS vibrancy options, `--dev-server`, `--vault-path` / `TERMGOD_VAULT_PATH`, shell detection, and 65 RPC bindings + HTTP endpoints.
- `internal/types` — Shared DTO structs aligned with `frontend/src/types/index.ts`.
- `internal/vault` & `internal/sync` — Argon2id + AES-256-GCM vault, command history, SSH config/key import, and E2E encrypted WebDAV / GitHub Gist / Gitee Gist sync.
- `internal/pty` & `internal/telnet` — Pure-Go local PTY (ConPTY on Windows, `creack/pty` on Unix) and Telnet IAC/NAWS client.
- `internal/ssh`, `internal/sftp`, `internal/tunnel`, `internal/ws` — SSH client + agentless metrics + concurrent batch exec, dual-pane SFTP + multi-format preview, Local/Remote/SOCKS5 tunnels, and token-gated localhost binary WebSocket hub.
- `internal/ai` & `internal/nettools` — OpenAI-compatible AI assistant and TCP Ping / Port Scan / DNS / Network Interface diagnostics.
- `frontend/` — React 19 + TypeScript + Tailwind CSS + Zustand + xterm.js UI.

---

## Development & Building

### Prerequisites

- **Go** 1.22+ (`CGO_ENABLED=0` supported on Windows with no C/C++ compiler required)
- **Node.js** 20+ & **npm**
- **Wails CLI v2:** `go install github.com/wailsapp/wails/v2/cmd/wails@latest`
- *(Windows NSIS installer)* NSIS (`makensis`)
- *(Linux)* `libgtk-3-dev` and `libwebkit2gtk-4.1-dev`

### Local Development

```bash
# Run full desktop app with hot reload
wails dev

# Or run standalone backend API/WS server against an isolated temp vault
go run . --dev-server --vault-path ./tmp-vault.tgod
```

### Production Builds

```bash
# Windows binary + NSIS setup installer (no C compiler required)
CGO_ENABLED=0 wails build -clean -platform windows/amd64 -nsis

# macOS Universal (.app)
wails build -clean -platform darwin/universal

# Linux (WebKitGTK 4.1)
wails build -clean -platform linux/amd64 -tags webkit2_41
```

### Publishing a Release

Tagging and pushing a version tag triggers `.github/workflows/release.yml`, building all Windows, macOS, and Linux installers, computing `SHA256SUMS.txt`, extracting release notes from `CHANGELOG.md` via `scripts/extract-release-notes.mjs`, and publishing the GitHub Release:

```bash
git tag v0.1.0
git push origin v0.1.0
```
