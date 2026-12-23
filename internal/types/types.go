package types

// Host represents a saved SSH host entry in the TermGod vault.
type Host struct {
	ID              string   `json:"id"`
	Label           string   `json:"label"`
	Address         string   `json:"address"`
	Port            int      `json:"port"`
	Username        string   `json:"username"`
	Protocol        string   `json:"protocol,omitempty"` // "ssh" | "telnet"
	AuthType        string   `json:"authType"` // "password" | "key" | "agent"
	Password        string   `json:"password,omitempty"`
	KeyID           string   `json:"keyId,omitempty"`
	JumpHostID      string   `json:"jumpHostId,omitempty"`
	GroupID         string   `json:"groupId,omitempty"`
	Tags            []string `json:"tags"`
	Color           string   `json:"color,omitempty"`
	OSHint          string   `json:"osHint,omitempty"`
	StartupCommand  string   `json:"startupCommand,omitempty"`
	ThemeOverride   string   `json:"themeOverride,omitempty"`
	KeepAliveSec    int      `json:"keepAliveSec,omitempty"`
	AutoReconnect   bool     `json:"autoReconnect,omitempty"`
	Notes           string   `json:"notes,omitempty"`
	Favorite        bool     `json:"favorite,omitempty"`
	LastConnectedAt string   `json:"lastConnectedAt,omitempty"`
	CreatedAt       string   `json:"createdAt"`
	UpdatedAt       string   `json:"updatedAt"`
}

// HostGroup organizes hosts hierarchically in the sidebar and vault views.
type HostGroup struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Color     string `json:"color"`
	Icon      string `json:"icon,omitempty"`
	ParentID  string `json:"parentId,omitempty"`
	CreatedAt string `json:"createdAt"`
}

// SSHKey stores an SSH key pair inside the encrypted vault.
type SSHKey struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	KeyType     string `json:"keyType"` // "ed25519" | "rsa" | "ecdsa" | "other"
	PublicKey   string `json:"publicKey"`
	PrivateKey  string `json:"privateKey"`
	Passphrase  string `json:"passphrase,omitempty"`
	Fingerprint string `json:"fingerprint"`
	CreatedAt   string `json:"createdAt"`
}

// Snippet represents a reusable command snippet.
type Snippet struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Command     string `json:"command"`
	Group       string `json:"group"`
	Description string `json:"description,omitempty"`
	AutoExecute bool   `json:"autoExecute"`
	CreatedAt   string `json:"createdAt"`
}

// PortForward defines a local, remote, or dynamic (SOCKS5) SSH tunnel configuration.
type PortForward struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Type          string `json:"type"` // "local" | "remote" | "dynamic"
	HostID        string `json:"hostId"`
	BindAddress   string `json:"bindAddress"`
	BindPort      int    `json:"bindPort"`
	TargetAddress string `json:"targetAddress,omitempty"`
	TargetPort    int    `json:"targetPort,omitempty"`
	Active        bool   `json:"active,omitempty"`
	Connections   int    `json:"connections,omitempty"`
	Error         string `json:"error,omitempty"`
}

// PortForwardStatus represents live runtime state for a port forward rule.
type PortForwardStatus struct {
	ID          string `json:"id"`
	Active      bool   `json:"active"`
	Connections int    `json:"connections"`
	Error       string `json:"error,omitempty"`
}

// KnownHost stores a trusted SSH host key fingerprint for TOFU verification.
type KnownHost struct {
	ID          string `json:"id"`
	HostPort    string `json:"hostPort"`
	KeyType     string `json:"keyType"`
	Fingerprint string `json:"fingerprint"`
	AddedAt     string `json:"addedAt"`
}

// HighlightRule defines a WindTerm-style real-time terminal keyword highlighting rule.
type HighlightRule struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Pattern string `json:"pattern"`
	Color   string `json:"color"`
	Bold    bool   `json:"bold"`
	Enabled bool   `json:"enabled"`
}

// AIConfig configures the OpenAI-compatible AI terminal assistant.
type AIConfig struct {
	Provider     string `json:"provider"` // "deepseek" | "openai" | "ollama" | "custom"
	BaseURL      string `json:"baseUrl"`
	APIKey       string `json:"apiKey"`
	Model        string `json:"model"`
	SystemPrompt string `json:"systemPrompt"`
}

// CloudSyncConfig configures end-to-end encrypted vault sync via WebDAV, GitHub Gist, or Gitee Gist.
type CloudSyncConfig struct {
	Enabled        bool   `json:"enabled"`
	Provider       string `json:"provider"` // "github_gist" | "gitee_gist" | "webdav"
	Endpoint       string `json:"endpoint"`
	Token          string `json:"token"`
	Username       string `json:"username"`
	GistID         string `json:"gistId"`
	SyncPassphrase string `json:"syncPassphrase"`
	LastSyncedAt   string `json:"lastSyncedAt"`
	LastError      string `json:"lastError"`
}

// CloudSyncStatus describes the result of a cloud sync test, push, or pull operation.
type CloudSyncStatus struct {
	OK           bool   `json:"ok"`
	Message      string `json:"message"`
	LastSyncedAt string `json:"lastSyncedAt"`
	GistID       string `json:"gistId"`
	HostCount    int    `json:"hostCount"`
}

// CommandHistoryEntry tracks executed terminal commands for smart auto-complete and reuse.
type CommandHistoryEntry struct {
	ID         string `json:"id"`
	Command    string `json:"command"`
	HostID     string `json:"hostId"`
	HostLabel  string `json:"hostLabel"`
	ExecutedAt string `json:"executedAt"`
	Count      int    `json:"count"`
}

// AppSettings stores appearance, terminal, highlighting, AI, cloud sync, and general preferences.
type AppSettings struct {
	Appearance       string          `json:"appearance"`    // "system" | "light" | "dark"
	AccentColor      string          `json:"accentColor"`   // "blue" | "purple" | "pink" | "orange" | "green" | "teal" | "graphite"
	TerminalTheme    string          `json:"terminalTheme"` // "apple-dark" | "apple-light" | "one-dark" | "catppuccin" | "tokyo-night" | "solarized-dark"
	FontFamily       string          `json:"fontFamily"`
	FontSize         int             `json:"fontSize"`
	LineHeight       float64         `json:"lineHeight"`
	CursorStyle      string          `json:"cursorStyle"` // "bar" | "block" | "underline"
	CursorBlink      bool            `json:"cursorBlink"`
	Vibrancy         bool            `json:"vibrancy"`
	Scrollback       int             `json:"scrollback"`
	DefaultShell     string          `json:"defaultShell"`
	UIFontFamily     string          `json:"uiFontFamily,omitempty"`
	UIFontSize       int             `json:"uiFontSize,omitempty"`
	LayoutMode       string          `json:"layoutMode,omitempty"`
	HighlightEnabled bool            `json:"highlightEnabled"`
	HighlightRules   []HighlightRule `json:"highlightRules,omitempty"`
	AIConfig         AIConfig        `json:"aiConfig"`
	CloudSync        CloudSyncConfig `json:"cloudSync"`
}

// VaultState describes the lock status and persistence path of the local vault.
type VaultState struct {
	Locked            bool   `json:"locked"`
	HasMasterPassword bool   `json:"hasMasterPassword"`
	VaultPath         string `json:"vaultPath"`
}

// VaultSnapshot contains the complete decrypted vault state passed to the UI.
type VaultSnapshot struct {
	Hosts          []Host                `json:"hosts"`
	Groups         []HostGroup           `json:"groups"`
	Keys           []SSHKey              `json:"keys"`
	Snippets       []Snippet             `json:"snippets"`
	PortForwards   []PortForward         `json:"portForwards"`
	KnownHosts     []KnownHost           `json:"knownHosts"`
	CommandHistory []CommandHistoryEntry `json:"commandHistory,omitempty"`
	Settings       AppSettings           `json:"settings"`
}

// StreamEndpoint provides the authenticated localhost WebSocket endpoint for terminal streaming.
type StreamEndpoint struct {
	WsURL    string `json:"wsUrl"`
	Token    string `json:"token"`
	Platform string `json:"platform"` // "darwin" | "windows" | "linux"
}

// ShellOption describes an available local shell detected on the host OS.
type ShellOption struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Path string `json:"path"`
	Kind string `json:"kind"` // "pwsh" | "powershell" | "cmd" | "wsl" | "gitbash" | "zsh" | "bash" | "fish" | "sh"
}

// HostKeyChallenge notifies the UI when an SSH host key requires user verification.
type HostKeyChallenge struct {
	ChallengeID         string `json:"challengeId"`
	HostPort            string `json:"hostPort"`
	KeyType             string `json:"keyType"`
	Fingerprint         string `json:"fingerprint"`
	Status              string `json:"status"` // "unknown" | "mismatch"
	PreviousFingerprint string `json:"previousFingerprint,omitempty"`
}

// SessionOpenResult is returned when opening an SSH or local terminal session.
type SessionOpenResult struct {
	SessionID     string            `json:"sessionId"`
	Title         string            `json:"title"`
	Kind          string            `json:"kind"` // "ssh" | "local"
	HostID        string            `json:"hostId,omitempty"`
	HostKeyPrompt *HostKeyChallenge `json:"hostKeyPrompt,omitempty"`
}

// SFTPEntry describes a single file or directory item in an SFTP or local directory listing.
type SFTPEntry struct {
	Name      string `json:"name"`
	Path      string `json:"path"`
	IsDir     bool   `json:"isDir"`
	Size      int64  `json:"size"`
	Mode      string `json:"mode"`
	ModTime   string `json:"modTime"`
	IsSymlink bool   `json:"isSymlink"`
}

// ListDirResult contains the resolved directory path and its entries.
type ListDirResult struct {
	Path    string      `json:"path"`
	Entries []SFTPEntry `json:"entries"`
}

// TransferProgress reports real-time SFTP upload/download progress.
type TransferProgress struct {
	TransferID  string `json:"transferId"`
	Direction   string `json:"direction"` // "upload" | "download"
	FileName    string `json:"fileName"`
	LocalPath   string `json:"localPath"`
	RemotePath  string `json:"remotePath"`
	Transferred int64  `json:"transferred"`
	Total       int64  `json:"total"`
	Done        bool   `json:"done"`
	Error       string `json:"error,omitempty"`
}

// FilePreviewResult describes a local or remote file preview payload across text, code, markdown, json, image, pdf, and binary hex modes.
type FilePreviewResult struct {
	Path       string `json:"path"`
	Name       string `json:"name"`
	Size       int64  `json:"size"`
	Mode       string `json:"mode"`
	ModTime    string `json:"modTime"`
	MimeType   string `json:"mimeType"`
	Kind       string `json:"kind"` // "text" | "code" | "markdown" | "json" | "image" | "pdf" | "binary"
	Language   string `json:"language"`
	Content    string `json:"content,omitempty"`
	Base64Data string `json:"base64Data,omitempty"`
	HexPreview string `json:"hexPreview,omitempty"`
	LineCount  int    `json:"lineCount"`
	Truncated  bool   `json:"truncated"`
	Editable   bool   `json:"editable"`
}

// DiskUsage describes capacity and utilization for a local or remote filesystem mount.
type DiskUsage struct {
	Mount      string  `json:"mount"`
	Filesystem string  `json:"filesystem"`
	TotalBytes uint64  `json:"totalBytes"`
	UsedBytes  uint64  `json:"usedBytes"`
	UsedPct    float64 `json:"usedPct"`
}

// ProcessInfo represents a top CPU/memory process entry in ServerMetrics.
type ProcessInfo struct {
	PID     int     `json:"pid"`
	Name    string  `json:"name"`
	CPUPct  float64 `json:"cpuPct"`
	MemPct  float64 `json:"memPct"`
	Command string  `json:"command"`
}

// ServerMetrics holds agentless real-time CPU, memory, network, disk, and process metrics.
type ServerMetrics struct {
	HostID         string        `json:"hostId"`
	Timestamp      int64         `json:"timestamp"`
	Hostname       string        `json:"hostname"`
	OSInfo         string        `json:"osInfo"`
	Uptime         string        `json:"uptime"`
	CPUPct         float64       `json:"cpuPct"`
	CPUCores       int           `json:"cpuCores"`
	LoadAvg        [3]float64    `json:"loadAvg"`
	MemTotalBytes  uint64        `json:"memTotalBytes"`
	MemUsedBytes   uint64        `json:"memUsedBytes"`
	MemUsedPct     float64       `json:"memUsedPct"`
	SwapTotalBytes uint64        `json:"swapTotalBytes"`
	SwapUsedBytes  uint64        `json:"swapUsedBytes"`
	NetRxBytesPerS float64       `json:"netRxBytesPerS"`
	NetTxBytesPerS float64       `json:"netTxBytesPerS"`
	Disks          []DiskUsage   `json:"disks"`
	TopProcesses   []ProcessInfo `json:"topProcesses"`
}

// BatchExecResult captures the outcome of executing a command on one host in a concurrent batch.
type BatchExecResult struct {
	HostID     string `json:"hostId"`
	HostLabel  string `json:"hostLabel"`
	Address    string `json:"address"`
	Stdout     string `json:"stdout"`
	Stderr     string `json:"stderr"`
	ExitCode   int    `json:"exitCode"`
	DurationMs int64  `json:"durationMs"`
	Error      string `json:"error,omitempty"`
}

// AIMessage represents a single turn in an AI conversation history.
type AIMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

// AIRequest contains the prompt, terminal context, mode, and chat history sent to the AI assistant.
type AIRequest struct {
	Prompt          string      `json:"prompt"`
	TerminalContext string      `json:"terminalContext"`
	Mode            string      `json:"mode"` // "generate" | "diagnose" | "chat"
	History         []AIMessage `json:"history"`
}

// AIResponse holds the AI assistant's reply and extracted shell command suggestion.
type AIResponse struct {
	Content          string `json:"content"`
	SuggestedCommand string `json:"suggestedCommand"`
	Explanation      string `json:"explanation"`
	Model            string `json:"model"`
}

// PingResult reports the outcome of a single TCP latency probe.
type PingResult struct {
	Host      string  `json:"host"`
	Port      int     `json:"port"`
	Reachable bool    `json:"reachable"`
	RTTMs     float64 `json:"rttMs"`
	Error     string  `json:"error"`
	Timestamp int64   `json:"timestamp"`
}

// PortScanResult reports whether a TCP port is open, its guessed service, and connect latency.
type PortScanResult struct {
	Port    int     `json:"port"`
	Open    bool    `json:"open"`
	Service string  `json:"service"`
	RTTMs   float64 `json:"rttMs"`
}

// DNSLookupResult holds resolved DNS records for a hostname.
type DNSLookupResult struct {
	Host       string   `json:"host"`
	A          []string `json:"a"`
	AAAA       []string `json:"aaaa"`
	CNAME      string   `json:"cname"`
	MX         []string `json:"mx"`
	TXT        []string `json:"txt"`
	NS         []string `json:"ns"`
	DurationMs int64    `json:"durationMs"`
}

// LocalNetworkInterface describes a local host network adapter.
type LocalNetworkInterface struct {
	Name string   `json:"name"`
	MAC  string   `json:"mac"`
	IPv4 []string `json:"ipv4"`
	IPv6 []string `json:"ipv6"`
	IsUp bool     `json:"isUp"`
}

// DefaultHighlightRules returns the default WindTerm-style terminal keyword highlight rules.
func DefaultHighlightRules() []HighlightRule {
	return []HighlightRule{
		{
			ID:      "hl_error",
			Name:    "错误 / 严重",
			Pattern: `\b(ERROR|FATAL|FAIL|FAILED|EXCEPTION|PANIC|CRITICAL)\b`,
			Color:   "#FF453A",
			Bold:    true,
			Enabled: true,
		},
		{
			ID:      "hl_warn",
			Name:    "警告",
			Pattern: `\b(WARN|WARNING|DEPRECATED|RETRY|TIMEOUT)\b`,
			Color:   "#FF9F0A",
			Bold:    true,
			Enabled: true,
		},
		{
			ID:      "hl_success",
			Name:    "成功 / 通过",
			Pattern: `\b(SUCCESS|OK|PASS|PASSED|READY|ACTIVE|RUNNING)\b`,
			Color:   "#30D158",
			Bold:    true,
			Enabled: true,
		},
		{
			ID:      "hl_ipv4",
			Name:    "IPv4 地址",
			Pattern: `\b(?:\d{1,3}\.){3}\d{1,3}\b`,
			Color:   "#40CBE0",
			Bold:    false,
			Enabled: true,
		},
		{
			ID:      "hl_url",
			Name:    "HTTP URL",
			Pattern: `https?://[^\s'\"\>\)]+`,
			Color:   "#0A84FF",
			Bold:    false,
			Enabled: true,
		},
	}
}

// DefaultAppSettings returns the default application and terminal settings.
func DefaultAppSettings() AppSettings {
	return AppSettings{
		Appearance:       "light",
		AccentColor:      "blue",
		TerminalTheme:    "apple-dark",
		FontFamily:       "SF Mono, JetBrains Mono, Menlo, Consolas, monospace",
		FontSize:         13,
		LineHeight:       1.35,
		CursorStyle:      "bar",
		CursorBlink:      true,
		Vibrancy:         true,
		Scrollback:       10000,
		DefaultShell:     "",
		UIFontFamily:     "\"Microsoft YaHei UI\", \"PingFang SC\", \"Segoe UI Variable Text\", -apple-system, BlinkMacSystemFont, sans-serif",
		UIFontSize:       13,
		LayoutMode:       "unified",
		HighlightEnabled: true,
		HighlightRules:   DefaultHighlightRules(),
		AIConfig: AIConfig{
			Provider: "deepseek",
			BaseURL:  "https://api.deepseek.com/v1",
			Model:    "deepseek-chat",
		},
		CloudSync: CloudSyncConfig{
			Provider: "github_gist",
		},
	}
}

// NewEmptyVaultSnapshot returns a VaultSnapshot initialized with non-nil slices and default settings.
func NewEmptyVaultSnapshot() VaultSnapshot {
	return VaultSnapshot{
		Hosts:          []Host{},
		Groups:         []HostGroup{},
		Keys:           []SSHKey{},
		Snippets:       []Snippet{},
		PortForwards:   []PortForward{},
		KnownHosts:     []KnownHost{},
		CommandHistory: []CommandHistoryEntry{},
		Settings:       DefaultAppSettings(),
	}
}

// ReleaseAssetInfo describes a downloadable installer/package asset in a GitHub Release.
type ReleaseAssetInfo struct {
	Name        string `json:"name"`
	DownloadURL string `json:"downloadUrl"`
	Size        int64  `json:"size"`
	Label       string `json:"label"`
	Recommended bool   `json:"recommended,omitempty"`
}

// AppVersionInfo reports the running TermGod build version, platform, arch, and install mode.
type AppVersionInfo struct {
	Version     string `json:"version"`
	Platform    string `json:"platform"`
	Arch        string `json:"arch"`
	InstallKind string `json:"installKind"` // "win-nsis" | "win-portable" | "mac-dmg" | "linux-appimage" | "linux-package" | "dev"
	RepoURL     string `json:"repoUrl"`
}

// UpdateCheckResult summarizes the latest GitHub Release check result and recommended asset.
type UpdateCheckResult struct {
	CurrentVersion   string             `json:"currentVersion"`
	LatestVersion    string             `json:"latestVersion"`
	TagName          string             `json:"tagName"`
	HasUpdate        bool               `json:"hasUpdate"`
	ReleaseName      string             `json:"releaseName"`
	ReleaseNotes     string             `json:"releaseNotes"`
	ReleaseURL       string             `json:"releaseUrl"`
	PublishedAt      string             `json:"publishedAt,omitempty"`
	Platform         string             `json:"platform"`
	Arch             string             `json:"arch"`
	InstallKind      string             `json:"installKind"`
	RecommendedAsset *ReleaseAssetInfo  `json:"recommendedAsset,omitempty"`
	ChecksumsURL     string             `json:"checksumsUrl,omitempty"`
	Assets           []ReleaseAssetInfo `json:"assets"`
	CheckedAt        string             `json:"checkedAt"`
	Source           string             `json:"source"`
	Cached           bool               `json:"cached,omitempty"`
}

// UpdateProgressStatus reports live download/verification state for in-app updates.
type UpdateProgressStatus struct {
	Phase          string  `json:"phase"` // "idle" | "checking" | "downloading" | "downloaded" | "error"
	Version        string  `json:"version,omitempty"`
	Percent        float64 `json:"percent,omitempty"`
	Transferred    int64   `json:"transferred,omitempty"`
	Total          int64   `json:"total,omitempty"`
	BytesPerSecond int64   `json:"bytesPerSecond,omitempty"`
	DownloadedPath string  `json:"downloadedPath,omitempty"`
	Message        string  `json:"message,omitempty"`
}
