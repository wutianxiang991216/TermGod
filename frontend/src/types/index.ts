export type AuthType = 'password' | 'key' | 'agent';
export type KeyType = 'ed25519' | 'rsa' | 'ecdsa' | 'other';
export type PortForwardType = 'local' | 'remote' | 'dynamic';
export type AppearanceMode = 'system' | 'light' | 'dark';
export type AccentColorName =
  | 'blue'
  | 'purple'
  | 'pink'
  | 'orange'
  | 'green'
  | 'teal'
  | 'graphite';
export type TerminalThemeName =
  | 'apple-dark'
  | 'apple-light'
  | 'one-dark'
  | 'catppuccin'
  | 'tokyo-night'
  | 'solarized-dark';
export type CursorStyle = 'bar' | 'block' | 'underline';
export type LayoutMode = 'unified' | 'classic';
export type PlatformOS = 'darwin' | 'windows' | 'linux';
export type ShellKind =
  | 'pwsh'
  | 'powershell'
  | 'cmd'
  | 'wsl'
  | 'gitbash'
  | 'zsh'
  | 'bash'
  | 'fish'
  | 'sh';

export interface ShellOption {
  id: string;
  name: string;
  path: string;
  kind: ShellKind;
}

export type HostProtocol = 'ssh' | 'telnet';

export interface Host {
  id: string;
  label: string;
  address: string;
  port: number;
  username: string;
  protocol?: HostProtocol;
  autoReconnect?: boolean;
  authType: AuthType;
  password?: string;
  keyId?: string;
  jumpHostId?: string;
  groupId?: string;
  tags: string[];
  color?: string;
  osHint?: string;
  startupCommand?: string;
  themeOverride?: string;
  keepAliveSec?: number;
  notes?: string;
  favorite?: boolean;
  lastConnectedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HostGroup {
  id: string;
  name: string;
  color: string;
  icon?: string;
  parentId?: string;
  createdAt: string;
}

export interface SSHKey {
  id: string;
  name: string;
  keyType: KeyType;
  publicKey: string;
  privateKey: string;
  passphrase?: string;
  fingerprint: string;
  createdAt: string;
}

export interface Snippet {
  id: string;
  name: string;
  command: string;
  group: string;
  description?: string;
  autoExecute: boolean;
  createdAt: string;
}

export interface PortForward {
  id: string;
  name: string;
  type: PortForwardType;
  hostId: string;
  bindAddress: string;
  bindPort: number;
  targetAddress?: string;
  targetPort?: number;
  active?: boolean;
  connections?: number;
  error?: string;
}

export interface PortForwardStatus {
  id: string;
  active: boolean;
  connections: number;
  error?: string;
}

export interface KnownHost {
  id: string;
  hostPort: string;
  keyType: string;
  fingerprint: string;
  addedAt: string;
}

export interface HighlightRule {
  id: string;
  name: string;
  pattern: string;
  color: string;
  bold: boolean;
  enabled: boolean;
}

export type AIProvider = 'deepseek' | 'openai' | 'ollama' | 'custom';

export interface AIConfig {
  provider: AIProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt?: string;
}

export type CloudSyncProvider = 'webdav' | 'github_gist' | 'gitee_gist';

export interface CloudSyncConfig {
  enabled: boolean;
  provider: CloudSyncProvider;
  endpoint?: string;
  token?: string;
  username?: string;
  gistId?: string;
  syncPassphrase?: string;
  lastSyncedAt?: string;
  lastError?: string;
}

export interface CloudSyncStatus {
  ok: boolean;
  message: string;
  lastSyncedAt?: string;
  gistId?: string;
  hostCount?: number;
}

export interface CommandHistoryEntry {
  id: string;
  command: string;
  hostId?: string;
  hostLabel?: string;
  executedAt: string;
  count: number;
}

export interface AIMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AIRequest {
  prompt: string;
  terminalContext?: string;
  mode: 'generate' | 'diagnose' | 'chat';
  history?: AIMessage[];
}

export interface AIResponse {
  content: string;
  suggestedCommand?: string;
  explanation?: string;
  model: string;
}

export interface PingResult {
  host: string;
  port: number;
  reachable: boolean;
  rttMs: number;
  error?: string;
  timestamp: number;
}

export interface PortScanResult {
  port: number;
  open: boolean;
  service: string;
  rttMs: number;
}

export interface DNSLookupResult {
  host: string;
  a: string[];
  aaaa: string[];
  cname: string;
  mx: string[];
  txt: string[];
  ns: string[];
  durationMs: number;
}

export interface LocalNetworkInterface {
  name: string;
  mac: string;
  ipv4: string[];
  ipv6: string[];
  isUp: boolean;
}

export interface AppSettings {
  appearance: AppearanceMode;
  accentColor: AccentColorName;
  terminalTheme: TerminalThemeName;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  cursorStyle: CursorStyle;
  cursorBlink: boolean;
  vibrancy: boolean;
  scrollback: number;
  defaultShell: string;
  uiFontFamily?: string;
  uiFontSize?: number;
  layoutMode?: LayoutMode;
  highlightEnabled?: boolean;
  highlightRules?: HighlightRule[];
  aiConfig?: AIConfig;
  cloudSync?: CloudSyncConfig;
}

export interface VaultState {
  locked: boolean;
  hasMasterPassword: boolean;
  vaultPath: string;
}

export interface VaultSnapshot {
  hosts: Host[];
  groups: HostGroup[];
  keys: SSHKey[];
  snippets: Snippet[];
  portForwards: PortForward[];
  knownHosts: KnownHost[];
  settings: AppSettings;
  commandHistory?: CommandHistoryEntry[];
}

export interface StreamEndpoint {
  wsUrl: string;
  token: string;
  platform: PlatformOS;
}

export interface HostKeyChallenge {
  challengeId: string;
  hostPort: string;
  keyType: string;
  fingerprint: string;
  status: 'unknown' | 'mismatch';
  previousFingerprint?: string;
}

export interface SessionOpenResult {
  sessionId: string;
  title: string;
  kind: 'ssh' | 'local' | 'telnet';
  hostId?: string;
  hostKeyPrompt?: HostKeyChallenge;
}

export interface SFTPEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  mode: string;
  modTime: string;
  isSymlink: boolean;
}

export interface ListDirResult {
  path: string;
  entries: SFTPEntry[];
}

export interface TransferProgress {
  transferId: string;
  direction: 'upload' | 'download';
  fileName: string;
  localPath: string;
  remotePath: string;
  transferred: number;
  total: number;
  done: boolean;
  error?: string;
}

export type PaneStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

export interface PaneLeaf {
  type: 'leaf';
  paneId: string;
  sessionId: string;
  title: string;
  kind: 'ssh' | 'local' | 'telnet';
  hostId?: string;
  status: PaneStatus;
  errorMessage?: string;
}

export interface PaneSplit {
  type: 'split';
  id: string;
  direction: 'horizontal' | 'vertical';
  ratio: number;
  first: PaneNode;
  second: PaneNode;
}

export type PaneNode = PaneLeaf | PaneSplit;

export interface PreviewTarget {
  source: 'local' | 'remote';
  hostId?: string;
  path: string;
  name: string;
}

export type FilePreviewKind =
  | 'text'
  | 'code'
  | 'markdown'
  | 'json'
  | 'image'
  | 'pdf'
  | 'binary';

export interface FilePreviewResult {
  path: string;
  name: string;
  size: number;
  mode: string;
  modTime: string;
  mimeType: string;
  kind: FilePreviewKind;
  language: string;
  content?: string;
  base64Data?: string;
  hexPreview?: string;
  lineCount: number;
  truncated: boolean;
  editable: boolean;
}

export interface WorkspaceTab {
  id: string;
  title: string;
  kind: 'terminal' | 'sftp' | 'preview';
  hostId?: string;
  rootPane?: PaneNode;
  activePaneId?: string;
  broadcastEnabled?: boolean;
  previewTarget?: PreviewTarget;
}

export interface DiskUsage {
  mount: string;
  filesystem: string;
  totalBytes: number;
  usedBytes: number;
  usedPct: number;
}

export interface ProcessInfo {
  pid: number;
  name: string;
  cpuPct: number;
  memPct: number;
  command: string;
}

export interface ServerMetrics {
  hostId: string;
  timestamp: number;
  hostname: string;
  osInfo: string;
  uptime: string;
  cpuPct: number;
  cpuCores: number;
  loadAvg: [number, number, number];
  memTotalBytes: number;
  memUsedBytes: number;
  memUsedPct: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  netRxBytesPerS: number;
  netTxBytesPerS: number;
  disks: DiskUsage[];
  topProcesses: ProcessInfo[];
}

export interface BatchExecResult {
  hostId: string;
  hostLabel: string;
  address: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  error?: string;
}

export type SidebarSection =
  | 'hosts'
  | 'sftp'
  | 'batch'
  | 'nettools'
  | 'keychain'
  | 'tunnels'
  | 'snippets'
  | 'known-hosts';

export type ActiveSection = SidebarSection;

export type InspectorTarget =
  | { type: 'host'; id?: string; isNew?: boolean }
  | { type: 'group'; id?: string; isNew?: boolean }
  | { type: 'key'; id?: string; isNew?: boolean }
  | { type: 'snippet'; id?: string; isNew?: boolean }
  | { type: 'tunnel'; id?: string; isNew?: boolean };

export interface ToastItem {
  id: string;
  title: string;
  message?: string;
  variant: 'info' | 'success' | 'warning' | 'error';
  durationMs?: number;
}

export interface ContextMenuItem {
  id: string;
  label: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
  onSelect: () => void;
}

export interface ContextMenuState {
  x: number;
  y: number;
  items: ContextMenuItem[];
}

export interface ReleaseAssetInfo {
  name: string;
  downloadUrl: string;
  size: number;
  label: string;
  recommended?: boolean;
}

export interface AppVersionInfo {
  version: string;
  platform: string;
  arch: string;
  installKind: string;
  repoUrl: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  hasUpdate: boolean;
  releaseName: string;
  releaseNotes: string;
  releaseUrl: string;
  publishedAt?: string;
  platform: string;
  arch: string;
  installKind: string;
  recommendedAsset?: ReleaseAssetInfo;
  checksumsUrl?: string;
  assets: ReleaseAssetInfo[];
  checkedAt: string;
  source: string;
  cached?: boolean;
}

export interface UpdateProgressStatus {
  phase: 'idle' | 'checking' | 'downloading' | 'downloaded' | 'error';
  version?: string;
  percent?: number;
  transferred?: number;
  total?: number;
  bytesPerSecond?: number;
  downloadedPath?: string;
  message?: string;
}
