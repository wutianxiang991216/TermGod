# TermGod Architecture & Design Specification

**Date:** 2026-12-23  
**Status:** Approved  
**Target Platforms:** macOS (Universal: Apple Silicon + Intel), Windows (`amd64` with `CGO_ENABLED=0`), Linux (`amd64` WebKitGTK)

---

## 1. Product Positioning

**TermGod** is a fast, local-first, Termius-inspired desktop SSH, local terminal, SFTP, and port-forwarding client crafted with native Apple Human Interface Guidelines (HIG) aesthetics and ergonomics across macOS, Windows, and Linux.

Unlike heavy Electron-based terminal managers or subscription-locked cloud clients, TermGod delivers an encrypted local-first vault, crisp GPU-accelerated terminal rendering (`xterm.js` + WebGL), zero-CGO pure-Go networking/PTY execution, and low-latency binary WebSocket streaming.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Lightweight Desktop Footprint:** Native OS webviews (WKWebView on macOS, WebView2 on Windows, WebKitGTK on Linux) paired with a single static/lean Go backend binary.
- **Pure-Go Backend (`CGO_ENABLED=0` on Windows):** Zero dependency on MSVC, MinGW, or GCC on Windows; seamless local PTY via ConPTY (`UserExistsError/conpty`) on Windows and `creack/pty` on Unix.
- **Apple HIG Experience:** Unified translucent titlebar, Safari-style floating pill tabs, macOS Source List sidebar, `⌘K` Spotlight command palette, inset grouped inspector forms, 7 Apple accent colors, and authentic Light/Dark vibrancy support.
- **Full Core SSH Workflow:**
  - Encrypted Vault (Argon2id key derivation + AES-256-GCM authenticated encryption, optional master password lock, `.tgod` encrypted export/import, `~/.ssh/config` import).
  - Multi-tab and recursive split-pane terminal workspaces (horizontal/vertical splits, command broadcast mode, inline snippets).
  - SSH connections with password, private key (`ed25519`, `rsa`, `ecdsa`), SSH agent (`pageant`/Unix `SSH_AUTH_SOCK`), jump hosts (`ProxyJump`), keep-alives, startup commands, and interactive TOFU/mismatch Host Key verification sheets.
  - Dual-pane SFTP browser (local + remote directory listing, upload/download with real-time progress events, rename, delete, mkdir, drag-and-drop).
  - Port Forwarding manager (Local `-L`, Remote `-R`, Dynamic SOCKS5 `-D`) with live connection counters and toggle switches.
- **Browser / Playwright Dev Mode (`--dev-server`):** Ability to launch the Go backend HTTP/WebSocket bridge standalone for headless/browser UI verification without requiring a Wails window.

### Non-Goals
- Multi-user cloud sync SaaS backend, team RBAC, or billing infrastructure.
- Replacing tmux/neovim as a headless terminal multiplexer daemon.
- Telnet, serial port (COM/UART), or RDP/VNC graphical protocol support in v1.

### Anti-Goals
- **No Electron bloat:** No bundled Chromium runtime (~150MB+ overhead per app).
- **No CGO requirement on Windows:** Never require users or CI Windows runners to install C toolchains to build or run TermGod.
- **No JSON-over-IPC for terminal bytes:** Terminal output/input MUST NOT traverse Wails JSON RPC bindings (which incur serialization overhead and base64 inflation).

---

## 3. Stack Decision: Wails v2 vs Tauri 2 vs Electron

| Criterion | Wails v2 (Go + OS WebView) | Tauri 2 (Rust + OS WebView) | Electron (Node + Chromium) |
|---|---|---|---|
| **SSH / SFTP / PTY Ecosystem** | Mature stdlib/official `golang.org/x/crypto/ssh`, `pkg/sftp`, `conpty`, `creack/pty` all in pure Go | Requires `russh`/`ssh2` + C/OpenSSL bindings on some platforms | Requires native Node addons (`node-pty`, `ssh2` C++ bindings) |
| **Windows Build Simplicity** | `CGO_ENABLED=0` compiles natively with zero MSVC/C++ SDK needed | Requires MSVC Build Tools + Rust toolchain | Requires Python + MSVC for native modules |
| **Binary Size & Memory** | ~12–18 MB binary, ~50–90 MB RAM | ~8–15 MB binary, ~40–80 MB RAM | ~180+ MB bundle, ~250+ MB RAM |
| **macOS Titlebar / Vibrancy** | Native `TitleBarHiddenInset`, `WebviewIsTransparent`, `WindowIsTranslucent` | Supported via `tao`/`wry` | Supported with larger runtime footprint |
| **Local WebSocket Streaming** | Native Go `net/http` + `gorilla/websocket` in-process | Possible via `tokio-tungstenite` | Possible via `ws` |

**Decision:** **Wails v2** is selected for its unmatched pure-Go SSH/SFTP/PTY ergonomics, zero-CGO Windows builds, native OS webviews, and clean Go-to-TypeScript RPC binding model.

---

## 4. Apple HIG UI & Keyboard Shortcuts

### Visual & Interaction System
- **Window Chrome:**
  - `darwin`: Native macOS traffic lights with `TitleBarHiddenInset()` (78px leading inset), translucent vibrancy (`WebviewIsTransparent: true`, `WindowIsTranslucent: true`).
  - `windows`: Frameless window with Windows 11 Mica backdrop (`BackdropType: windows.Mica`) and Apple-inspired custom window controls.
  - `linux`: Frameless window with crisp hairline borders and Apple-inspired custom window controls.
- **Navigation & Layout:**
  - 38px unified titlebar with Safari-style pill tabs (`Vault` pinned home tab + Terminal/SFTP workspace tabs).
  - 220px frosted Source List sidebar (`Hosts`, `SFTP`, `Keychain`, `Port Forwarding`, `Snippets`, `Known Hosts`, plus custom Groups).
  - Xcode/Finder-style right sliding Inspector drawer for Host/Key/Snippet/Tunnel editing.
  - macOS System Settings modal with Appearance (`System`/`Light`/`Dark`), 7 Apple Accent Colors (`blue`, `purple`, `pink`, `orange`, `green`, `teal`, `graphite`), 6 curated terminal themes (`apple-dark`, `apple-light`, `one-dark`, `catppuccin`, `tokyo-night`, `solarized-dark`), font/cursor preview, and vault security controls.

### Core Shortcuts (`⌘` on macOS, `Ctrl`/`Alt` mapping on Windows/Linux)
- `⌘K`: Spotlight Command Palette (hosts, snippets, tabs, quick actions)
- `⌘T`: Open New Local Terminal tab
- `⌘W`: Close active pane or tab
- `⌘D` / `⌘⇧D`: Split active pane vertically / horizontally
- `⌘,`: Open Settings modal
- `⌘L`: Lock encrypted Vault
- `⌘1`–`⌘9`: Switch workspace tabs

---

## 5. Pure-Go Backend & Binary WebSocket Streaming Architecture

```
+-------------------------------------------------------------------+
| Frontend (React 19 + TypeScript + Zustand + xterm.js WebGL)       |
|                                                                   |
|  Control Plane (Wails Bindings / Dev HTTP)   Data Plane (WS)      |
|  - Vault CRUD, Settings, Import/Export       - Binary Frames      |
|  - OpenSSH / OpenLocal / CloseSession        - High-throughput    |
|  - SFTP List/Upload/Download/Mkdir             PTY/SSH I/O        |
|  - Tunnel Start/Stop                         - Zero Base64        |
+----------------------+-------------------------------+------------+
                       |                               |
                       v                               v
+-------------------------------------------------------------------+
| Go Backend (Wails App + internal/*)                               |
|                                                                   |
|  app.go (Wails bound methods + Event Emitter)                     |
|   ├── internal/types    (Canonical shared DTOs)                   |
|   ├── internal/vault    (Argon2id + AES-256-GCM local storage)    |
|   ├── internal/pty      (ConPTY Windows / creack/pty Unix)        |
|   ├── internal/ssh      (x/crypto/ssh, jump hosts, TOFU keys)     |
|   ├── internal/sftp     (pkg/sftp dual-pane ops + progress)       |
|   ├── internal/tunnel   (Local/Remote/SOCKS5 forwarding)          |
|   └── internal/ws       (Localhost 127.0.0.1 token-gated WS hub)  |
+-------------------------------------------------------------------+
```

### Binary WebSocket Wire Protocol
- Endpoint: `ws://127.0.0.1:<ephemeralPort>/ws/session/<sessionId>?token=<randomToken>`
- Bound exclusively to `127.0.0.1` with a cryptographic per-process bearer token.
- **Frame Format:** `[1-byte opcode][payload...]`
  - `0x00` (`Data`): Raw terminal UTF-8/VT bytes (bidirectional: client -> PTY/SSH stdin; server -> xterm.js stdout).
  - `0x01` (`Resize`): Client -> Server JSON `{"cols": 120, "rows": 36}`.
  - `0x02` (`Control` / `Status`): Server -> Client JSON status events (`connected`, `disconnected`, `error`).
- **Wails Event Bus (Asynchronous Notifications):**
  - `sftp:progress`: `TransferProgress` payloads during SFTP upload/download.
  - `ssh:hostkey`: `HostKeyChallenge` payloads for unknown or mismatched host keys.
  - `tunnel:status`: `PortForwardStatus` updates when tunnels start, stop, fail, or accept connections.

### Wails Binding Contract Rules
- All Wails-bound Go methods on `App` MUST return either a single value `T`, `error`, or a 2-tuple `(T, error)` — never 3-tuples.
- Complex return data (such as opening a session that may return an inline host key prompt) uses structured DTOs (`SessionOpenResult`).

---

## 6. Cross-Platform Build & Release Plan

- **Local Development:**
  - `wails dev` launches Vite dev server + Go backend with hot reload.
  - `go run . --dev-server` exposes HTTP JSON endpoints + WebSocket hub on localhost for browser/Playwright end-to-end testing.
- **CI/CD Matrix (`.github/workflows/release.yml`):**
  - **macOS (`macos-14`):** `wails build -platform darwin/universal` -> `.app` bundle & `.dmg`/`.zip` artifact.
  - **Windows (`windows-latest`):** `CGO_ENABLED=0 wails build -platform windows/amd64` -> portable `.exe` (with optional NSIS installer).
  - **Linux (`ubuntu-22.04`):** `webkit2gtk-4.0`/`4.1` dev headers + `wails build -platform linux/amd64` -> binary & `.tar.gz`.
