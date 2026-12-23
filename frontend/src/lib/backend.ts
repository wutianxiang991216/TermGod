import type {
  AIConfig,
  AIRequest,
  AIResponse,
  AppSettings,
  AppVersionInfo,
  BatchExecResult,
  CloudSyncConfig,
  CloudSyncStatus,
  CommandHistoryEntry,
  DNSLookupResult,
  FilePreviewResult,
  HighlightRule,
  Host,
  HostGroup,
  HostKeyChallenge,
  KnownHost,
  ListDirResult,
  LocalNetworkInterface,
  PingResult,
  PlatformOS,
  PortForward,
  PortForwardStatus,
  PortScanResult,
  ReleaseAssetInfo,
  SFTPEntry,
  SSHKey,
  ServerMetrics,
  SessionOpenResult,
  ShellOption,
  Snippet,
  StreamEndpoint,
  TransferProgress,
  UpdateCheckResult,
  UpdateProgressStatus,
  VaultSnapshot,
  VaultState,
} from '@/types';
import {
  DEFAULT_MONO_FONT_FAMILY,
  DEFAULT_UI_FONT_FAMILY,
  DEFAULT_UI_FONT_SIZE,
} from './fonts';
import { detectPlatform } from './shortcuts';

// ============================================================================
// Wails v2 Global Runtime & Go Bindings Declarations
// ============================================================================

export interface WailsAppBindings {
  GetStreamEndpoint(): Promise<StreamEndpoint>;
  WindowIsMaximised(): Promise<boolean>;
  ListAvailableShells(): Promise<ShellOption[]>;
  ListSystemFonts(): Promise<string[]>;
  GetVaultState(): Promise<VaultState>;
  GetVaultSnapshot(): Promise<VaultSnapshot>;
  UnlockVault(masterPassword: string): Promise<VaultSnapshot>;
  LockVault(): Promise<void>;
  SetMasterPassword(currentPassword: string, newPassword: string): Promise<VaultState>;
  ExportVault(password: string): Promise<string>;
  ImportVault(data: string, password: string): Promise<VaultSnapshot>;

  SaveHost(host: Partial<Host>): Promise<Host>;
  DeleteHost(id: string): Promise<void>;
  SaveGroup(group: Partial<HostGroup>): Promise<HostGroup>;
  DeleteGroup(id: string): Promise<void>;
  ImportSSHConfig(): Promise<Host[]>;

  SaveKey(key: Partial<SSHKey>): Promise<SSHKey>;
  GenerateKey(name: string, keyType: 'ed25519' | 'rsa', passphrase: string): Promise<SSHKey>;
  ImportLocalSSHKeys(): Promise<SSHKey[]>;
  DeleteKey(id: string): Promise<void>;

  SaveSnippet(snippet: Partial<Snippet>): Promise<Snippet>;
  DeleteSnippet(id: string): Promise<void>;

  SavePortForward(pf: Partial<PortForward>): Promise<PortForward>;
  DeletePortForward(id: string): Promise<void>;
  StartPortForward(id: string): Promise<PortForwardStatus>;
  StopPortForward(id: string): Promise<PortForwardStatus>;
  ListPortForwardStatuses(): Promise<PortForwardStatus[]>;

  ListKnownHosts(): Promise<KnownHost[]>;
  DeleteKnownHost(id: string): Promise<void>;
  RespondHostKeyChallenge(challengeId: string, accept: boolean, remember: boolean): Promise<void>;

  SaveSettings(settings: AppSettings): Promise<AppSettings>;

  OpenSSHSession(hostId: string, cols: number, rows: number): Promise<SessionOpenResult>;
  OpenQuickSSHSession(target: string, cols: number, rows: number): Promise<SessionOpenResult>;
  OpenLocalSession(shell: string, cols: number, rows: number): Promise<SessionOpenResult>;
  OpenTelnetSession(address: string, port: number, cols: number, rows: number): Promise<SessionOpenResult>;
  CloseSession(sessionId: string): Promise<void>;
  ResizeSession(sessionId: string, cols: number, rows: number): Promise<void>;
  RecordCommandHistory(command: string, hostID: string, hostLabel: string): Promise<CommandHistoryEntry[]>;
  ClearCommandHistory(): Promise<void>;
  SaveTerminalTranscript(defaultName: string, content: string): Promise<string>;
  CloudSyncTest(cfg: CloudSyncConfig): Promise<CloudSyncStatus>;
  CloudSyncPush(cfg: CloudSyncConfig): Promise<CloudSyncStatus>;
  CloudSyncPull(cfg: CloudSyncConfig): Promise<CloudSyncStatus>;
  AIQuery(req: AIRequest): Promise<AIResponse>;
  NetTCPPing(host: string, port: number, timeoutMs: number): Promise<PingResult>;
  NetPortScan(host: string, portsSpec: string, timeoutMs: number): Promise<PortScanResult[]>;
  NetDNSLookup(host: string): Promise<DNSLookupResult>;
  NetLocalInterfaces(): Promise<LocalNetworkInterface[]>;

  SFTPOpen(hostId: string): Promise<string>;
  SFTPClose(sftpId: string): Promise<void>;
  SFTPListDir(sftpId: string, remotePath: string): Promise<ListDirResult>;
  LocalListDir(localPath: string): Promise<ListDirResult>;
  SFTPMkdir(sftpId: string, remotePath: string): Promise<void>;
  SFTPRemove(sftpId: string, remotePath: string, isDir: boolean): Promise<void>;
  SFTPRename(sftpId: string, oldPath: string, newPath: string): Promise<void>;
  SFTPUpload(sftpId: string, localPath: string, remotePath: string): Promise<string>;
  SFTPDownload(sftpId: string, remotePath: string, localPath: string): Promise<string>;
  SFTPReadFile(sftpId: string, remotePath: string): Promise<string>;
  SFTPWriteFile(sftpId: string, remotePath: string, content: string): Promise<void>;
  PreviewLocalFile(path: string): Promise<FilePreviewResult>;
  WriteLocalTextFile(path: string, content: string): Promise<void>;
  PreviewRemoteFile(hostId: string, path: string): Promise<FilePreviewResult>;
  GetServerMetrics(hostID: string): Promise<ServerMetrics>;
  BatchExecCommand(hostIDs: string[], command: string, timeoutSec: number): Promise<BatchExecResult[]>;
  SaveHostNotes(hostID: string, notes: string): Promise<void>;
  PickLocalFiles(): Promise<string[]>;
  PickLocalDirectory(): Promise<string>;
  GetAppVersionInfo(): Promise<AppVersionInfo>;
  CheckForUpdates(force: boolean): Promise<UpdateCheckResult>;
  GetUpdateStatus(): Promise<UpdateProgressStatus>;
  StartUpdateDownload(
    downloadURL: string,
    fileName: string,
    version: string,
    checksumsURL: string
  ): Promise<void>;
  CancelUpdateDownload(): Promise<void>;
  InstallDownloadedUpdate(): Promise<void>;
  OpenExternalURL(rawURL: string): Promise<void>;
}

interface WailsRuntime {
  EventsOn(eventName: string, callback: (...data: unknown[]) => void): (() => void) | void;
  EventsOff(eventName: string): void;
  EventsEmit(eventName: string, ...data: unknown[]): void;
  WindowMinimise(): void;
  WindowToggleMaximise(): void;
  WindowIsMaximised?(): Promise<boolean>;
  BrowserOpenURL?(url: string): void;
  Quit(): void;
}

declare global {
  interface Window {
    go?: {
      main?: {
        App?: WailsAppBindings;
      };
    };
    runtime?: WailsRuntime;
  }
}

// ============================================================================
// Event Bus (Multiplexed Wails + Dev/Demo Events)
// ============================================================================

type Listener<T = unknown> = (payload: T) => void;
const eventSubscribers = new Map<string, Set<Listener>>();
const wailsBoundEvents = new Set<string>();

function emitLocalEvent<T>(eventName: string, payload: T): void {
  const subs = eventSubscribers.get(eventName);
  if (!subs) return;
  for (const fn of subs) {
    try {
      fn(payload);
    } catch (err) {
      console.error(`[backend] event listener error for "${eventName}":`, err);
    }
  }
}

function ensureWailsBridge(eventName: string): void {
  if (wailsBoundEvents.has(eventName)) return;
  if (typeof window !== 'undefined' && window.runtime?.EventsOn) {
    wailsBoundEvents.add(eventName);
    window.runtime.EventsOn(eventName, (payload: unknown) => {
      emitLocalEvent(eventName, payload);
    });
  }
}

// ============================================================================
// Default Settings & Demo Mode Store (for plain Vite browser preview)
// ============================================================================

const DEMO_STORAGE_KEY = 'termgod.demo.vault.v1';

export const DEFAULT_HIGHLIGHT_RULES: HighlightRule[] = [
  {
    id: 'hl_error',
    name: '错误 / 致命异常',
    pattern: '\\b(ERROR|FATAL|FAIL|FAILED|CRITICAL|PANIC|EXCEPTION|ERR)\\b',
    color: '#FF453A',
    bold: true,
    enabled: true,
  },
  {
    id: 'hl_warn',
    name: '警告提示',
    pattern: '\\b(WARN|WARNING|DEPRECATED|TIMEOUT)\\b',
    color: '#FF9F0A',
    bold: true,
    enabled: true,
  },
  {
    id: 'hl_ok',
    name: '成功状态',
    pattern: '\\b(SUCCESS|OK|PASS|PASSED|READY|CONNECTED|ACTIVE)\\b',
    color: '#30D158',
    bold: true,
    enabled: true,
  },
  {
    id: 'hl_ip',
    name: 'IPv4 地址',
    pattern: '\\b(?:(?:25[0-5]|2[0-4]\\d|[01]?\\d\\d?)\\.){3}(?:25[0-5]|2[0-4]\\d|[01]?\\d\\d?)\\b',
    color: '#40CBE0',
    bold: false,
    enabled: true,
  },
  {
    id: 'hl_url',
    name: 'HTTP(S) 链接',
    pattern: 'https?://[^\\s"\'<>]+',
    color: '#0A84FF',
    bold: false,
    enabled: true,
  },
];

export const DEFAULT_AI_CONFIG: AIConfig = {
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  systemPrompt: '',
};

export const DEFAULT_CLOUD_SYNC: CloudSyncConfig = {
  enabled: false,
  provider: 'github_gist',
  endpoint: '',
  token: '',
  username: '',
  gistId: '',
  syncPassphrase: '',
};

export const DEFAULT_SETTINGS: AppSettings = {
  appearance: 'light',
  accentColor: 'blue',
  terminalTheme: 'apple-dark',
  fontFamily: DEFAULT_MONO_FONT_FAMILY,
  fontSize: 13,
  lineHeight: 1.35,
  cursorStyle: 'bar',
  cursorBlink: true,
  vibrancy: true,
  scrollback: 10000,
  defaultShell: '',
  uiFontFamily: DEFAULT_UI_FONT_FAMILY,
  uiFontSize: DEFAULT_UI_FONT_SIZE,
  layoutMode: 'unified',
  highlightEnabled: true,
  highlightRules: DEFAULT_HIGHLIGHT_RULES.map((r) => ({ ...r })),
  aiConfig: { ...DEFAULT_AI_CONFIG },
  cloudSync: { ...DEFAULT_CLOUD_SYNC },
};

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function createInitialDemoSnapshot(): VaultSnapshot {
  const now = nowIso();
  return {
    groups: [
      { id: 'grp_prod', name: 'Production', color: '#FF453A', icon: 'server', createdAt: now },
      { id: 'grp_stage', name: 'Staging & QA', color: '#FF9F0A', icon: 'layers', createdAt: now },
      { id: 'grp_lab', name: 'Home Lab', color: '#30D158', icon: 'cpu', createdAt: now },
    ],
    keys: [
      {
        id: 'key_prod',
        name: 'MacBook Pro Ed25519',
        keyType: 'ed25519',
        publicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMockTermGodKeyFingerprint9xK2L user@macbook',
        privateKey: '-----BEGIN OPENSSH PRIVATE KEY-----\n(encrypted in vault)\n-----END OPENSSH PRIVATE KEY-----',
        fingerprint: 'SHA256:9xK2L0mPqR8vT3wYzN4bC6dF1gH5jK7lM',
        createdAt: now,
      },
      {
        id: 'key_deploy',
        name: 'CI Deploy Key (RSA-4096)',
        keyType: 'rsa',
        publicKey: 'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAACAQMockDeployKey ci@termgod',
        privateKey: '-----BEGIN OPENSSH PRIVATE KEY-----\n(encrypted in vault)\n-----END OPENSSH PRIVATE KEY-----',
        fingerprint: 'SHA256:4aB8cD2eF6gH1jK9lM3nP5qR7sT0uV2w',
        createdAt: now,
      },
    ],
    hosts: [
      {
        id: 'host_bastion',
        label: 'eu-west Bastion',
        address: 'bastion.acme.internal',
        port: 22,
        username: 'ops',
        authType: 'key',
        keyId: 'key_prod',
        groupId: 'grp_prod',
        tags: ['bastion', 'aws', 'eu-west-1'],
        color: '#FF453A',
        osHint: 'ubuntu',
        keepAliveSec: 30,
        notes: 'Primary jump host for EU production VPC',
        lastConnectedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'host_api',
        label: 'api-edge-01',
        address: '10.24.12.8',
        port: 22,
        username: 'deploy',
        authType: 'key',
        keyId: 'key_prod',
        jumpHostId: 'host_bastion',
        groupId: 'grp_prod',
        tags: ['api', 'nginx', 'k8s'],
        color: '#0A84FF',
        osHint: 'debian',
        startupCommand: 'htop',
        keepAliveSec: 30,
        lastConnectedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'host_stage',
        label: 'staging-worker-02',
        address: 'stage-02.acme.dev',
        port: 2222,
        username: 'ubuntu',
        authType: 'key',
        keyId: 'key_deploy',
        groupId: 'grp_stage',
        tags: ['docker', 'staging'],
        color: '#FF9F0A',
        osHint: 'ubuntu',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'host_nas',
        label: 'homelab-nas',
        address: '192.168.1.40',
        port: 22,
        username: 'admin',
        authType: 'password',
        groupId: 'grp_lab',
        tags: ['zfs', 'storage', 'lan'],
        color: '#30D158',
        osHint: 'linux',
        createdAt: now,
        updatedAt: now,
      },
    ],
    snippets: [
      {
        id: 'snip_disk',
        name: 'Disk & Inode Usage',
        command: 'df -h && echo "---" && df -i',
        group: 'Diagnostics',
        description: 'Inspect filesystem space and inode saturation',
        autoExecute: true,
        createdAt: now,
      },
      {
        id: 'snip_ports',
        name: 'Listening TCP Ports',
        command: 'ss -tulpn',
        group: 'Networking',
        description: 'List active sockets and owning processes',
        autoExecute: true,
        createdAt: now,
      },
      {
        id: 'snip_docker',
        name: 'Docker Container Stats',
        command: 'docker ps --format "table {{.Names}}\\t{{.Status}}\\t{{.Ports}}"',
        group: 'Containers',
        description: 'Compact overview of running containers',
        autoExecute: true,
        createdAt: now,
      },
      {
        id: 'snip_journal',
        name: 'Tail System Errors',
        command: 'journalctl -p err -n 50 --no-pager',
        group: 'Diagnostics',
        description: 'Last 50 systemd error entries',
        autoExecute: false,
        createdAt: now,
      },
      {
        id: 'snip_container_logs',
        name: '查看容器日志',
        command: 'docker logs --tail {{lines:200}} -f {{container:app}}',
        group: '容器运维',
        description: '支持动态填写行数与容器名称的参数化命令',
        autoExecute: true,
        createdAt: now,
      },
      {
        id: 'snip_find_large',
        name: '查找大文件',
        command: 'find {{dir:/var/log}} -type f -size +{{size:50M}} -exec ls -lh {} +',
        group: '系统诊断',
        description: '快速定位指定目录下超过阈值的大文件',
        autoExecute: true,
        createdAt: now,
      },
      {
        id: 'snip_check_port',
        name: '检查端口占用',
        command: 'ss -tulpn | grep :{{port:8080}}',
        group: '网络排查',
        description: '查看指定端口监听进程',
        autoExecute: true,
        createdAt: now,
      },
    ],
    commandHistory: [],
    portForwards: [
      {
        id: 'pf_pg',
        name: 'Prod Postgres Tunnel',
        type: 'local',
        hostId: 'host_bastion',
        bindAddress: '127.0.0.1',
        bindPort: 15432,
        targetAddress: 'rds-prod.internal',
        targetPort: 5432,
        active: false,
        connections: 0,
      },
      {
        id: 'pf_socks',
        name: 'VPC SOCKS5 Proxy',
        type: 'dynamic',
        hostId: 'host_bastion',
        bindAddress: '127.0.0.1',
        bindPort: 1080,
        active: false,
        connections: 0,
      },
    ],
    knownHosts: [
      {
        id: 'kh_1',
        hostPort: 'bastion.acme.internal:22',
        keyType: 'ssh-ed25519',
        fingerprint: 'SHA256:9xK2L0mPqR8vT3wYzN4bC6dF1gH5jK7lM',
        addedAt: now,
      },
      {
        id: 'kh_2',
        hostPort: '192.168.1.40:22',
        keyType: 'ssh-ed25519',
        fingerprint: 'SHA256:7uV9wX1yZ3aB5cD7eF9gH1jK3lM5nP7q',
        addedAt: now,
      },
    ],
    settings: { ...DEFAULT_SETTINGS },
  };
}

interface DemoRuntimeState {
  locked: boolean;
  hasMasterPassword: boolean;
  passwordHash: string;
  snapshot: VaultSnapshot;
  mockRemoteDirs: Record<string, SFTPEntry[]>;
  mockLocalDirs: Record<string, SFTPEntry[]>;
}

function loadDemoState(): DemoRuntimeState {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(DEMO_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as DemoRuntimeState;
      if (parsed && parsed.snapshot) {
        return {
          ...parsed,
          snapshot: {
            ...createInitialDemoSnapshot(),
            ...parsed.snapshot,
            settings: { ...DEFAULT_SETTINGS, ...(parsed.snapshot.settings ?? {}) },
          },
        };
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  const now = nowIso();
  return {
    locked: false,
    hasMasterPassword: false,
    passwordHash: '',
    snapshot: createInitialDemoSnapshot(),
    mockRemoteDirs: {
      '/home/ops': [
        { name: '.ssh', path: '/home/ops/.ssh', isDir: true, size: 4096, mode: 'drwx------', modTime: now, isSymlink: false },
        { name: 'deployments', path: '/home/ops/deployments', isDir: true, size: 4096, mode: 'drwxr-xr-x', modTime: now, isSymlink: false },
        { name: 'docker-compose.yml', path: '/home/ops/docker-compose.yml', isDir: false, size: 2840, mode: '-rw-r--r--', modTime: now, isSymlink: false },
        { name: 'nginx.conf', path: '/home/ops/nginx.conf', isDir: false, size: 1420, mode: '-rw-r--r--', modTime: now, isSymlink: false },
        { name: 'release-notes.md', path: '/home/ops/release-notes.md', isDir: false, size: 612, mode: '-rw-r--r--', modTime: now, isSymlink: false },
      ],
      '/home/ops/deployments': [
        { name: 'api-v2.tar.gz', path: '/home/ops/deployments/api-v2.tar.gz', isDir: false, size: 18432910, mode: '-rw-r--r--', modTime: now, isSymlink: false },
        { name: 'env.production', path: '/home/ops/deployments/env.production', isDir: false, size: 512, mode: '-rw-------', modTime: now, isSymlink: false },
      ],
      '/home/ops/.ssh': [
        { name: 'authorized_keys', path: '/home/ops/.ssh/authorized_keys', isDir: false, size: 492, mode: '-rw-------', modTime: now, isSymlink: false },
      ],
    },
    mockLocalDirs: {
      '~/': [
        { name: 'Projects', path: '~/Projects', isDir: true, size: 4096, mode: 'drwxr-xr-x', modTime: now, isSymlink: false },
        { name: 'Downloads', path: '~/Downloads', isDir: true, size: 4096, mode: 'drwxr-xr-x', modTime: now, isSymlink: false },
        { name: 'id_ed25519.pub', path: '~/id_ed25519.pub', isDir: false, size: 104, mode: '-rw-r--r--', modTime: now, isSymlink: false },
        { name: 'deploy.sh', path: '~/deploy.sh', isDir: false, size: 780, mode: '-rwxr-xr-x', modTime: now, isSymlink: false },
      ],
      '~/Projects': [
        { name: 'termgod', path: '~/Projects/termgod', isDir: true, size: 4096, mode: 'drwxr-xr-x', modTime: now, isSymlink: false },
      ],
      '~/Downloads': [
        { name: 'backup.sql', path: '~/Downloads/backup.sql', isDir: false, size: 5242880, mode: '-rw-r--r--', modTime: now, isSymlink: false },
      ],
    },
  };
}

let demoState: DemoRuntimeState = loadDemoState();

function persistDemoState(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(demoState));
    }
  } catch {
    // ignore storage quota errors
  }
}

// ============================================================================
// HTTP Dev-Server Detection (when running Vite against `termgod --dev-server`)
// ============================================================================

type BackendMode = 'wails' | 'http' | 'demo';
let cachedMode: BackendMode | null = null;
let modeProbePromise: Promise<BackendMode> | null = null;

async function resolveMode(): Promise<BackendMode> {
  if (typeof window !== 'undefined' && window.go?.main?.App) {
    return 'wails';
  }
  if (cachedMode) return cachedMode;
  if (!modeProbePromise) {
    modeProbePromise = (async () => {
      try {
        const res = await fetch('/api/vault/state', { method: 'GET' });
        if (res.ok) {
          cachedMode = 'http';
          return 'http';
        }
      } catch {
        // No HTTP dev-server running; fall back to standalone demo mode
      }
      cachedMode = 'demo';
      return 'demo';
    })();
  }
  return modeProbePromise;
}

async function httpJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function wailsApp(): WailsAppBindings | undefined {
  return typeof window !== 'undefined' ? window.go?.main?.App : undefined;
}

// ============================================================================
// Demo Interactive Terminal Bus (when neither Wails nor HTTP WS server exists)
// ============================================================================

const demoSessionOutputs = new Map<string, Set<(data: string) => void>>();
const demoSessionBuffers = new Map<string, string>();

function emitDemoSessionOutput(sessionId: string, text: string): void {
  const subs = demoSessionOutputs.get(sessionId);
  if (subs && subs.size > 0) {
    for (const fn of subs) fn(text);
  } else {
    demoSessionBuffers.set(sessionId, (demoSessionBuffers.get(sessionId) ?? '') + text);
  }
}

// ============================================================================
// Unified Backend Client
// ============================================================================

let cachedPlatform: PlatformOS = detectPlatform();

export const backend = {
  async isWails(): Promise<boolean> {
    return (await resolveMode()) === 'wails';
  },

  getPlatformSync(): PlatformOS {
    return cachedPlatform;
  },

  async getStreamEndpoint(): Promise<StreamEndpoint> {
    const mode = await resolveMode();
    if (mode === 'wails') {
      const ep = await wailsApp()!.GetStreamEndpoint();
      cachedPlatform = ep.platform;
      return ep;
    }
    if (mode === 'http') {
      const ep = await httpJson<StreamEndpoint>('/api/stream/endpoint');
      cachedPlatform = ep.platform;
      return ep;
    }
    return {
      wsUrl: '',
      token: 'demo-token',
      platform: cachedPlatform,
    };
  },

  // Window Controls (used on Windows / Linux frameless mode)
  windowMinimize(): void {
    window.runtime?.WindowMinimise();
  },
  windowToggleMaximize(): void {
    window.runtime?.WindowToggleMaximise();
  },
  async windowIsMaximised(): Promise<boolean> {
    const mode = await resolveMode();
    if (mode === 'wails') {
      const appFn = wailsApp()?.WindowIsMaximised;
      if (appFn) return appFn();
      const rtFn = window.runtime?.WindowIsMaximised;
      if (rtFn) return rtFn();
      return false;
    }
    if (mode === 'http') {
      try {
        const res = await httpJson<{ maximized: boolean }>('/api/window/maximized');
        return Boolean(res.maximized);
      } catch {
        return false;
      }
    }
    return false;
  },
  async listAvailableShells(): Promise<ShellOption[]> {
    const mode = await resolveMode();
    if (mode === 'wails') {
      const fn = wailsApp()?.ListAvailableShells;
      if (fn) return fn();
    }
    if (mode === 'http') {
      try {
        return await httpJson<ShellOption[]>('/api/shells');
      } catch {
        // fallback below
      }
    }
    if (cachedPlatform === 'windows') {
      return [
        { id: 'powershell', name: 'Windows PowerShell', path: 'powershell.exe', kind: 'powershell' },
        { id: 'cmd', name: 'Command Prompt', path: 'cmd.exe', kind: 'cmd' },
        { id: 'pwsh', name: 'PowerShell 7', path: 'pwsh.exe', kind: 'pwsh' },
        { id: 'gitbash', name: 'Git Bash', path: 'bash.exe', kind: 'gitbash' },
        { id: 'wsl', name: 'WSL', path: 'wsl.exe', kind: 'wsl' },
      ];
    }
    if (cachedPlatform === 'darwin') {
      return [
        { id: 'zsh', name: 'Zsh', path: '/bin/zsh', kind: 'zsh' },
        { id: 'bash', name: 'Bash', path: '/bin/bash', kind: 'bash' },
      ];
    }
    return [
      { id: 'bash', name: 'Bash', path: '/bin/bash', kind: 'bash' },
      { id: 'zsh', name: 'Zsh', path: '/bin/zsh', kind: 'zsh' },
      { id: 'sh', name: 'POSIX sh', path: '/bin/sh', kind: 'sh' },
    ];
  },
  async listSystemFonts(): Promise<string[]> {
    const mode = await resolveMode();
    if (mode === 'wails') {
      const fn = wailsApp()?.ListSystemFonts;
      if (fn) return fn();
    }
    if (mode === 'http') {
      try {
        return await httpJson<string[]>('/api/system/fonts');
      } catch {
        // fallback below
      }
    }
    return [
      'Microsoft YaHei UI',
      'PingFang SC',
      'Segoe UI Variable Text',
      'HarmonyOS Sans SC',
      'MiSans',
      'Inter',
      'Sarasa UI SC',
      'Cascadia Code',
      'JetBrains Mono',
      'SF Mono',
      'Maple Mono',
      'Fira Code',
      'Sarasa Mono SC',
      'Consolas',
      'Menlo',
    ];
  },
  windowClose(): void {
    window.runtime?.Quit();
  },

  // Event Subscription
  eventsOn<T = unknown>(eventName: string, callback: (payload: T) => void): () => void {
    ensureWailsBridge(eventName);
    let set = eventSubscribers.get(eventName);
    if (!set) {
      set = new Set();
      eventSubscribers.set(eventName, set);
    }
    const listener = callback as Listener;
    set.add(listener);
    return () => {
      eventSubscribers.get(eventName)?.delete(listener);
    };
  },

  onSftpProgress(cb: (p: TransferProgress) => void): () => void {
    return this.eventsOn<TransferProgress>('sftp:progress', cb);
  },
  onHostKeyChallenge(cb: (c: HostKeyChallenge) => void): () => void {
    return this.eventsOn<HostKeyChallenge>('ssh:hostkey', cb);
  },
  onTunnelStatus(cb: (s: PortForwardStatus) => void): () => void {
    return this.eventsOn<PortForwardStatus>('tunnel:status', cb);
  },
  onUpdaterStatus(cb: (s: UpdateProgressStatus) => void): () => void {
    return this.eventsOn<UpdateProgressStatus>('updater:status', cb);
  },

  // Vault Operations
  async getVaultState(): Promise<VaultState> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.GetVaultState();
    if (mode === 'http') return httpJson<VaultState>('/api/vault/state');
    return {
      locked: demoState.locked,
      hasMasterPassword: demoState.hasMasterPassword,
      vaultPath: '~/.termgod/vault.tgod (Browser Preview)',
    };
  },

  async getVaultSnapshot(): Promise<VaultSnapshot> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.GetVaultSnapshot();
    if (mode === 'http') return httpJson<VaultSnapshot>('/api/vault/snapshot');
    if (demoState.locked) throw new Error('Vault is locked');
    return structuredClone(demoState.snapshot);
  },

  async unlockVault(masterPassword: string): Promise<VaultSnapshot> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.UnlockVault(masterPassword);
    if (mode === 'http') {
      return httpJson<VaultSnapshot>('/api/vault/unlock', {
        method: 'POST',
        body: JSON.stringify({ password: masterPassword }),
      });
    }
    if (demoState.hasMasterPassword && masterPassword !== demoState.passwordHash) {
      throw new Error('Incorrect master password');
    }
    demoState.locked = false;
    persistDemoState();
    return structuredClone(demoState.snapshot);
  },

  async lockVault(): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.LockVault();
    if (mode === 'http') {
      await httpJson('/api/vault/lock', { method: 'POST' });
      return;
    }
    demoState.locked = true;
    persistDemoState();
  },

  async setMasterPassword(currentPassword: string, newPassword: string): Promise<VaultState> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SetMasterPassword(currentPassword, newPassword);
    if (mode === 'http') {
      return httpJson<VaultState>('/api/vault/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
    }
    if (demoState.hasMasterPassword && currentPassword !== demoState.passwordHash) {
      throw new Error('Current master password does not match');
    }
    demoState.hasMasterPassword = newPassword.length > 0;
    demoState.passwordHash = newPassword;
    persistDemoState();
    return {
      locked: demoState.locked,
      hasMasterPassword: demoState.hasMasterPassword,
      vaultPath: '~/.termgod/vault.tgod (Browser Preview)',
    };
  },

  async exportVault(password: string): Promise<string> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.ExportVault(password);
    if (mode === 'http') {
      const res = await httpJson<{ data: string }>('/api/vault/export', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      return res.data;
    }
    const payload = JSON.stringify(
      { version: 1, exportedAt: nowIso(), protected: Boolean(password), snapshot: demoState.snapshot },
      null,
      2
    );
    return payload;
  },

  async importVault(data: string, password: string): Promise<VaultSnapshot> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.ImportVault(data, password);
    if (mode === 'http') {
      return httpJson<VaultSnapshot>('/api/vault/import', {
        method: 'POST',
        body: JSON.stringify({ data, password }),
      });
    }
    const parsed = JSON.parse(data) as { snapshot?: VaultSnapshot };
    if (!parsed.snapshot) throw new Error('Invalid .tgod vault file');
    demoState.snapshot = parsed.snapshot;
    persistDemoState();
    return structuredClone(demoState.snapshot);
  },

  // Hosts & Groups
  async saveHost(host: Partial<Host>): Promise<Host> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SaveHost(host);
    if (mode === 'http') {
      return httpJson<Host>('/api/hosts', { method: 'POST', body: JSON.stringify(host) });
    }
    const now = nowIso();
    const existingIdx = host.id
      ? demoState.snapshot.hosts.findIndex((h) => h.id === host.id)
      : -1;
    const saved: Host = {
      id: host.id || makeId('host'),
      label: host.label?.trim() || host.address || 'Untitled Host',
      address: host.address?.trim() || 'localhost',
      port: host.port || 22,
      username: host.username?.trim() || 'root',
      authType: host.authType || 'key',
      password: host.password,
      keyId: host.keyId,
      jumpHostId: host.jumpHostId,
      groupId: host.groupId,
      tags: host.tags ?? [],
      color: host.color,
      osHint: host.osHint,
      startupCommand: host.startupCommand,
      themeOverride: host.themeOverride,
      keepAliveSec: host.keepAliveSec ?? 30,
      notes: host.notes,
      lastConnectedAt: host.lastConnectedAt,
      createdAt: existingIdx >= 0 ? demoState.snapshot.hosts[existingIdx].createdAt : now,
      updatedAt: now,
    };
    if (existingIdx >= 0) {
      demoState.snapshot.hosts[existingIdx] = saved;
    } else {
      demoState.snapshot.hosts.unshift(saved);
    }
    persistDemoState();
    return structuredClone(saved);
  },

  async deleteHost(id: string): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.DeleteHost(id);
    if (mode === 'http') {
      await httpJson(`/api/hosts/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return;
    }
    demoState.snapshot.hosts = demoState.snapshot.hosts.filter((h) => h.id !== id);
    persistDemoState();
  },

  async saveGroup(group: Partial<HostGroup>): Promise<HostGroup> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SaveGroup(group);
    if (mode === 'http') {
      return httpJson<HostGroup>('/api/groups', { method: 'POST', body: JSON.stringify(group) });
    }
    const existingIdx = group.id
      ? demoState.snapshot.groups.findIndex((g) => g.id === group.id)
      : -1;
    const saved: HostGroup = {
      id: group.id || makeId('grp'),
      name: group.name?.trim() || 'New Group',
      color: group.color || '#0A84FF',
      icon: group.icon,
      parentId: group.parentId,
      createdAt: existingIdx >= 0 ? demoState.snapshot.groups[existingIdx].createdAt : nowIso(),
    };
    if (existingIdx >= 0) {
      demoState.snapshot.groups[existingIdx] = saved;
    } else {
      demoState.snapshot.groups.push(saved);
    }
    persistDemoState();
    return structuredClone(saved);
  },

  async deleteGroup(id: string): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.DeleteGroup(id);
    if (mode === 'http') {
      await httpJson(`/api/groups/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return;
    }
    demoState.snapshot.groups = demoState.snapshot.groups.filter((g) => g.id !== id);
    demoState.snapshot.hosts = demoState.snapshot.hosts.map((h) =>
      h.groupId === id ? { ...h, groupId: undefined } : h
    );
    persistDemoState();
  },

  async importSSHConfig(): Promise<Host[]> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.ImportSSHConfig();
    if (mode === 'http') {
      return httpJson<Host[]>('/api/hosts/import-ssh-config', { method: 'POST' });
    }
    const now = nowIso();
    const imported: Host = {
      id: makeId('host'),
      label: 'github-ssh-imported',
      address: '140.82.112.4',
      port: 22,
      username: 'git',
      authType: 'key',
      keyId: demoState.snapshot.keys[0]?.id,
      tags: ['imported', 'ssh-config'],
      osHint: 'linux',
      createdAt: now,
      updatedAt: now,
    };
    demoState.snapshot.hosts.push(imported);
    persistDemoState();
    return [imported];
  },

  // SSH Keys
  async saveKey(key: Partial<SSHKey>): Promise<SSHKey> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SaveKey(key);
    if (mode === 'http') {
      return httpJson<SSHKey>('/api/keys', { method: 'POST', body: JSON.stringify(key) });
    }
    const existingIdx = key.id
      ? demoState.snapshot.keys.findIndex((k) => k.id === key.id)
      : -1;
    const saved: SSHKey = {
      id: key.id || makeId('key'),
      name: key.name?.trim() || 'Imported Key',
      keyType: key.keyType || 'ed25519',
      publicKey: key.publicKey || '',
      privateKey: key.privateKey || '',
      passphrase: key.passphrase,
      fingerprint:
        key.fingerprint ||
        `SHA256:${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`,
      createdAt: existingIdx >= 0 ? demoState.snapshot.keys[existingIdx].createdAt : nowIso(),
    };
    if (existingIdx >= 0) {
      demoState.snapshot.keys[existingIdx] = saved;
    } else {
      demoState.snapshot.keys.unshift(saved);
    }
    persistDemoState();
    return structuredClone(saved);
  },

  async generateKey(
    name: string,
    keyType: 'ed25519' | 'rsa',
    passphrase = ''
  ): Promise<SSHKey> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.GenerateKey(name, keyType, passphrase);
    if (mode === 'http') {
      return httpJson<SSHKey>('/api/keys/generate', {
        method: 'POST',
        body: JSON.stringify({ name, keyType, passphrase }),
      });
    }
    const prefix = keyType === 'ed25519' ? 'ssh-ed25519' : 'ssh-rsa';
    const rand = Math.random().toString(36).slice(2, 14).toUpperCase();
    const generated: SSHKey = {
      id: makeId('key'),
      name: name.trim() || `TermGod ${keyType.toUpperCase()}`,
      keyType,
      publicKey: `${prefix} AAAAC3NzaC1${rand} termgod@local`,
      privateKey: `-----BEGIN OPENSSH PRIVATE KEY-----\n(generated ${keyType} key)\n-----END OPENSSH PRIVATE KEY-----`,
      passphrase: passphrase || undefined,
      fingerprint: `SHA256:${rand}TermGodKey`,
      createdAt: nowIso(),
    };
    demoState.snapshot.keys.unshift(generated);
    persistDemoState();
    return structuredClone(generated);
  },

  async importLocalSSHKeys(): Promise<SSHKey[]> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.ImportLocalSSHKeys();
    if (mode === 'http') {
      return httpJson<SSHKey[]>('/api/keys/import-local', { method: 'POST' });
    }
    const imported: SSHKey = {
      id: makeId('key'),
      name: 'id_ed25519 (Local ~/.ssh)',
      keyType: 'ed25519',
      publicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAILocalImportedSSHKey local@host',
      privateKey: '-----BEGIN OPENSSH PRIVATE KEY-----\n(imported)\n-----END OPENSSH PRIVATE KEY-----',
      fingerprint: 'SHA256:LocalImportedEd25519KeyFingerprint',
      createdAt: nowIso(),
    };
    demoState.snapshot.keys.unshift(imported);
    persistDemoState();
    return [imported];
  },

  async deleteKey(id: string): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.DeleteKey(id);
    if (mode === 'http') {
      await httpJson(`/api/keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return;
    }
    demoState.snapshot.keys = demoState.snapshot.keys.filter((k) => k.id !== id);
    persistDemoState();
  },

  // Snippets
  async saveSnippet(snippet: Partial<Snippet>): Promise<Snippet> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SaveSnippet(snippet);
    if (mode === 'http') {
      return httpJson<Snippet>('/api/snippets', { method: 'POST', body: JSON.stringify(snippet) });
    }
    const existingIdx = snippet.id
      ? demoState.snapshot.snippets.findIndex((s) => s.id === snippet.id)
      : -1;
    const saved: Snippet = {
      id: snippet.id || makeId('snip'),
      name: snippet.name?.trim() || 'Untitled Snippet',
      command: snippet.command || '',
      group: snippet.group?.trim() || 'General',
      description: snippet.description,
      autoExecute: snippet.autoExecute ?? true,
      createdAt: existingIdx >= 0 ? demoState.snapshot.snippets[existingIdx].createdAt : nowIso(),
    };
    if (existingIdx >= 0) {
      demoState.snapshot.snippets[existingIdx] = saved;
    } else {
      demoState.snapshot.snippets.unshift(saved);
    }
    persistDemoState();
    return structuredClone(saved);
  },

  async deleteSnippet(id: string): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.DeleteSnippet(id);
    if (mode === 'http') {
      await httpJson(`/api/snippets/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return;
    }
    demoState.snapshot.snippets = demoState.snapshot.snippets.filter((s) => s.id !== id);
    persistDemoState();
  },

  // Port Forwards
  async savePortForward(pf: Partial<PortForward>): Promise<PortForward> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SavePortForward(pf);
    if (mode === 'http') {
      return httpJson<PortForward>('/api/tunnels', { method: 'POST', body: JSON.stringify(pf) });
    }
    const existingIdx = pf.id
      ? demoState.snapshot.portForwards.findIndex((p) => p.id === pf.id)
      : -1;
    const saved: PortForward = {
      id: pf.id || makeId('pf'),
      name: pf.name?.trim() || 'Port Forward',
      type: pf.type || 'local',
      hostId: pf.hostId || demoState.snapshot.hosts[0]?.id || '',
      bindAddress: pf.bindAddress || '127.0.0.1',
      bindPort: pf.bindPort || 8080,
      targetAddress: pf.targetAddress,
      targetPort: pf.targetPort,
      active: existingIdx >= 0 ? demoState.snapshot.portForwards[existingIdx].active : false,
      connections: existingIdx >= 0 ? demoState.snapshot.portForwards[existingIdx].connections : 0,
    };
    if (existingIdx >= 0) {
      demoState.snapshot.portForwards[existingIdx] = saved;
    } else {
      demoState.snapshot.portForwards.unshift(saved);
    }
    persistDemoState();
    return structuredClone(saved);
  },

  async deletePortForward(id: string): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.DeletePortForward(id);
    if (mode === 'http') {
      await httpJson(`/api/tunnels/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return;
    }
    demoState.snapshot.portForwards = demoState.snapshot.portForwards.filter((p) => p.id !== id);
    persistDemoState();
  },

  async startPortForward(id: string): Promise<PortForwardStatus> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.StartPortForward(id);
    if (mode === 'http') {
      return httpJson<PortForwardStatus>(`/api/tunnels/${encodeURIComponent(id)}/start`, {
        method: 'POST',
      });
    }
    const pf = demoState.snapshot.portForwards.find((p) => p.id === id);
    if (pf) {
      pf.active = true;
      pf.connections = 1;
      pf.error = undefined;
      persistDemoState();
    }
    const status: PortForwardStatus = { id, active: true, connections: 1 };
    emitLocalEvent('tunnel:status', status);
    return status;
  },

  async stopPortForward(id: string): Promise<PortForwardStatus> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.StopPortForward(id);
    if (mode === 'http') {
      return httpJson<PortForwardStatus>(`/api/tunnels/${encodeURIComponent(id)}/stop`, {
        method: 'POST',
      });
    }
    const pf = demoState.snapshot.portForwards.find((p) => p.id === id);
    if (pf) {
      pf.active = false;
      pf.connections = 0;
      pf.error = undefined;
      persistDemoState();
    }
    const status: PortForwardStatus = { id, active: false, connections: 0 };
    emitLocalEvent('tunnel:status', status);
    return status;
  },

  async listPortForwardStatuses(): Promise<PortForwardStatus[]> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.ListPortForwardStatuses();
    if (mode === 'http') return httpJson<PortForwardStatus[]>('/api/tunnels/statuses');
    return demoState.snapshot.portForwards.map((p) => ({
      id: p.id,
      active: Boolean(p.active),
      connections: p.connections ?? 0,
      error: p.error,
    }));
  },

  // Known Hosts & Host Key Challenge
  async listKnownHosts(): Promise<KnownHost[]> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.ListKnownHosts();
    if (mode === 'http') return httpJson<KnownHost[]>('/api/known-hosts');
    return structuredClone(demoState.snapshot.knownHosts);
  },

  async deleteKnownHost(id: string): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.DeleteKnownHost(id);
    if (mode === 'http') {
      await httpJson(`/api/known-hosts/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return;
    }
    demoState.snapshot.knownHosts = demoState.snapshot.knownHosts.filter((k) => k.id !== id);
    persistDemoState();
  },

  async respondHostKeyChallenge(
    challengeId: string,
    accept: boolean,
    remember: boolean
  ): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') {
      return wailsApp()!.RespondHostKeyChallenge(challengeId, accept, remember);
    }
    if (mode === 'http') {
      await httpJson('/api/ssh/hostkey-response', {
        method: 'POST',
        body: JSON.stringify({ challengeId, accept, remember }),
      });
      return;
    }
  },

  // Settings
  async saveSettings(settings: AppSettings): Promise<AppSettings> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SaveSettings(settings);
    if (mode === 'http') {
      return httpJson<AppSettings>('/api/settings', {
        method: 'POST',
        body: JSON.stringify(settings),
      });
    }
    demoState.snapshot.settings = { ...settings };
    persistDemoState();
    return structuredClone(demoState.snapshot.settings);
  },

  // Terminal Sessions
  async openSSHSession(
    hostId: string,
    cols = 100,
    rows = 30
  ): Promise<SessionOpenResult> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.OpenSSHSession(hostId, cols, rows);
    if (mode === 'http') {
      return httpJson<SessionOpenResult>('/api/sessions/ssh', {
        method: 'POST',
        body: JSON.stringify({ hostId, cols, rows }),
      });
    }
    const host = demoState.snapshot.hosts.find((h) => h.id === hostId);
    if (host) {
      host.lastConnectedAt = nowIso();
      persistDemoState();
      if (host.protocol === 'telnet') {
        return this.openTelnetSession(host.address, host.port || 23, cols, rows);
      }
    }
    const sessionId = makeId('ssh');
    const title = host ? `${host.username}@${host.label}` : 'SSH Session';
    setTimeout(() => {
      emitDemoSessionOutput(
        sessionId,
        `\x1b[38;2;10;132;255mTermGod Preview SSH\x1b[0m — connected to \x1b[1m${host?.username ?? 'ops'}@${host?.address ?? 'host'}\x1b[0m:${host?.port ?? 22}\r\n` +
          `Linux ${host?.label ?? 'server'} 6.8.0-45-generic x86_64\r\n` +
          `\x1b[32m${host?.username ?? 'ops'}@${host?.label ?? 'server'}\x1b[0m:\x1b[34m~\x1b[0m$ `
      );
    }, 80);
    return { sessionId, title, kind: 'ssh', hostId };
  },

  async openQuickSSHSession(
    target: string,
    cols = 100,
    rows = 30
  ): Promise<SessionOpenResult> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.OpenQuickSSHSession(target, cols, rows);
    if (mode === 'http') {
      return httpJson<SessionOpenResult>('/api/sessions/quick-ssh', {
        method: 'POST',
        body: JSON.stringify({ target, cols, rows }),
      });
    }
    const sessionId = makeId('qssh');
    const clean = target.replace(/^ssh\s+/i, '').trim();
    setTimeout(() => {
      emitDemoSessionOutput(
        sessionId,
        `\x1b[38;2;10;132;255mTermGod Quick Connect\x1b[0m — ${clean}\r\n` +
          `\x1b[32m${clean}\x1b[0m:~$ `
      );
    }, 80);
    return { sessionId, title: clean, kind: 'ssh' };
  },

  async openLocalSession(
    shell = '',
    cols = 100,
    rows = 30
  ): Promise<SessionOpenResult> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.OpenLocalSession(shell, cols, rows);
    if (mode === 'http') {
      return httpJson<SessionOpenResult>('/api/sessions/local', {
        method: 'POST',
        body: JSON.stringify({ shell, cols, rows }),
      });
    }
    const sessionId = makeId('local');
    const shellName =
      shell ||
      (cachedPlatform === 'windows' ? 'powershell.exe' : cachedPlatform === 'darwin' ? 'zsh' : 'bash');
    setTimeout(() => {
      emitDemoSessionOutput(
        sessionId,
        `\x1b[38;2;48;209;88mTermGod Local PTY Preview\x1b[0m (${shellName})\r\n` +
          `Type commands below to test terminal rendering, splits, search, and snippets.\r\n` +
          `\x1b[36m~/termgod\x1b[0m $ `
      );
    }, 50);
    return { sessionId, title: shellName, kind: 'local' };
  },

  async closeSession(sessionId: string): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.CloseSession(sessionId);
    if (mode === 'http') {
      await httpJson(`/api/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
      return;
    }
    demoSessionOutputs.delete(sessionId);
    demoSessionBuffers.delete(sessionId);
  },

  async resizeSession(sessionId: string, cols: number, rows: number): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.ResizeSession(sessionId, cols, rows);
    if (mode === 'http') {
      await httpJson(`/api/sessions/${encodeURIComponent(sessionId)}/resize`, {
        method: 'POST',
        body: JSON.stringify({ cols, rows }),
      });
      return;
    }
  },

  // Demo-only Terminal Fallback (used ONLY when StreamEndpoint.wsUrl === '')
  subscribeDemoSessionOutput(sessionId: string, cb: (data: string) => void): () => void {
    let set = demoSessionOutputs.get(sessionId);
    if (!set) {
      set = new Set();
      demoSessionOutputs.set(sessionId, set);
    }
    set.add(cb);
    const buffered = demoSessionBuffers.get(sessionId);
    if (buffered) {
      demoSessionBuffers.delete(sessionId);
      cb(buffered);
    }
    return () => {
      demoSessionOutputs.get(sessionId)?.delete(cb);
    };
  },

  writeDemoSessionInput(sessionId: string, input: string): void {
    if (input === '\r' || input === '\n') {
      emitDemoSessionOutput(sessionId, `\r\n\x1b[36m~/termgod\x1b[0m $ `);
    } else if (input === '\x7f') {
      emitDemoSessionOutput(sessionId, '\b \b');
    } else {
      emitDemoSessionOutput(sessionId, input);
    }
  },

  // SFTP Operations
  async sftpOpen(hostId: string): Promise<string> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SFTPOpen(hostId);
    if (mode === 'http') {
      const res = await httpJson<{ sftpId: string }>('/api/sftp/open', {
        method: 'POST',
        body: JSON.stringify({ hostId }),
      });
      return res.sftpId;
    }
    return `demo_sftp_${hostId}`;
  },

  async sftpClose(sftpId: string): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SFTPClose(sftpId);
    if (mode === 'http') {
      await httpJson(`/api/sftp/${encodeURIComponent(sftpId)}`, { method: 'DELETE' });
      return;
    }
  },

  async sftpListDir(sftpId: string, remotePath: string): Promise<ListDirResult> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SFTPListDir(sftpId, remotePath);
    if (mode === 'http') {
      return httpJson<ListDirResult>(
        `/api/sftp/${encodeURIComponent(sftpId)}/list?path=${encodeURIComponent(remotePath)}`
      );
    }
    const clean = remotePath && remotePath !== '.' ? remotePath : '/home/ops';
    return {
      path: clean,
      entries: structuredClone(demoState.mockRemoteDirs[clean] ?? []),
    };
  },

  async localListDir(localPath: string): Promise<ListDirResult> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.LocalListDir(localPath);
    if (mode === 'http') {
      return httpJson<ListDirResult>(`/api/local/list?path=${encodeURIComponent(localPath)}`);
    }
    const clean = localPath && localPath !== '.' ? localPath : '~/';
    return {
      path: clean,
      entries: structuredClone(demoState.mockLocalDirs[clean] ?? []),
    };
  },

  async sftpMkdir(sftpId: string, remotePath: string): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SFTPMkdir(sftpId, remotePath);
    if (mode === 'http') {
      await httpJson(`/api/sftp/${encodeURIComponent(sftpId)}/mkdir`, {
        method: 'POST',
        body: JSON.stringify({ path: remotePath }),
      });
      return;
    }
    const idx = remotePath.lastIndexOf('/');
    const parent = idx > 0 ? remotePath.slice(0, idx) : '/home/ops';
    const name = remotePath.slice(idx + 1);
    const list = demoState.mockRemoteDirs[parent] ?? [];
    list.push({
      name,
      path: remotePath,
      isDir: true,
      size: 4096,
      mode: 'drwxr-xr-x',
      modTime: nowIso(),
      isSymlink: false,
    });
    demoState.mockRemoteDirs[parent] = list;
    demoState.mockRemoteDirs[remotePath] = [];
  },

  async sftpRemove(sftpId: string, remotePath: string, isDir: boolean): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SFTPRemove(sftpId, remotePath, isDir);
    if (mode === 'http') {
      await httpJson(`/api/sftp/${encodeURIComponent(sftpId)}/remove`, {
        method: 'POST',
        body: JSON.stringify({ path: remotePath, isDir }),
      });
      return;
    }
    for (const dir of Object.keys(demoState.mockRemoteDirs)) {
      demoState.mockRemoteDirs[dir] = demoState.mockRemoteDirs[dir].filter(
        (e) => e.path !== remotePath
      );
    }
  },

  async sftpRename(sftpId: string, oldPath: string, newPath: string): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SFTPRename(sftpId, oldPath, newPath);
    if (mode === 'http') {
      await httpJson(`/api/sftp/${encodeURIComponent(sftpId)}/rename`, {
        method: 'POST',
        body: JSON.stringify({ oldPath, newPath }),
      });
      return;
    }
    const newName = newPath.split('/').pop() || newPath;
    for (const dir of Object.keys(demoState.mockRemoteDirs)) {
      demoState.mockRemoteDirs[dir] = demoState.mockRemoteDirs[dir].map((e) =>
        e.path === oldPath ? { ...e, name: newName, path: newPath } : e
      );
    }
  },

  async sftpUpload(sftpId: string, localPath: string, remotePath: string): Promise<string> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SFTPUpload(sftpId, localPath, remotePath);
    if (mode === 'http') {
      const res = await httpJson<{ transferId: string }>(
        `/api/sftp/${encodeURIComponent(sftpId)}/upload`,
        { method: 'POST', body: JSON.stringify({ localPath, remotePath }) }
      );
      return res.transferId;
    }
    const transferId = makeId('xfer');
    const fileName = localPath.split(/[\\/]/).pop() || 'upload.bin';
    setTimeout(() => {
      emitLocalEvent<TransferProgress>('sftp:progress', {
        transferId,
        direction: 'upload',
        fileName,
        localPath,
        remotePath,
        transferred: 1024,
        total: 1024,
        done: true,
      });
    }, 250);
    return transferId;
  },

  async sftpDownload(sftpId: string, remotePath: string, localPath: string): Promise<string> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SFTPDownload(sftpId, remotePath, localPath);
    if (mode === 'http') {
      const res = await httpJson<{ transferId: string }>(
        `/api/sftp/${encodeURIComponent(sftpId)}/download`,
        { method: 'POST', body: JSON.stringify({ remotePath, localPath }) }
      );
      return res.transferId;
    }
    const transferId = makeId('xfer');
    const fileName = remotePath.split('/').pop() || 'download.bin';
    setTimeout(() => {
      emitLocalEvent<TransferProgress>('sftp:progress', {
        transferId,
        direction: 'download',
        fileName,
        localPath,
        remotePath,
        transferred: 2048,
        total: 2048,
        done: true,
      });
    }, 250);
    return transferId;
  },

  async sftpReadFile(sftpId: string, remotePath: string): Promise<string> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SFTPReadFile(sftpId, remotePath);
    if (mode === 'http') {
      const res = await httpJson<{ content: string }>(
        `/api/sftp/${encodeURIComponent(sftpId)}/file?path=${encodeURIComponent(remotePath)}`
      );
      return res.content;
    }
    return `# Preview of ${remotePath}\n# Connected via TermGod Demo SFTP\n`;
  },

  async sftpWriteFile(sftpId: string, remotePath: string, content: string): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SFTPWriteFile(sftpId, remotePath, content);
    if (mode === 'http') {
      await httpJson(`/api/sftp/${encodeURIComponent(sftpId)}/file`, {
        method: 'POST',
        body: JSON.stringify({ path: remotePath, content }),
      });
    }
  },

  async previewLocalFile(filePath: string): Promise<FilePreviewResult> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.PreviewLocalFile(filePath);
    if (mode === 'http') {
      return httpJson<FilePreviewResult>('/api/local/preview', {
        method: 'POST',
        body: JSON.stringify({ path: filePath }),
      });
    }
    return buildDemoPreview(filePath, 'local');
  },

  async writeLocalTextFile(filePath: string, content: string): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.WriteLocalTextFile(filePath, content);
    if (mode === 'http') {
      await httpJson('/api/local/write', {
        method: 'POST',
        body: JSON.stringify({ path: filePath, content }),
      });
      return;
    }
    demoTextFiles.set(`local:${filePath}`, content);
  },

  async previewRemoteFile(hostId: string, remotePath: string): Promise<FilePreviewResult> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.PreviewRemoteFile(hostId, remotePath);
    if (mode === 'http') {
      return httpJson<FilePreviewResult>('/api/sftp/preview', {
        method: 'POST',
        body: JSON.stringify({ hostId, path: remotePath }),
      });
    }
    return buildDemoPreview(remotePath, 'remote');
  },

  async getServerMetrics(hostId: string): Promise<ServerMetrics> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.GetServerMetrics(hostId);
    if (mode === 'http') {
      return httpJson<ServerMetrics>('/api/monitor/metrics', {
        method: 'POST',
        body: JSON.stringify({ hostId }),
      });
    }
    const targetId = hostId || '__local__';
    const host = demoState.snapshot.hosts.find((h) => h.id === targetId);
    const t = Date.now() / 1000;
    const cpuPct = Math.round((22 + Math.sin(t * 0.7) * 14 + Math.random() * 6) * 10) / 10;
    const memTotal = 16 * 1024 * 1024 * 1024;
    const memUsed = Math.round(memTotal * (0.48 + Math.sin(t * 0.2) * 0.03));
    return {
      hostId: targetId,
      timestamp: Date.now(),
      hostname: host ? host.label : 'localhost',
      osInfo: host ? `${host.osHint || 'Linux'} 6.8.0-x86_64` : 'Windows 11 Pro (Preview)',
      uptime: '4d 11h 28m',
      cpuPct,
      cpuCores: 8,
      loadAvg: [0.48, 0.41, 0.36],
      memTotalBytes: memTotal,
      memUsedBytes: memUsed,
      memUsedPct: Math.round((memUsed / memTotal) * 1000) / 10,
      swapTotalBytes: 4 * 1024 * 1024 * 1024,
      swapUsedBytes: 256 * 1024 * 1024,
      netRxBytesPerS: Math.round(180 * 1024 + Math.abs(Math.sin(t)) * 420 * 1024),
      netTxBytesPerS: Math.round(64 * 1024 + Math.abs(Math.cos(t * 0.8)) * 180 * 1024),
      disks: [
        {
          mount: host ? '/' : 'C:\\',
          filesystem: host ? '/dev/nvme0n1p2' : 'NTFS',
          totalBytes: 512 * 1024 * 1024 * 1024,
          usedBytes: 214 * 1024 * 1024 * 1024,
          usedPct: 41.8,
        },
      ],
      topProcesses: [
        { pid: 1024, name: 'nginx', cpuPct: 4.2, memPct: 1.8, command: 'nginx: worker process' },
        { pid: 2190, name: 'dockerd', cpuPct: 3.1, memPct: 6.4, command: '/usr/bin/dockerd' },
        { pid: 4412, name: 'node', cpuPct: 2.6, memPct: 4.9, command: 'node server.js' },
      ],
    };
  },

  async batchExecCommand(
    hostIds: string[],
    command: string,
    timeoutSec = 30
  ): Promise<BatchExecResult[]> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.BatchExecCommand(hostIds, command, timeoutSec);
    if (mode === 'http') {
      return httpJson<BatchExecResult[]>('/api/ssh/batch-exec', {
        method: 'POST',
        body: JSON.stringify({ hostIds, command, timeoutSec }),
      });
    }
    return hostIds.map((id) => {
      const h = demoState.snapshot.hosts.find((x) => x.id === id);
      return {
        hostId: id,
        hostLabel: h?.label ?? id,
        address: h?.address ?? 'unknown',
        stdout: `[demo] ${h?.username ?? 'root'}@${h?.address ?? id}: $ ${command}\nok\n`,
        stderr: '',
        exitCode: 0,
        durationMs: 95,
      };
    });
  },

  async saveHostNotes(hostId: string, notes: string): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SaveHostNotes(hostId, notes);
    if (mode === 'http') {
      await httpJson('/api/hosts/notes', {
        method: 'POST',
        body: JSON.stringify({ hostId, notes }),
      });
      return;
    }
    const host = demoState.snapshot.hosts.find((h) => h.id === hostId);
    if (host) {
      host.notes = notes;
      host.updatedAt = nowIso();
      persistDemoState();
    }
  },

  async openTelnetSession(
    address: string,
    port = 23,
    cols = 100,
    rows = 30
  ): Promise<SessionOpenResult> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.OpenTelnetSession(address, port, cols, rows);
    if (mode === 'http') {
      return httpJson<SessionOpenResult>('/api/sessions/telnet', {
        method: 'POST',
        body: JSON.stringify({ address, port, cols, rows }),
      });
    }
    const sessionId = makeId('telnet');
    setTimeout(() => {
      emitDemoSessionOutput(
        sessionId,
        `\x1b[38;2;255;159;10mTermGod Telnet Preview\x1b[0m — ${address}:${port}\r\nlogin: `
      );
    }, 60);
    return { sessionId, title: `telnet://${address}:${port}`, kind: 'telnet' };
  },

  async recordCommandHistory(
    command: string,
    hostId = '',
    hostLabel = ''
  ): Promise<CommandHistoryEntry[]> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.RecordCommandHistory(command, hostId, hostLabel);
    if (mode === 'http') {
      return httpJson<CommandHistoryEntry[]>('/api/history/record', {
        method: 'POST',
        body: JSON.stringify({ command, hostId, hostLabel }),
      });
    }
    const clean = command.trim();
    if (!clean) return demoState.snapshot.commandHistory ?? [];
    const list = [...(demoState.snapshot.commandHistory ?? [])];
    const existing = list.find((e) => e.command === clean);
    const now = nowIso();
    const nextEntry: CommandHistoryEntry = existing
      ? {
          ...existing,
          hostId: hostId || existing.hostId,
          hostLabel: hostLabel || existing.hostLabel,
          executedAt: now,
          count: existing.count + 1,
        }
      : {
          id: makeId('hist'),
          command: clean,
          hostId: hostId || undefined,
          hostLabel: hostLabel || undefined,
          executedAt: now,
          count: 1,
        };
    const next = [nextEntry, ...list.filter((e) => e.command !== clean)].slice(0, 500);
    demoState.snapshot.commandHistory = next;
    persistDemoState();
    return structuredClone(next);
  },

  async clearCommandHistory(): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.ClearCommandHistory();
    if (mode === 'http') {
      await httpJson('/api/history/clear', { method: 'POST' });
      return;
    }
    demoState.snapshot.commandHistory = [];
    persistDemoState();
  },

  async saveTerminalTranscript(defaultName: string, content: string): Promise<string> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.SaveTerminalTranscript(defaultName, content);
    if (mode === 'http') {
      const res = await httpJson<{ path: string }>('/api/transcript/save', {
        method: 'POST',
        body: JSON.stringify({ defaultName, content }),
      });
      return res.path;
    }
    if (typeof document !== 'undefined') {
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = defaultName || `termgod-session-${Date.now()}.log`;
      a.click();
      URL.revokeObjectURL(url);
    }
    return defaultName;
  },

  async cloudSyncTest(cfg: CloudSyncConfig): Promise<CloudSyncStatus> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.CloudSyncTest(cfg);
    if (mode === 'http') {
      return httpJson<CloudSyncStatus>('/api/sync/test', {
        method: 'POST',
        body: JSON.stringify(cfg),
      });
    }
    return { ok: true, message: '演示模式：云同步连接测试成功', lastSyncedAt: nowIso() };
  },

  async cloudSyncPush(cfg: CloudSyncConfig): Promise<CloudSyncStatus> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.CloudSyncPush(cfg);
    if (mode === 'http') {
      return httpJson<CloudSyncStatus>('/api/sync/push', {
        method: 'POST',
        body: JSON.stringify(cfg),
      });
    }
    return {
      ok: true,
      message: '演示模式：已加密推送到云端',
      lastSyncedAt: nowIso(),
      gistId: cfg.gistId || 'demo_gist_01',
      hostCount: demoState.snapshot.hosts.length,
    };
  },

  async cloudSyncPull(cfg: CloudSyncConfig): Promise<CloudSyncStatus> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.CloudSyncPull(cfg);
    if (mode === 'http') {
      return httpJson<CloudSyncStatus>('/api/sync/pull', {
        method: 'POST',
        body: JSON.stringify(cfg),
      });
    }
    return {
      ok: true,
      message: '演示模式：已从云端拉取并解密合并',
      lastSyncedAt: nowIso(),
      gistId: cfg.gistId || 'demo_gist_01',
      hostCount: demoState.snapshot.hosts.length,
    };
  },

  async aiQuery(req: AIRequest): Promise<AIResponse> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.AIQuery(req);
    if (mode === 'http') {
      return httpJson<AIResponse>('/api/ai/query', {
        method: 'POST',
        body: JSON.stringify(req),
      });
    }
    const q = req.prompt.toLowerCase();
    const suggested = q.includes('端口')
      ? 'ss -tulpn'
      : q.includes('磁盘')
        ? 'df -hT'
        : q.includes('docker')
          ? 'docker ps -a && docker logs --tail 100 app'
          : 'uname -a && uptime';
    return {
      content: `这是 TermGod 演示模式的智能建议（请前往「偏好设置 → AI 助手」配置 DeepSeek / OpenAI / 本地 Ollama 模型）。\n\n\`\`\`bash\n${suggested}\n\`\`\``,
      suggestedCommand: suggested,
      explanation: '建议先通过只读探测命令确认运行状态。',
      model: 'demo-assistant',
    };
  },

  async netTCPPing(host: string, port = 22, timeoutMs = 2000): Promise<PingResult> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.NetTCPPing(host, port, timeoutMs);
    if (mode === 'http') {
      return httpJson<PingResult>('/api/net/ping', {
        method: 'POST',
        body: JSON.stringify({ host, port, timeoutMs }),
      });
    }
    return {
      host,
      port,
      reachable: true,
      rttMs: Math.round((8 + Math.random() * 14) * 10) / 10,
      timestamp: Date.now(),
    };
  },

  async netPortScan(host: string, portsSpec: string, timeoutMs = 800): Promise<PortScanResult[]> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.NetPortScan(host, portsSpec, timeoutMs);
    if (mode === 'http') {
      return httpJson<PortScanResult[]>('/api/net/portscan', {
        method: 'POST',
        body: JSON.stringify({ host, portsSpec, timeoutMs }),
      });
    }
    return [
      { port: 22, open: true, service: 'SSH', rttMs: 4.2 },
      { port: 80, open: true, service: 'HTTP', rttMs: 5.8 },
      { port: 443, open: true, service: 'HTTPS', rttMs: 6.1 },
      { port: 3306, open: false, service: 'MySQL', rttMs: 0 },
    ];
  },

  async netDNSLookup(host: string): Promise<DNSLookupResult> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.NetDNSLookup(host);
    if (mode === 'http') {
      return httpJson<DNSLookupResult>('/api/net/dns', {
        method: 'POST',
        body: JSON.stringify({ host }),
      });
    }
    return {
      host,
      a: ['93.184.216.34'],
      aaaa: ['2606:2800:220:1:248:1893:25c8:1946'],
      cname: '',
      mx: [`mail.${host}`],
      txt: ['v=spf1 ~all'],
      ns: [`ns1.${host}`],
      durationMs: 18,
    };
  },

  async netLocalInterfaces(): Promise<LocalNetworkInterface[]> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.NetLocalInterfaces();
    if (mode === 'http') {
      return httpJson<LocalNetworkInterface[]>('/api/net/interfaces');
    }
    return [
      {
        name: 'Ethernet0',
        mac: '00:15:5D:01:23:45',
        ipv4: ['192.168.1.100/24'],
        ipv6: ['fe80::1/64'],
        isUp: true,
      },
      {
        name: 'Loopback',
        mac: '',
        ipv4: ['127.0.0.1/8'],
        ipv6: ['::1/128'],
        isUp: true,
      },
    ];
  },

  async pickLocalFiles(): Promise<string[]> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.PickLocalFiles();
    return [];
  },

  async pickLocalDirectory(): Promise<string> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.PickLocalDirectory();
    return '~/Downloads';
  },

  async getAppVersionInfo(): Promise<AppVersionInfo> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.GetAppVersionInfo();
    if (mode === 'http') return httpJson<AppVersionInfo>('/api/update/version');
    return {
      version: '0.1.0',
      platform: cachedPlatform,
      arch: 'amd64',
      installKind: 'dev',
      repoUrl: 'https://github.com/wutianxiang991216/TermGod',
    };
  },

  async checkForUpdates(force = false): Promise<UpdateCheckResult> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.CheckForUpdates(force);
    if (mode === 'http') {
      return httpJson<UpdateCheckResult>('/api/update/check', {
        method: 'POST',
        body: JSON.stringify({ force }),
      });
    }
    const assets: ReleaseAssetInfo[] = [];
    return {
      currentVersion: '0.1.0',
      latestVersion: '0.1.0',
      tagName: 'v0.1.0',
      hasUpdate: false,
      releaseName: 'TermGod v0.1.0',
      releaseNotes: '',
      releaseUrl: 'https://github.com/wutianxiang991216/TermGod/releases',
      platform: cachedPlatform,
      arch: 'amd64',
      installKind: 'dev',
      assets,
      checkedAt: nowIso(),
      source: 'demo',
    };
  },

  async getUpdateStatus(): Promise<UpdateProgressStatus> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.GetUpdateStatus();
    if (mode === 'http') return httpJson<UpdateProgressStatus>('/api/update/status');
    return { phase: 'idle' };
  },

  async startUpdateDownload(
    downloadUrl: string,
    fileName: string,
    version: string,
    checksumsUrl = ''
  ): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') {
      return wailsApp()!.StartUpdateDownload(downloadUrl, fileName, version, checksumsUrl);
    }
    if (mode === 'http') {
      await httpJson('/api/update/download', {
        method: 'POST',
        body: JSON.stringify({ downloadUrl, fileName, version, checksumsUrl }),
      });
      return;
    }
    throw new Error('演示模式不支持应用内下载，请点击「浏览器下载」前往 GitHub Releases。');
  },

  async cancelUpdateDownload(): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.CancelUpdateDownload();
    if (mode === 'http') {
      await httpJson('/api/update/cancel', { method: 'POST' });
    }
  },

  async installDownloadedUpdate(): Promise<void> {
    const mode = await resolveMode();
    if (mode === 'wails') return wailsApp()!.InstallDownloadedUpdate();
    if (mode === 'http') {
      await httpJson('/api/update/install', { method: 'POST' });
      return;
    }
    throw new Error('演示模式不支持启动本地安装包。');
  },

  async openExternalUrl(rawUrl: string): Promise<void> {
    const url = rawUrl.trim();
    if (!/^https?:\/\//i.test(url)) return;
    const mode = await resolveMode();
    if (mode === 'wails') {
      const fn = wailsApp()?.OpenExternalURL;
      if (fn) {
        await fn(url);
        return;
      }
      window.runtime?.BrowserOpenURL?.(url);
      return;
    }
    if (mode === 'http') {
      try {
        await httpJson('/api/system/open-url', {
          method: 'POST',
          body: JSON.stringify({ url, rawUrl: url }),
        });
        return;
      } catch {
        // fallback to window.open below
      }
    }
    if (typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  },
};

const demoTextFiles = new Map<string, string>();

function buildDemoPreview(filePath: string, source: 'local' | 'remote'): FilePreviewResult {
  const name = filePath.split(/[\\/]/).pop() || filePath;
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')).toLowerCase() : '';
  const stored = demoTextFiles.get(`${source}:${filePath}`);
  const now = nowIso();

  if (ext === '.md' || ext === '.markdown') {
    const content =
      stored ??
      `# ${name}\n\n这是一个 **TermGod 演示模式** Markdown 预览。\n\n- 支持标题、列表、代码块、引用与表格\n- 按 \`Ctrl+S\` 可保存本地或远程文本文件\n\n\`\`\`bash\nssh ops@bastion.acme.internal\n\`\`\`\n`;
    return {
      path: filePath,
      name,
      size: content.length,
      mode: '-rw-r--r--',
      modTime: now,
      mimeType: 'text/markdown',
      kind: 'markdown',
      language: 'markdown',
      content,
      lineCount: content.split('\n').length,
      truncated: false,
      editable: true,
    };
  }

  if (ext === '.json') {
    const content =
      stored ??
      JSON.stringify({ app: 'TermGod', source, path: filePath, ok: true }, null, 2);
    return {
      path: filePath,
      name,
      size: content.length,
      mode: '-rw-r--r--',
      modTime: now,
      mimeType: 'application/json',
      kind: 'json',
      language: 'json',
      content,
      lineCount: content.split('\n').length,
      truncated: false,
      editable: true,
    };
  }

  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp' || ext === '.svg') {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180"><rect width="320" height="180" rx="16" fill="#1d1d1f"/><path d="M52 60l32 30-32 30" fill="none" stroke="#0a84ff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/><path d="M104 120h48" fill="none" stroke="#f5f5f7" stroke-width="10" stroke-linecap="round"/><text x="174" y="96" fill="#f5f5f7" font-family="sans-serif" font-size="18">TermGod</text></svg>`;
    const base64 = typeof btoa === 'function' ? btoa(svg) : '';
    return {
      path: filePath,
      name,
      size: svg.length,
      mode: '-rw-r--r--',
      modTime: now,
      mimeType: 'image/svg+xml',
      kind: 'image',
      language: ext === '.svg' ? 'xml' : '',
      content: ext === '.svg' ? stored ?? svg : undefined,
      base64Data: base64,
      lineCount: 0,
      truncated: false,
      editable: ext === '.svg',
    };
  }

  if (ext === '.bin' || ext === '.exe' || ext === '.gz' || ext === '.zip' || ext === '.tar') {
    const hexPreview =
      '00000000  7f 45 4c 46 02 01 01 00  00 00 00 00 00 00 00 00  |.ELF............|\n' +
      '00000010  03 00 3e 00 01 00 00 00  50 10 00 00 00 00 00 00  |..>.....P.......|\n';
    return {
      path: filePath,
      name,
      size: 4096,
      mode: '-rwxr-xr-x',
      modTime: now,
      mimeType: 'application/octet-stream',
      kind: 'binary',
      language: '',
      hexPreview,
      lineCount: 0,
      truncated: false,
      editable: false,
    };
  }

  const content =
    stored ??
    `# ${name} (${source})\n# Path: ${filePath}\nserver {\n  listen 443 ssl http2;\n  server_name api.termgod.local;\n}\n`;
  return {
    path: filePath,
    name,
    size: content.length,
    mode: '-rw-r--r--',
    modTime: now,
    mimeType: 'text/plain',
    kind: ext === '.txt' || ext === '.log' ? 'text' : 'code',
    language: ext.replace('.', '') || 'plaintext',
    content,
    lineCount: content.split('\n').length,
    truncated: false,
    editable: true,
  };
}
