package main

import (
	"context"
	"fmt"
	"log"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"termgod/internal/ai"
	"termgod/internal/nettools"
	"termgod/internal/pty"
	"termgod/internal/sftp"
	"termgod/internal/ssh"
	syncpkg "termgod/internal/sync"
	"termgod/internal/telnet"
	"termgod/internal/tunnel"
	"termgod/internal/types"
	"termgod/internal/updater"
	"termgod/internal/vault"
	"termgod/internal/ws"
)

// App exposes TermGod's backend capabilities to Wails and the HTTP dev server.
type App struct {
	mu           sync.RWMutex
	ctx          context.Context
	devMode      bool
	shutdownOnce sync.Once

	vault   *vault.Manager
	ssh     *ssh.Manager
	sftp    *sftp.Manager
	tunnel  *tunnel.Manager
	updater *updater.Manager
	ws      *ws.Server

	sftpMu       sync.Mutex
	sftpSessions map[string]string // sftpID -> hostID
}

// NewApp constructs a new TermGod App backed by TERMGOD_VAULT_PATH or the default OS vault location.
func NewApp() *App {
	app, err := NewAppWithVaultPath(strings.TrimSpace(os.Getenv("TERMGOD_VAULT_PATH")))
	if err != nil {
		log.Fatalf("initialize TermGod app: %v", err)
	}
	return app
}

// NewAppWithVaultPath constructs a TermGod App using a specific encrypted vault path
// (or the default OS user config location when vaultPath is empty).
func NewAppWithVaultPath(vaultPath string) (*App, error) {
	vaultMgr, err := vault.NewManager(vaultPath)
	if err != nil {
		return nil, fmt.Errorf("init vault: %w", err)
	}

	wsSrv, err := ws.NewServer()
	if err != nil {
		return nil, fmt.Errorf("init ws server: %w", err)
	}

	app := &App{
		vault:        vaultMgr,
		ws:           wsSrv,
		sftpSessions: make(map[string]string),
	}

	app.ssh = ssh.NewManager(
		vaultMgr.GetHost,
		vaultMgr.GetKey,
		vaultMgr,
		func(challenge types.HostKeyChallenge) {
			app.emitEvent("ssh:hostkey", challenge)
		},
	)
	app.sftp = sftp.NewManager(
		app.ssh,
		vaultMgr.GetHost,
		func(progress types.TransferProgress) {
			app.emitEvent("sftp:progress", progress)
		},
	)
	app.tunnel = tunnel.NewManager(
		app.ssh,
		vaultMgr.GetHost,
		func(status types.PortForwardStatus) {
			app.emitEvent("tunnel:status", status)
		},
	)
	app.updater = updater.NewManager(func(status types.UpdateProgressStatus) {
		app.emitEvent("updater:status", status)
	})

	return app, nil
}

func (a *App) startup(ctx context.Context) {
	a.mu.Lock()
	a.ctx = ctx
	a.devMode = false
	a.mu.Unlock()
}

func (a *App) startupDev(ctx context.Context) {
	a.mu.Lock()
	a.ctx = ctx
	a.devMode = true
	a.mu.Unlock()
}

func (a *App) domReady(ctx context.Context) {
	_ = ctx
}

func (a *App) beforeClose(ctx context.Context) bool {
	_ = ctx
	return false
}

func (a *App) shutdown(ctx context.Context) {
	_ = ctx
	a.shutdownOnce.Do(func() {
		if a.tunnel != nil {
			a.tunnel.StopAll()
		}
		if a.sftp != nil {
			a.sftp.CloseAll()
		}
		if a.ssh != nil {
			a.ssh.CloseAll()
		}
		if a.ws != nil {
			_ = a.ws.Close()
		}
	})
}

func (a *App) callCtx() context.Context {
	a.mu.RLock()
	ctx := a.ctx
	a.mu.RUnlock()
	if ctx != nil {
		return ctx
	}
	return context.Background()
}

func (a *App) emitEvent(name string, payload any) {
	a.mu.RLock()
	devMode := a.devMode
	ctx := a.ctx
	a.mu.RUnlock()

	if !devMode && ctx != nil {
		wailsruntime.EventsEmit(ctx, name, payload)
	}
}

// GetStreamEndpoint returns the authenticated localhost WebSocket endpoint metadata.
func (a *App) GetStreamEndpoint() (types.StreamEndpoint, error) {
	return a.ws.Endpoint(), nil
}

// WindowIsMaximised reports whether the native Wails desktop window is currently maximized.
func (a *App) WindowIsMaximised() bool {
	a.mu.RLock()
	devMode := a.devMode
	ctx := a.ctx
	a.mu.RUnlock()

	if devMode || ctx == nil {
		return false
	}
	return wailsruntime.WindowIsMaximised(ctx)
}

// ListAvailableShells returns detected local shells on the host operating system in priority order.
func (a *App) ListAvailableShells() []types.ShellOption {
	return detectAvailableShells(runtime.GOOS)
}

// ListSystemFonts returns installed font family names discovered on the host operating system.
func (a *App) ListSystemFonts() []string {
	fonts := detectSystemFonts()
	if fonts == nil {
		return []string{}
	}
	return fonts
}

// OpenExternalURL validates an http(s) URL and opens it in the host system's default browser.
func (a *App) OpenExternalURL(rawURL string) error {
	clean := strings.TrimSpace(rawURL)
	parsed, err := url.Parse(clean)
	if err != nil || (parsed.Scheme != "https" && parsed.Scheme != "http") || parsed.Host == "" {
		return fmt.Errorf("invalid external URL %q", rawURL)
	}

	a.mu.RLock()
	devMode := a.devMode
	ctx := a.ctx
	a.mu.RUnlock()

	if !devMode && ctx != nil {
		wailsruntime.BrowserOpenURL(ctx, clean)
	}
	return nil
}

// GetAppVersionInfo returns the running application version, platform, and installation mode.
func (a *App) GetAppVersionInfo() types.AppVersionInfo {
	return a.updater.AppVersionInfo()
}

// CheckForUpdates queries GitHub Releases for a newer TermGod version.
func (a *App) CheckForUpdates(force bool) (types.UpdateCheckResult, error) {
	return a.updater.CheckForUpdates(a.callCtx(), force)
}

// GetUpdateStatus returns the latest update download and verification progress.
func (a *App) GetUpdateStatus() types.UpdateProgressStatus {
	return a.updater.Status()
}

// StartUpdateDownload downloads and SHA-256 verifies a release installer asynchronously.
func (a *App) StartUpdateDownload(downloadURL, fileName, version, checksumsURL string) error {
	return a.updater.StartDownload(a.callCtx(), downloadURL, fileName, version, checksumsURL)
}

// CancelUpdateDownload aborts any in-flight update download.
func (a *App) CancelUpdateDownload() error {
	return a.updater.CancelDownload()
}

// InstallDownloadedUpdate launches the verified installer and quits TermGod when an in-place upgrade requires it.
func (a *App) InstallDownloadedUpdate() error {
	shouldQuit, err := a.updater.InstallDownloaded()
	if err != nil {
		return err
	}
	if shouldQuit {
		a.mu.RLock()
		devMode := a.devMode
		ctx := a.ctx
		a.mu.RUnlock()
		if !devMode && ctx != nil {
			go func() {
				time.Sleep(150 * time.Millisecond)
				wailsruntime.Quit(ctx)
			}()
		}
	}
	return nil
}

// GetVaultState returns the current lock and persistence metadata for the vault.
func (a *App) GetVaultState() (types.VaultState, error) {
	return a.vault.State(), nil
}

// GetVaultSnapshot returns the unlocked vault contents merged with live tunnel statuses.
func (a *App) GetVaultSnapshot() (types.VaultSnapshot, error) {
	snap, err := a.vault.Snapshot()
	if err != nil {
		return types.VaultSnapshot{}, err
	}

	live := make(map[string]types.PortForwardStatus)
	for _, st := range a.tunnel.Statuses() {
		live[st.ID] = st
	}
	for i := range snap.PortForwards {
		if st, ok := live[snap.PortForwards[i].ID]; ok {
			snap.PortForwards[i].Active = st.Active
			snap.PortForwards[i].Connections = st.Connections
			snap.PortForwards[i].Error = st.Error
		}
	}
	return snap, nil
}

// UnlockVault unlocks the vault with the provided master password and returns its snapshot.
func (a *App) UnlockVault(masterPassword string) (types.VaultSnapshot, error) {
	if err := a.vault.Unlock(masterPassword); err != nil {
		return types.VaultSnapshot{}, err
	}
	return a.GetVaultSnapshot()
}

// LockVault locks the vault and stops active SSH, SFTP, and tunnel resources.
func (a *App) LockVault() error {
	a.tunnel.StopAll()
	a.sftp.CloseAll()
	a.ssh.CloseAll()
	return a.vault.Lock()
}

// SetMasterPassword configures, updates, or removes the vault master password.
func (a *App) SetMasterPassword(currentPassword, newPassword string) (types.VaultState, error) {
	if err := a.vault.SetMasterPassword(currentPassword, newPassword); err != nil {
		return types.VaultState{}, err
	}
	return a.vault.State(), nil
}

// ExportVault exports the vault encrypted with the given passphrase as base64.
func (a *App) ExportVault(password string) (string, error) {
	return a.vault.ExportEncrypted(password)
}

// ImportVault decrypts and restores an exported .tgod vault payload.
func (a *App) ImportVault(data, password string) (types.VaultSnapshot, error) {
	if err := a.vault.ImportEncrypted(data, password); err != nil {
		return types.VaultSnapshot{}, err
	}
	return a.GetVaultSnapshot()
}

// SaveHost creates or updates an SSH host in the vault.
func (a *App) SaveHost(host types.Host) (types.Host, error) {
	return a.vault.SaveHost(host)
}

// DeleteHost removes a host from the vault by ID.
func (a *App) DeleteHost(id string) error {
	return a.vault.DeleteHost(id)
}

// SaveGroup creates or updates a host group in the vault.
func (a *App) SaveGroup(group types.HostGroup) (types.HostGroup, error) {
	return a.vault.SaveGroup(group)
}

// DeleteGroup removes a host group from the vault and unassigns member hosts.
func (a *App) DeleteGroup(id string) error {
	return a.vault.DeleteGroup(id)
}

// ImportSSHConfig imports host definitions from ~/.ssh/config and returns newly imported hosts.
func (a *App) ImportSSHConfig() ([]types.Host, error) {
	count, err := a.vault.ImportSSHConfig("")
	if err != nil {
		return nil, err
	}
	if count <= 0 {
		return []types.Host{}, nil
	}
	snap, err := a.vault.Snapshot()
	if err != nil {
		return nil, err
	}
	if count > len(snap.Hosts) {
		count = len(snap.Hosts)
	}
	return snap.Hosts[len(snap.Hosts)-count:], nil
}

// SaveKey creates or updates an SSH key in the vault.
func (a *App) SaveKey(key types.SSHKey) (types.SSHKey, error) {
	return a.vault.SaveKey(key)
}

// GenerateKey generates a new Ed25519 or RSA-4096 SSH key pair and stores it in the vault.
func (a *App) GenerateKey(name, keyType, passphrase string) (types.SSHKey, error) {
	return a.vault.GenerateSSHKey(name, keyType, passphrase)
}

// ImportLocalSSHKeys imports SSH key files found in ~/.ssh and returns newly imported keys.
func (a *App) ImportLocalSSHKeys() ([]types.SSHKey, error) {
	count, err := a.vault.ImportLocalSSHKeys("")
	if err != nil {
		return nil, err
	}
	if count <= 0 {
		return []types.SSHKey{}, nil
	}
	snap, err := a.vault.Snapshot()
	if err != nil {
		return nil, err
	}
	if count > len(snap.Keys) {
		count = len(snap.Keys)
	}
	return snap.Keys[len(snap.Keys)-count:], nil
}

// DeleteKey deletes an SSH key from the vault by ID.
func (a *App) DeleteKey(id string) error {
	return a.vault.DeleteKey(id)
}

// SaveSnippet creates or updates a command snippet in the vault.
func (a *App) SaveSnippet(snippet types.Snippet) (types.Snippet, error) {
	return a.vault.SaveSnippet(snippet)
}

// DeleteSnippet deletes a command snippet from the vault by ID.
func (a *App) DeleteSnippet(id string) error {
	return a.vault.DeleteSnippet(id)
}

// SavePortForward creates or updates a port forwarding configuration.
func (a *App) SavePortForward(pf types.PortForward) (types.PortForward, error) {
	return a.vault.SavePortForward(pf)
}

// DeletePortForward stops (if active) and deletes a port forwarding rule from the vault.
func (a *App) DeletePortForward(id string) error {
	_ = a.tunnel.Stop(id)
	return a.vault.DeletePortForward(id)
}

// StartPortForward activates a saved port forward rule.
func (a *App) StartPortForward(id string) (types.PortForwardStatus, error) {
	pf, ok := a.vault.GetPortForward(id)
	if !ok {
		return types.PortForwardStatus{ID: id, Active: false, Error: "port forward not found"}, fmt.Errorf("port forward %q not found", id)
	}
	if err := a.tunnel.Start(a.callCtx(), pf); err != nil {
		return types.PortForwardStatus{ID: id, Active: false, Error: err.Error()}, err
	}
	for _, st := range a.tunnel.Statuses() {
		if st.ID == id {
			return st, nil
		}
	}
	return types.PortForwardStatus{ID: id, Active: true, Connections: 0}, nil
}

// StopPortForward stops an active port forward rule.
func (a *App) StopPortForward(id string) (types.PortForwardStatus, error) {
	if err := a.tunnel.Stop(id); err != nil {
		return types.PortForwardStatus{ID: id, Active: false, Error: err.Error()}, err
	}
	return types.PortForwardStatus{ID: id, Active: false, Connections: 0}, nil
}

// ListPortForwardStatuses returns live status for all saved port forwards.
func (a *App) ListPortForwardStatuses() ([]types.PortForwardStatus, error) {
	live := make(map[string]types.PortForwardStatus)
	for _, st := range a.tunnel.Statuses() {
		live[st.ID] = st
	}

	snap, err := a.vault.Snapshot()
	if err != nil {
		return a.tunnel.Statuses(), nil
	}

	out := make([]types.PortForwardStatus, 0, len(snap.PortForwards))
	for _, pf := range snap.PortForwards {
		if st, ok := live[pf.ID]; ok {
			out = append(out, st)
		} else {
			out = append(out, types.PortForwardStatus{
				ID:          pf.ID,
				Active:      false,
				Connections: 0,
			})
		}
	}
	return out, nil
}

// ListKnownHosts returns all trusted SSH known host records.
func (a *App) ListKnownHosts() ([]types.KnownHost, error) {
	return a.vault.ListKnownHosts(), nil
}

// DeleteKnownHost revokes a trusted SSH known host record.
func (a *App) DeleteKnownHost(id string) error {
	return a.vault.DeleteKnownHost(id)
}

// RespondHostKeyChallenge resolves a pending TOFU or mismatch host key challenge.
func (a *App) RespondHostKeyChallenge(challengeID string, accept, remember bool) error {
	return a.ssh.RespondHostKeyChallengeWithRemember(challengeID, accept, remember)
}

// SaveSettings persists application and terminal settings.
func (a *App) SaveSettings(settings types.AppSettings) (types.AppSettings, error) {
	return a.vault.SaveSettings(settings)
}

// OpenSSHSession opens an interactive SSH (or Telnet when host.Protocol == "telnet") session for a saved host and registers it with the WS hub.
func (a *App) OpenSSHSession(hostID string, cols, rows int) (types.SessionOpenResult, error) {
	host, ok := a.vault.GetHost(hostID)
	if !ok {
		return types.SessionOpenResult{}, fmt.Errorf("host %q not found", hostID)
	}
	if cols <= 0 {
		cols = 100
	}
	if rows <= 0 {
		rows = 30
	}

	if strings.EqualFold(strings.TrimSpace(host.Protocol), "telnet") {
		port := host.Port
		if port <= 0 {
			port = 23
		}
		sess, err := telnet.Open(a.callCtx(), host.Address, port, cols, rows)
		if err != nil {
			return types.SessionOpenResult{}, err
		}
		_ = a.vault.MarkHostConnected(hostID)

		sessionID := "telnet_" + uuid.NewString()[:8]
		a.ws.RegisterSession(sessionID, sess)

		label := host.Label
		if label == "" {
			label = fmt.Sprintf("telnet://%s:%d", host.Address, port)
		}
		return types.SessionOpenResult{
			SessionID: sessionID,
			Title:     label,
			Kind:      "telnet",
			HostID:    hostID,
		}, nil
	}

	sess, err := a.ssh.OpenTerminal(a.callCtx(), host, cols, rows)
	if err != nil {
		return types.SessionOpenResult{}, err
	}

	_ = a.vault.MarkHostConnected(hostID)

	sessionID := "ssh_" + uuid.NewString()[:8]
	a.ws.RegisterSession(sessionID, sess)

	label := host.Label
	if label == "" {
		label = host.Address
	}
	title := label
	if host.Username != "" {
		title = fmt.Sprintf("%s@%s", host.Username, label)
	}

	return types.SessionOpenResult{
		SessionID: sessionID,
		Title:     title,
		Kind:      "ssh",
		HostID:    hostID,
	}, nil
}

// OpenQuickSSHSession opens an ad-hoc SSH session from a quick-connect target string.
func (a *App) OpenQuickSSHSession(target string, cols, rows int) (types.SessionOpenResult, error) {
	addr, port, user, err := parseQuickSSHTarget(target)
	if err != nil {
		return types.SessionOpenResult{}, err
	}
	if cols <= 0 {
		cols = 100
	}
	if rows <= 0 {
		rows = 30
	}

	sess, err := a.ssh.QuickConnect(a.callCtx(), addr, port, user, "", cols, rows)
	if err != nil {
		return types.SessionOpenResult{}, err
	}

	sessionID := "qssh_" + uuid.NewString()[:8]
	a.ws.RegisterSession(sessionID, sess)

	title := addr
	if user != "" {
		title = fmt.Sprintf("%s@%s", user, addr)
	}
	if port != 22 {
		title = fmt.Sprintf("%s:%d", title, port)
	}

	return types.SessionOpenResult{
		SessionID: sessionID,
		Title:     title,
		Kind:      "ssh",
	}, nil
}

// OpenLocalSession spawns a local PTY shell session and registers it with the WS hub.
func (a *App) OpenLocalSession(shell string, cols, rows int) (types.SessionOpenResult, error) {
	if strings.TrimSpace(shell) == "" {
		if snap, err := a.vault.Snapshot(); err == nil && strings.TrimSpace(snap.Settings.DefaultShell) != "" {
			shell = snap.Settings.DefaultShell
		}
	}
	shell = resolveShellSelection(shell)
	if cols <= 0 {
		cols = 100
	}
	if rows <= 0 {
		rows = 30
	}

	sess, resolvedShell, err := pty.OpenLocal(shell, cols, rows)
	if err != nil {
		return types.SessionOpenResult{}, err
	}

	sessionID := "local_" + uuid.NewString()[:8]
	a.ws.RegisterSession(sessionID, sess)

	return types.SessionOpenResult{
		SessionID: sessionID,
		Title:     resolvedShell,
		Kind:      "local",
	}, nil
}

// OpenTelnetSession opens a standalone pure-Go Telnet session and registers it with the WS hub.
func (a *App) OpenTelnetSession(address string, port, cols, rows int) (types.SessionOpenResult, error) {
	addr := strings.TrimSpace(address)
	if addr == "" {
		return types.SessionOpenResult{}, fmt.Errorf("telnet address is required")
	}
	if port <= 0 {
		port = 23
	}
	if cols <= 0 {
		cols = 100
	}
	if rows <= 0 {
		rows = 30
	}

	sess, err := telnet.Open(a.callCtx(), addr, port, cols, rows)
	if err != nil {
		return types.SessionOpenResult{}, err
	}

	sessionID := "telnet_" + uuid.NewString()[:8]
	a.ws.RegisterSession(sessionID, sess)

	return types.SessionOpenResult{
		SessionID: sessionID,
		Title:     fmt.Sprintf("telnet://%s:%d", addr, port),
		Kind:      "telnet",
	}, nil
}

// CloseSession terminates an active SSH, Telnet, or local PTY session.
func (a *App) CloseSession(sessionID string) error {
	return a.ws.CloseSession(sessionID)
}

// ResizeSession resizes an active SSH, Telnet, or local PTY session.
func (a *App) ResizeSession(sessionID string, cols, rows int) error {
	return a.ws.ResizeSession(sessionID, cols, rows)
}

// RecordCommandHistory records an executed terminal command in the encrypted vault history.
func (a *App) RecordCommandHistory(command, hostID, hostLabel string) ([]types.CommandHistoryEntry, error) {
	return a.vault.RecordCommandHistory(command, hostID, hostLabel)
}

// ClearCommandHistory removes all saved terminal command history entries.
func (a *App) ClearCommandHistory() error {
	return a.vault.ClearCommandHistory()
}

// SaveTerminalTranscript saves terminal transcript text to disk (via SaveFileDialog in Wails mode or temp log dir in dev mode).
func (a *App) SaveTerminalTranscript(defaultName, content string) (string, error) {
	safeName := filepath.Base(strings.TrimSpace(defaultName))
	if safeName == "" || safeName == "." || safeName == string(filepath.Separator) {
		safeName = "termgod-session.log"
	}

	a.mu.RLock()
	devMode := a.devMode
	ctx := a.ctx
	a.mu.RUnlock()

	if devMode || ctx == nil {
		dir := filepath.Join(os.TempDir(), "termgod-logs")
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return "", fmt.Errorf("create transcript log directory: %w", err)
		}
		target := filepath.Join(dir, safeName)
		if err := os.WriteFile(target, []byte(content), 0o644); err != nil {
			return "", fmt.Errorf("write transcript %q: %w", target, err)
		}
		return target, nil
	}

	target, err := wailsruntime.SaveFileDialog(ctx, wailsruntime.SaveDialogOptions{
		Title:           "导出终端会话日志",
		DefaultFilename: safeName,
	})
	if err != nil {
		return "", fmt.Errorf("open save transcript dialog: %w", err)
	}
	if target == "" {
		return "", nil
	}
	if err := os.WriteFile(target, []byte(content), 0o644); err != nil {
		return "", fmt.Errorf("write transcript %q: %w", target, err)
	}
	return target, nil
}

// CloudSyncTest tests connectivity and credentials for the configured cloud sync provider.
func (a *App) CloudSyncTest(cfg types.CloudSyncConfig) (types.CloudSyncStatus, error) {
	return syncpkg.TestConnection(a.callCtx(), cfg)
}

// CloudSyncPush encrypts the vault with cfg.SyncPassphrase and pushes it to the cloud sync provider.
func (a *App) CloudSyncPush(cfg types.CloudSyncConfig) (types.CloudSyncStatus, error) {
	return syncpkg.Push(a.callCtx(), cfg, a.vault)
}

// CloudSyncPull downloads the encrypted vault from the cloud sync provider and restores it.
func (a *App) CloudSyncPull(cfg types.CloudSyncConfig) (types.CloudSyncStatus, error) {
	return syncpkg.Pull(a.callCtx(), cfg, a.vault)
}

// AIQuery sends a prompt and optional terminal context to the configured OpenAI-compatible AI model.
func (a *App) AIQuery(req types.AIRequest) (types.AIResponse, error) {
	snap, err := a.vault.Snapshot()
	if err != nil {
		return types.AIResponse{}, err
	}
	return ai.Query(a.callCtx(), snap.Settings.AIConfig, req)
}

// NetTCPPing probes TCP reachability and latency to host:port.
func (a *App) NetTCPPing(host string, port, timeoutMs int) types.PingResult {
	return nettools.TCPPing(a.callCtx(), host, port, timeoutMs)
}

// NetPortScan concurrently scans ports defined in portsSpec on host.
func (a *App) NetPortScan(host, portsSpec string, timeoutMs int) ([]types.PortScanResult, error) {
	return nettools.PortScan(a.callCtx(), host, portsSpec, timeoutMs)
}

// NetDNSLookup resolves A, AAAA, CNAME, MX, TXT, and NS DNS records for host.
func (a *App) NetDNSLookup(host string) (types.DNSLookupResult, error) {
	return nettools.DNSLookup(a.callCtx(), host)
}

// NetLocalInterfaces lists local host network interfaces and addresses.
func (a *App) NetLocalInterfaces() ([]types.LocalNetworkInterface, error) {
	return nettools.LocalInterfaces()
}

// SFTPOpen opens an SFTP session handle for a saved host.
func (a *App) SFTPOpen(hostID string) (string, error) {
	host, ok := a.vault.GetHost(hostID)
	if !ok {
		return "", fmt.Errorf("host %q not found", hostID)
	}
	if _, err := a.ssh.GetOrDialClient(a.callCtx(), host); err != nil {
		return "", err
	}

	sftpID := "sftp_" + uuid.NewString()[:8]
	a.sftpMu.Lock()
	a.sftpSessions[sftpID] = hostID
	a.sftpMu.Unlock()
	return sftpID, nil
}

// SFTPClose closes an active SFTP session handle and releases the underlying SFTP client if unused.
func (a *App) SFTPClose(sftpID string) error {
	a.sftpMu.Lock()
	hostID, ok := a.sftpSessions[sftpID]
	if ok {
		delete(a.sftpSessions, sftpID)
	}
	stillInUse := false
	if ok {
		for _, h := range a.sftpSessions {
			if h == hostID {
				stillInUse = true
				break
			}
		}
	}
	a.sftpMu.Unlock()

	if ok && !stillInUse {
		return a.sftp.CloseHost(hostID)
	}
	return nil
}

func (a *App) sftpHostID(sftpID string) (string, error) {
	a.sftpMu.Lock()
	hostID, ok := a.sftpSessions[sftpID]
	a.sftpMu.Unlock()
	if !ok {
		return "", fmt.Errorf("sftp session %q not found", sftpID)
	}
	return hostID, nil
}

// SFTPListDir lists files in a remote directory over SFTP.
func (a *App) SFTPListDir(sftpID, remotePath string) (types.ListDirResult, error) {
	hostID, err := a.sftpHostID(sftpID)
	if err != nil {
		return types.ListDirResult{}, err
	}
	return a.sftp.ListRemoteDir(a.callCtx(), hostID, remotePath)
}

// LocalListDir lists files in a local filesystem directory.
func (a *App) LocalListDir(localPath string) (types.ListDirResult, error) {
	return a.sftp.ListLocalDir(localPath)
}

// SFTPMkdir creates a directory on the remote SFTP host.
func (a *App) SFTPMkdir(sftpID, remotePath string) error {
	hostID, err := a.sftpHostID(sftpID)
	if err != nil {
		return err
	}
	return a.sftp.RemoteMkdir(a.callCtx(), hostID, remotePath)
}

// SFTPRemove deletes a file or directory on the remote SFTP host.
func (a *App) SFTPRemove(sftpID, remotePath string, isDir bool) error {
	hostID, err := a.sftpHostID(sftpID)
	if err != nil {
		return err
	}
	return a.sftp.RemoteDelete(a.callCtx(), hostID, remotePath, isDir)
}

// SFTPRename moves or renames a file or directory on the remote SFTP host.
func (a *App) SFTPRename(sftpID, oldPath, newPath string) error {
	hostID, err := a.sftpHostID(sftpID)
	if err != nil {
		return err
	}
	return a.sftp.RemoteRename(a.callCtx(), hostID, oldPath, newPath)
}

// SFTPUpload uploads a local file to a remote file path (or directory if remotePath ends with '/').
func (a *App) SFTPUpload(sftpID, localPath, remotePath string) (string, error) {
	hostID, err := a.sftpHostID(sftpID)
	if err != nil {
		return "", err
	}
	if remotePath == "" || strings.HasSuffix(remotePath, "/") {
		return a.sftp.UploadFile(a.callCtx(), hostID, localPath, remotePath)
	}
	return a.sftp.UploadFileTo(a.callCtx(), hostID, localPath, remotePath)
}

// SFTPDownload downloads a remote file to a local file path (or directory if localPath is an existing directory or ends with a path separator).
func (a *App) SFTPDownload(sftpID, remotePath, localPath string) (string, error) {
	hostID, err := a.sftpHostID(sftpID)
	if err != nil {
		return "", err
	}
	if localPath == "" || strings.HasSuffix(localPath, "/") || strings.HasSuffix(localPath, `\`) {
		return a.sftp.DownloadFile(a.callCtx(), hostID, remotePath, localPath)
	}
	if info, statErr := os.Stat(localPath); statErr == nil && info.IsDir() {
		return a.sftp.DownloadFile(a.callCtx(), hostID, remotePath, localPath)
	}
	return a.sftp.DownloadFileTo(a.callCtx(), hostID, remotePath, localPath)
}

// SFTPReadFile reads a remote text file over SFTP.
func (a *App) SFTPReadFile(sftpID, remotePath string) (string, error) {
	hostID, err := a.sftpHostID(sftpID)
	if err != nil {
		return "", err
	}
	return a.sftp.ReadRemoteTextFile(a.callCtx(), hostID, remotePath)
}

// SFTPWriteFile writes content to a remote file over SFTP.
func (a *App) SFTPWriteFile(sftpID, remotePath, content string) error {
	hostID, err := a.sftpHostID(sftpID)
	if err != nil {
		return err
	}
	return a.sftp.WriteRemoteTextFile(a.callCtx(), hostID, remotePath, content)
}

// PreviewLocalFile inspects and reads a local file into a structured preview payload.
func (a *App) PreviewLocalFile(path string) (types.FilePreviewResult, error) {
	return a.sftp.PreviewLocalFile(path)
}

// WriteLocalTextFile atomically saves text content to a local file.
func (a *App) WriteLocalTextFile(path, content string) error {
	return a.sftp.WriteLocalTextFile(path, content)
}

// PreviewRemoteFile inspects and reads a remote SFTP file into a structured preview payload.
func (a *App) PreviewRemoteFile(hostID, path string) (types.FilePreviewResult, error) {
	return a.sftp.PreviewRemoteFile(a.callCtx(), hostID, path)
}

// GetServerMetrics collects agentless real-time metrics for either "__local__" or a saved SSH host ID.
func (a *App) GetServerMetrics(hostID string) (types.ServerMetrics, error) {
	return a.ssh.CollectServerMetrics(a.callCtx(), hostID)
}

// BatchExecCommand runs a shell command concurrently across the selected host IDs.
func (a *App) BatchExecCommand(hostIDs []string, command string, timeoutSec int) ([]types.BatchExecResult, error) {
	if strings.TrimSpace(command) == "" {
		return nil, fmt.Errorf("command is required")
	}
	return a.ssh.BatchExec(a.callCtx(), hostIDs, command, timeoutSec), nil
}

// SaveHostNotes updates and persists the Markdown notes field for a saved SSH host.
func (a *App) SaveHostNotes(hostID, notes string) error {
	host, ok := a.vault.GetHost(hostID)
	if !ok {
		return fmt.Errorf("host %q not found", hostID)
	}
	host.Notes = notes
	_, err := a.vault.SaveHost(host)
	return err
}

// PickLocalFiles opens a native OS multi-file picker dialog.
func (a *App) PickLocalFiles() ([]string, error) {
	a.mu.RLock()
	devMode := a.devMode
	ctx := a.ctx
	a.mu.RUnlock()

	if devMode || ctx == nil {
		return []string{}, nil
	}
	files, err := wailsruntime.OpenMultipleFilesDialog(ctx, wailsruntime.OpenDialogOptions{
		Title: "Select Files to Upload",
	})
	if err != nil {
		return nil, fmt.Errorf("open files dialog: %w", err)
	}
	if files == nil {
		return []string{}, nil
	}
	return files, nil
}

// PickLocalDirectory opens a native OS directory picker dialog.
func (a *App) PickLocalDirectory() (string, error) {
	a.mu.RLock()
	devMode := a.devMode
	ctx := a.ctx
	a.mu.RUnlock()

	if devMode || ctx == nil {
		home, _ := os.UserHomeDir()
		return home, nil
	}
	dir, err := wailsruntime.OpenDirectoryDialog(ctx, wailsruntime.OpenDialogOptions{
		Title: "Select Destination Directory",
	})
	if err != nil {
		return "", fmt.Errorf("open directory dialog: %w", err)
	}
	return dir, nil
}

func parseQuickSSHTarget(target string) (address string, port int, username string, err error) {
	clean := strings.TrimSpace(target)
	if len(clean) >= 4 && strings.EqualFold(clean[:4], "ssh ") {
		clean = strings.TrimSpace(clean[4:])
	}
	if clean == "" {
		return "", 0, "", fmt.Errorf("quick connect target is empty")
	}

	if at := strings.LastIndex(clean, "@"); at >= 0 {
		username = strings.TrimSpace(clean[:at])
		clean = strings.TrimSpace(clean[at+1:])
	}
	if username == "" {
		username = "root"
	}

	port = 22
	if host, portStr, splitErr := net.SplitHostPort(clean); splitErr == nil {
		address = strings.TrimSpace(host)
		p, convErr := strconv.Atoi(portStr)
		if convErr != nil || p <= 0 || p > 65535 {
			return "", 0, "", fmt.Errorf("invalid port %q in target", portStr)
		}
		port = p
	} else {
		address = strings.Trim(clean, "[]")
	}

	if address == "" {
		return "", 0, "", fmt.Errorf("missing host address in target %q", target)
	}
	return address, port, username, nil
}
