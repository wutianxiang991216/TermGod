package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"termgod/internal/types"
)

func newTestApp(t *testing.T) (*App, string) {
	t.Helper()
	vaultPath := filepath.Join(t.TempDir(), "vault.tgod")
	app, err := NewAppWithVaultPath(vaultPath)
	if err != nil {
		t.Fatalf("NewAppWithVaultPath failed: %v", err)
	}
	app.startupDev(context.Background())
	t.Cleanup(func() {
		app.shutdown(context.Background())
	})
	return app, vaultPath
}

func TestAppVaultPersistenceLockExportAndCRUD(t *testing.T) {
	app, vaultPath := newTestApp(t)

	state, err := app.GetVaultState()
	if err != nil {
		t.Fatalf("GetVaultState failed: %v", err)
	}
	if state.Locked || state.HasMasterPassword || state.VaultPath != vaultPath {
		t.Fatalf("unexpected initial VaultState: %+v", state)
	}

	snap, err := app.GetVaultSnapshot()
	if err != nil {
		t.Fatalf("GetVaultSnapshot failed: %v", err)
	}
	if len(snap.Snippets) < 5 {
		t.Fatalf("expected initial default snippets, got %d", len(snap.Snippets))
	}

	// Host & Group CRUD
	grp, err := app.SaveGroup(types.HostGroup{Name: "Prod", Color: "#0A84FF"})
	if err != nil {
		t.Fatalf("SaveGroup failed: %v", err)
	}
	host, err := app.SaveHost(types.Host{
		Label:    "prod-web-01",
		Address:  "10.0.0.10",
		Username: "deploy",
		AuthType: "key",
		GroupID:  grp.ID,
	})
	if err != nil {
		t.Fatalf("SaveHost failed: %v", err)
	}
	if host.ID == "" || host.Port != 22 {
		t.Fatalf("unexpected saved host defaults: %+v", host)
	}

	// Real Ed25519 key generation
	key, err := app.GenerateKey("CI Key", "ed25519", "")
	if err != nil {
		t.Fatalf("GenerateKey failed: %v", err)
	}
	if !strings.HasPrefix(key.Fingerprint, "SHA256:") || !strings.HasPrefix(key.PublicKey, "ssh-ed25519 ") {
		t.Fatalf("unexpected generated key: %+v", key)
	}

	// Export encrypted vault before setting master password
	exported, err := app.ExportVault("export-secret")
	if err != nil || exported == "" {
		t.Fatalf("ExportVault failed: %v", err)
	}

	// Set master password -> Lock -> Reject wrong password -> Unlock right password
	nextState, err := app.SetMasterPassword("", "top-secret-pw")
	if err != nil || !nextState.HasMasterPassword {
		t.Fatalf("SetMasterPassword failed: %+v, err=%v", nextState, err)
	}
	if err := app.LockVault(); err != nil {
		t.Fatalf("LockVault failed: %v", err)
	}
	if _, err := app.GetVaultSnapshot(); err == nil {
		t.Fatalf("expected GetVaultSnapshot error while locked")
	}
	if _, err := app.UnlockVault("wrong-pw"); err == nil {
		t.Fatalf("expected UnlockVault error on wrong password")
	}
	unlockedSnap, err := app.UnlockVault("top-secret-pw")
	if err != nil {
		t.Fatalf("UnlockVault failed: %v", err)
	}
	if len(unlockedSnap.Hosts) != 1 || unlockedSnap.Hosts[0].ID != host.ID {
		t.Fatalf("expected persisted host after unlock, got %+v", unlockedSnap.Hosts)
	}

	// Reload from disk in a fresh App instance (master mode starts locked)
	app2, err := NewAppWithVaultPath(vaultPath)
	if err != nil {
		t.Fatalf("reload app failed: %v", err)
	}
	defer app2.shutdown(context.Background())

	if st2, _ := app2.GetVaultState(); !st2.Locked || !st2.HasMasterPassword {
		t.Fatalf("expected reloaded master vault locked, got %+v", st2)
	}
	if _, err := app2.UnlockVault("top-secret-pw"); err != nil {
		t.Fatalf("reload UnlockVault failed: %v", err)
	}
	if err := app2.DeleteGroup(grp.ID); err != nil {
		t.Fatalf("DeleteGroup failed: %v", err)
	}
	snap2, err := app2.GetVaultSnapshot()
	if err != nil {
		t.Fatalf("reload GetVaultSnapshot failed: %v", err)
	}
	if len(snap2.Hosts) != 1 || snap2.Hosts[0].GroupID != "" {
		t.Fatalf("expected host groupId cleared on group delete, got %+v", snap2.Hosts)
	}

	// Import encrypted vault
	if _, err := app2.ImportVault(exported, "export-secret"); err != nil {
		t.Fatalf("ImportVault failed: %v", err)
	}
}

func TestAppLocalPTYAndWebSocketStreaming(t *testing.T) {
	app, _ := newTestApp(t)

	ep, err := app.GetStreamEndpoint()
	if err != nil {
		t.Fatalf("GetStreamEndpoint failed: %v", err)
	}
	if !strings.HasPrefix(ep.WsURL, "ws://127.0.0.1:") || ep.Token == "" {
		t.Fatalf("unexpected StreamEndpoint: %+v", ep)
	}

	shell := ""
	if runtime.GOOS == "windows" {
		shell = "cmd.exe"
	}
	res, err := app.OpenLocalSession(shell, 100, 30)
	if err != nil {
		t.Fatalf("OpenLocalSession failed: %v", err)
	}
	if res.SessionID == "" || res.Kind != "local" {
		t.Fatalf("unexpected SessionOpenResult: %+v", res)
	}

	u, err := url.Parse(ep.WsURL)
	if err != nil {
		t.Fatalf("parse wsUrl: %v", err)
	}
	q := u.Query()
	q.Set("token", ep.Token)
	q.Set("sessionId", res.SessionID)
	u.RawQuery = q.Encode()

	conn, _, err := websocket.DefaultDialer.Dial(u.String(), nil)
	if err != nil {
		t.Fatalf("dial ws failed: %v", err)
	}
	defer conn.Close()

	if err := app.ResizeSession(res.SessionID, 120, 36); err != nil {
		t.Fatalf("ResizeSession failed: %v", err)
	}

	if err := conn.WriteMessage(websocket.BinaryMessage, []byte("echo TERMGOD_WIRE_OK\r\nexit\r\n")); err != nil {
		t.Fatalf("write binary command: %v", err)
	}

	_ = conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	var out strings.Builder
	sawConnected := false
	for !strings.Contains(out.String(), "TERMGOD_WIRE_OK") {
		msgType, data, err := conn.ReadMessage()
		if err != nil {
			t.Fatalf("ws read failed (got %q): %v", out.String(), err)
		}
		if msgType == websocket.TextMessage {
			if strings.Contains(string(data), `"connected"`) {
				sawConnected = true
			}
			continue
		}
		out.Write(data)
	}
	if !sawConnected {
		t.Fatalf("expected initial connected status frame before binary output")
	}

	if err := app.CloseSession(res.SessionID); err != nil {
		t.Fatalf("CloseSession failed: %v", err)
	}
}

func TestDevServerHTTPRoutesRealApp(t *testing.T) {
	app, _ := newTestApp(t)
	srv := httptest.NewServer(withCORS(app.devMux()))
	defer srv.Close()

	resp, err := http.Get(srv.URL + "/api/stream/endpoint")
	if err != nil {
		t.Fatalf("GET /api/stream/endpoint failed: %v", err)
	}
	var ep types.StreamEndpoint
	if err := json.NewDecoder(resp.Body).Decode(&ep); err != nil {
		resp.Body.Close()
		t.Fatalf("decode stream endpoint: %v", err)
	}
	resp.Body.Close()
	if ep.WsURL == "" || ep.Token == "" {
		t.Fatalf("unexpected dev-server StreamEndpoint: %+v", ep)
	}

	// Host POST + DELETE
	payload, _ := json.Marshal(types.Host{
		Label:    "api-box",
		Address:  "127.0.0.1",
		Username: "ops",
		AuthType: "password",
	})
	resp, err = http.Post(srv.URL+"/api/hosts", "application/json", bytes.NewReader(payload))
	if err != nil {
		t.Fatalf("POST /api/hosts failed: %v", err)
	}
	var created types.Host
	if err := json.NewDecoder(resp.Body).Decode(&created); err != nil {
		resp.Body.Close()
		t.Fatalf("decode created host: %v", err)
	}
	resp.Body.Close()
	if created.ID == "" || created.Label != "api-box" {
		t.Fatalf("unexpected created host: %+v", created)
	}

	req, _ := http.NewRequest(http.MethodDelete, srv.URL+"/api/hosts/"+created.ID, nil)
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("DELETE /api/hosts failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("expected 204, got %d", resp.StatusCode)
	}

	// Local directory listing
	tmpDir := t.TempDir()
	if err := os.Mkdir(filepath.Join(tmpDir, "alpha"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(tmpDir, "note.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatal(err)
	}
	resp, err = http.Get(srv.URL + "/api/local/list?path=" + url.QueryEscape(tmpDir))
	if err != nil {
		t.Fatalf("GET /api/local/list failed: %v", err)
	}
	var listing types.ListDirResult
	if err := json.NewDecoder(resp.Body).Decode(&listing); err != nil {
		resp.Body.Close()
		t.Fatalf("decode local list: %v", err)
	}
	resp.Body.Close()
	if len(listing.Entries) != 2 || !listing.Entries[0].IsDir || listing.Entries[0].Name != "alpha" {
		t.Fatalf("expected dirs sorted first, got %+v", listing.Entries)
	}
}

func TestListAvailableShellsAndWindowMaximizedRoutes(t *testing.T) {
	app, _ := newTestApp(t)

	if app.WindowIsMaximised() {
		t.Fatalf("expected WindowIsMaximised() == false in dev/test mode")
	}

	shells := app.ListAvailableShells()
	if len(shells) == 0 {
		t.Fatalf("expected at least one detected local shell")
	}
	for _, s := range shells {
		if s.ID == "" || s.Name == "" || s.Path == "" || s.Kind == "" {
			t.Fatalf("incomplete ShellOption returned: %+v", s)
		}
	}
	if runtime.GOOS == "windows" {
		foundCmd := false
		foundPS := false
		for _, s := range shells {
			if s.Kind == "cmd" {
				foundCmd = true
			}
			if s.Kind == "powershell" {
				foundPS = true
			}
		}
		if !foundCmd || !foundPS {
			t.Fatalf("expected Windows shells cmd and powershell in %+v", shells)
		}
	}

	srv := httptest.NewServer(withCORS(app.devMux()))
	defer srv.Close()

	resp, err := http.Get(srv.URL + "/api/window/maximized")
	if err != nil {
		t.Fatalf("GET /api/window/maximized failed: %v", err)
	}
	var maxBody struct {
		Maximized bool `json:"maximized"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&maxBody); err != nil {
		resp.Body.Close()
		t.Fatalf("decode /api/window/maximized: %v", err)
	}
	resp.Body.Close()
	if maxBody.Maximized {
		t.Fatalf("expected maximized=false in dev server mode")
	}

	resp, err = http.Get(srv.URL + "/api/shells")
	if err != nil {
		t.Fatalf("GET /api/shells failed: %v", err)
	}
	var httpShells []types.ShellOption
	if err := json.NewDecoder(resp.Body).Decode(&httpShells); err != nil {
		resp.Body.Close()
		t.Fatalf("decode /api/shells: %v", err)
	}
	resp.Body.Close()
	if len(httpShells) != len(shells) {
		t.Fatalf("expected /api/shells count %d to match ListAvailableShells %d", len(httpShells), len(shells))
	}
}

func TestAppLocalFilePreviewWriteAndHTTPRoutes(t *testing.T) {
	app, _ := newTestApp(t)
	tmpDir := t.TempDir()

	mdPath := filepath.Join(tmpDir, "notes.md")
	if err := os.WriteFile(mdPath, []byte("# Title\n\nhello\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	binPath := filepath.Join(tmpDir, "blob.bin")
	if err := os.WriteFile(binPath, []byte{0x7f, 'E', 'L', 'F', 0x00, 0x01}, 0o644); err != nil {
		t.Fatal(err)
	}

	preview, err := app.PreviewLocalFile(mdPath)
	if err != nil {
		t.Fatalf("PreviewLocalFile(md) failed: %v", err)
	}
	if preview.Kind != "markdown" || !preview.Editable || preview.LineCount < 3 {
		t.Fatalf("unexpected markdown preview: %+v", preview)
	}

	if err := app.WriteLocalTextFile(mdPath, "# Updated\n\nline 2\n"); err != nil {
		t.Fatalf("WriteLocalTextFile failed: %v", err)
	}
	updated, err := app.PreviewLocalFile(mdPath)
	if err != nil || !strings.Contains(updated.Content, "# Updated") {
		t.Fatalf("expected updated markdown content, got %+v (err=%v)", updated, err)
	}

	srv := httptest.NewServer(withCORS(app.devMux()))
	defer srv.Close()

	// POST /api/local/preview
	body, _ := json.Marshal(map[string]string{"path": binPath})
	resp, err := http.Post(srv.URL+"/api/local/preview", "application/json", bytes.NewReader(body))
	if err != nil {
		t.Fatalf("POST /api/local/preview failed: %v", err)
	}
	var binPreview types.FilePreviewResult
	if err := json.NewDecoder(resp.Body).Decode(&binPreview); err != nil {
		resp.Body.Close()
		t.Fatalf("decode binary preview: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || binPreview.Kind != "binary" || !strings.Contains(binPreview.HexPreview, "ELF") {
		t.Fatalf("unexpected binary preview response (%d): %+v", resp.StatusCode, binPreview)
	}

	// POST /api/local/write
	writeBody, _ := json.Marshal(map[string]string{"path": mdPath, "content": "# Via HTTP\n"})
	resp, err = http.Post(srv.URL+"/api/local/write", "application/json", bytes.NewReader(writeBody))
	if err != nil {
		t.Fatalf("POST /api/local/write failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("expected 204 from /api/local/write, got %d", resp.StatusCode)
	}

	// POST /api/sftp/preview on unknown host returns clean 400 error
	remoteBody, _ := json.Marshal(map[string]string{"hostId": "missing-host", "path": "/etc/hosts"})
	resp, err = http.Post(srv.URL+"/api/sftp/preview", "application/json", bytes.NewReader(remoteBody))
	if err != nil {
		t.Fatalf("POST /api/sftp/preview failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected 400 for missing host on /api/sftp/preview, got %d", resp.StatusCode)
	}
}

func TestAppMonitorBatchExecAndHostNotes(t *testing.T) {
	app, _ := newTestApp(t)

	host, err := app.SaveHost(types.Host{
		Label:    "notes-box",
		Address:  "127.0.0.1",
		Username: "ops",
		AuthType: "password",
		Favorite: true,
	})
	if err != nil {
		t.Fatalf("SaveHost failed: %v", err)
	}
	if !host.Favorite {
		t.Fatalf("expected Favorite=true preserved")
	}

	metrics, err := app.GetServerMetrics("__local__")
	if err != nil {
		t.Fatalf("GetServerMetrics(__local__) failed: %v", err)
	}
	if metrics.Hostname == "" || metrics.CPUCores <= 0 || metrics.MemTotalBytes == 0 || len(metrics.Disks) == 0 {
		t.Fatalf("unexpected local ServerMetrics: %+v", metrics)
	}

	if err := app.SaveHostNotes(host.ID, "## Runbook\nCheck systemd"); err != nil {
		t.Fatalf("SaveHostNotes failed: %v", err)
	}
	snap, err := app.GetVaultSnapshot()
	if err != nil || len(snap.Hosts) != 1 || snap.Hosts[0].Notes != "## Runbook\nCheck systemd" {
		t.Fatalf("expected persisted host notes, got %+v (err=%v)", snap.Hosts, err)
	}

	srv := httptest.NewServer(withCORS(app.devMux()))
	defer srv.Close()

	// POST /api/monitor/metrics
	mBody, _ := json.Marshal(map[string]string{"hostId": "__local__"})
	resp, err := http.Post(srv.URL+"/api/monitor/metrics", "application/json", bytes.NewReader(mBody))
	if err != nil {
		t.Fatalf("POST /api/monitor/metrics failed: %v", err)
	}
	var httpMetrics types.ServerMetrics
	if err := json.NewDecoder(resp.Body).Decode(&httpMetrics); err != nil {
		resp.Body.Close()
		t.Fatalf("decode /api/monitor/metrics: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || httpMetrics.CPUCores <= 0 || httpMetrics.MemTotalBytes == 0 {
		t.Fatalf("unexpected /api/monitor/metrics response (%d): %+v", resp.StatusCode, httpMetrics)
	}

	// POST /api/hosts/notes
	nBody, _ := json.Marshal(map[string]string{"hostId": host.ID, "notes": "# Updated via HTTP"})
	resp, err = http.Post(srv.URL+"/api/hosts/notes", "application/json", bytes.NewReader(nBody))
	if err != nil {
		t.Fatalf("POST /api/hosts/notes failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("expected 204 from /api/hosts/notes, got %d", resp.StatusCode)
	}
	snap2, err := app.GetVaultSnapshot()
	if err != nil || snap2.Hosts[0].Notes != "# Updated via HTTP" {
		t.Fatalf("expected updated host notes via HTTP, got %+v (err=%v)", snap2.Hosts, err)
	}

	// POST /api/ssh/batch-exec (missing host returns per-host error item cleanly)
	bBody, _ := json.Marshal(map[string]any{
		"hostIds":    []string{"missing-host-1"},
		"command":    "uptime",
		"timeoutSec": 5,
	})
	resp, err = http.Post(srv.URL+"/api/ssh/batch-exec", "application/json", bytes.NewReader(bBody))
	if err != nil {
		t.Fatalf("POST /api/ssh/batch-exec failed: %v", err)
	}
	var batchRes []types.BatchExecResult
	if err := json.NewDecoder(resp.Body).Decode(&batchRes); err != nil {
		resp.Body.Close()
		t.Fatalf("decode /api/ssh/batch-exec: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || len(batchRes) != 1 || batchRes[0].Error == "" {
		t.Fatalf("unexpected /api/ssh/batch-exec response (%d): %+v", resp.StatusCode, batchRes)
	}
}

func TestAppAllStarsTelnetHistoryTranscriptSyncAIAndNetTools(t *testing.T) {
	app, _ := newTestApp(t)
	srv := httptest.NewServer(withCORS(app.devMux()))
	defer srv.Close()

	// 1. Mock Telnet TCP echo server + OpenTelnetSession + OpenSSHSession(Protocol="telnet")
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func(conn net.Conn) {
				defer conn.Close()
				buf := make([]byte, 256)
				for {
					n, err := conn.Read(buf)
					if n > 0 {
						_, _ = conn.Write(buf[:n])
					}
					if err != nil {
						return
					}
				}
			}(c)
		}
	}()
	hostStr, portStr, _ := net.SplitHostPort(ln.Addr().String())
	portNum, _ := strconv.Atoi(portStr)

	telBody, _ := json.Marshal(map[string]any{
		"address": hostStr,
		"port":    portNum,
		"cols":    90,
		"rows":    28,
	})
	resp, err := http.Post(srv.URL+"/api/sessions/telnet", "application/json", bytes.NewReader(telBody))
	if err != nil {
		t.Fatalf("POST /api/sessions/telnet failed: %v", err)
	}
	var telRes types.SessionOpenResult
	if err := json.NewDecoder(resp.Body).Decode(&telRes); err != nil {
		resp.Body.Close()
		t.Fatalf("decode telnet session: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || telRes.Kind != "telnet" || telRes.SessionID == "" {
		t.Fatalf("unexpected telnet SessionOpenResult (%d): %+v", resp.StatusCode, telRes)
	}
	_ = app.CloseSession(telRes.SessionID)

	savedTelnetHost, err := app.SaveHost(types.Host{
		Label:    "switch-telnet",
		Address:  hostStr,
		Port:     portNum,
		Username: "admin",
		Protocol: "telnet",
		AuthType: "password",
	})
	if err != nil {
		t.Fatalf("SaveHost(telnet) failed: %v", err)
	}
	hostTelRes, err := app.OpenSSHSession(savedTelnetHost.ID, 80, 24)
	if err != nil || hostTelRes.Kind != "telnet" {
		t.Fatalf("expected OpenSSHSession to route Protocol=telnet cleanly, got %+v (err=%v)", hostTelRes, err)
	}
	_ = app.CloseSession(hostTelRes.SessionID)

	// 2. Command History record + clear
	histBody, _ := json.Marshal(map[string]string{
		"command":   "docker ps -a",
		"hostId":    savedTelnetHost.ID,
		"hostLabel": "switch-telnet",
	})
	resp, err = http.Post(srv.URL+"/api/history/record", "application/json", bytes.NewReader(histBody))
	if err != nil {
		t.Fatalf("POST /api/history/record failed: %v", err)
	}
	var hist []types.CommandHistoryEntry
	if err := json.NewDecoder(resp.Body).Decode(&hist); err != nil {
		resp.Body.Close()
		t.Fatalf("decode /api/history/record: %v", err)
	}
	resp.Body.Close()
	if len(hist) != 1 || hist[0].Command != "docker ps -a" {
		t.Fatalf("unexpected command history: %+v", hist)
	}
	resp, err = http.Post(srv.URL+"/api/history/clear", "application/json", nil)
	if err != nil {
		t.Fatalf("POST /api/history/clear failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("expected 204 from /api/history/clear, got %d", resp.StatusCode)
	}

	// 3. Transcript save
	trBody, _ := json.Marshal(map[string]string{
		"defaultName": "session-test.log",
		"content":     "echo hello\nhello\n",
	})
	resp, err = http.Post(srv.URL+"/api/transcript/save", "application/json", bytes.NewReader(trBody))
	if err != nil {
		t.Fatalf("POST /api/transcript/save failed: %v", err)
	}
	var trOut struct {
		Path string `json:"path"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&trOut); err != nil {
		resp.Body.Close()
		t.Fatalf("decode /api/transcript/save: %v", err)
	}
	resp.Body.Close()
	if trOut.Path == "" {
		t.Fatalf("expected non-empty transcript path")
	}
	_ = os.Remove(trOut.Path)

	// 4. Cloud Sync (WebDAV mock)
	var storedBlob string
	davSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodHead, "PROPFIND":
			w.WriteHeader(http.StatusOK)
		case http.MethodPut:
			var buf bytes.Buffer
			_, _ = buf.ReadFrom(r.Body)
			storedBlob = buf.String()
			w.WriteHeader(http.StatusCreated)
		case http.MethodGet:
			_, _ = w.Write([]byte(storedBlob))
		}
	}))
	defer davSrv.Close()

	syncCfg := types.CloudSyncConfig{
		Enabled:        true,
		Provider:       "webdav",
		Endpoint:       davSrv.URL,
		Username:       "u",
		Token:          "p",
		SyncPassphrase: "sync-secret-passphrase",
	}
	sBody, _ := json.Marshal(syncCfg)
	resp, err = http.Post(srv.URL+"/api/sync/test", "application/json", bytes.NewReader(sBody))
	if err != nil {
		t.Fatalf("POST /api/sync/test failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 from /api/sync/test, got %d", resp.StatusCode)
	}
	resp, err = http.Post(srv.URL+"/api/sync/push", "application/json", bytes.NewReader(sBody))
	if err != nil {
		t.Fatalf("POST /api/sync/push failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || storedBlob == "" {
		t.Fatalf("expected /api/sync/push to store encrypted blob, status=%d", resp.StatusCode)
	}
	resp, err = http.Post(srv.URL+"/api/sync/pull", "application/json", bytes.NewReader(sBody))
	if err != nil {
		t.Fatalf("POST /api/sync/pull failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 from /api/sync/pull, got %d", resp.StatusCode)
	}

	// 5. AI Query (OpenAI-compatible mock)
	aiMock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		respJSON, _ := json.Marshal(map[string]any{
			"model": "mock-gpt",
			"choices": []map[string]any{
				{"message": map[string]string{"content": "查看端口：\n```bash\nss -tulpn\n```"}},
			},
		})
		_, _ = w.Write(respJSON)
	}))
	defer aiMock.Close()

	snap, err := app.GetVaultSnapshot()
	if err != nil {
		t.Fatal(err)
	}
	snap.Settings.AIConfig = types.AIConfig{
		Provider: "custom",
		BaseURL:  aiMock.URL,
		APIKey:   "test-key",
		Model:    "mock-gpt",
	}
	if _, err := app.SaveSettings(snap.Settings); err != nil {
		t.Fatal(err)
	}
	aiBody, _ := json.Marshal(types.AIRequest{Prompt: "check ports", Mode: "generate"})
	resp, err = http.Post(srv.URL+"/api/ai/query", "application/json", bytes.NewReader(aiBody))
	if err != nil {
		t.Fatalf("POST /api/ai/query failed: %v", err)
	}
	var aiRes types.AIResponse
	if err := json.NewDecoder(resp.Body).Decode(&aiRes); err != nil {
		resp.Body.Close()
		t.Fatalf("decode /api/ai/query: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || aiRes.SuggestedCommand != "ss -tulpn" {
		t.Fatalf("unexpected /api/ai/query response (%d): %+v", resp.StatusCode, aiRes)
	}

	// 6. NetTools: Ping, PortScan, DNSLookup, LocalInterfaces
	pingBody, _ := json.Marshal(map[string]any{"host": hostStr, "port": portNum, "timeoutMs": 1000})
	resp, err = http.Post(srv.URL+"/api/net/ping", "application/json", bytes.NewReader(pingBody))
	if err != nil {
		t.Fatalf("POST /api/net/ping failed: %v", err)
	}
	var pingRes types.PingResult
	if err := json.NewDecoder(resp.Body).Decode(&pingRes); err != nil {
		resp.Body.Close()
		t.Fatalf("decode /api/net/ping: %v", err)
	}
	resp.Body.Close()
	if !pingRes.Reachable {
		t.Fatalf("expected reachable ping result, got %+v", pingRes)
	}

	scanBody, _ := json.Marshal(map[string]any{"host": hostStr, "portsSpec": portStr, "timeoutMs": 500})
	resp, err = http.Post(srv.URL+"/api/net/portscan", "application/json", bytes.NewReader(scanBody))
	if err != nil {
		t.Fatalf("POST /api/net/portscan failed: %v", err)
	}
	var scanRes []types.PortScanResult
	if err := json.NewDecoder(resp.Body).Decode(&scanRes); err != nil {
		resp.Body.Close()
		t.Fatalf("decode /api/net/portscan: %v", err)
	}
	resp.Body.Close()
	if len(scanRes) != 1 || !scanRes[0].Open {
		t.Fatalf("expected open port scan result, got %+v", scanRes)
	}

	dnsBody, _ := json.Marshal(map[string]string{"host": "localhost"})
	resp, err = http.Post(srv.URL+"/api/net/dns", "application/json", bytes.NewReader(dnsBody))
	if err != nil {
		t.Fatalf("POST /api/net/dns failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 from /api/net/dns, got %d", resp.StatusCode)
	}

	resp, err = http.Get(srv.URL + "/api/net/interfaces")
	if err != nil {
		t.Fatalf("GET /api/net/interfaces failed: %v", err)
	}
	var ifaces []types.LocalNetworkInterface
	if err := json.NewDecoder(resp.Body).Decode(&ifaces); err != nil {
		resp.Body.Close()
		t.Fatalf("decode /api/net/interfaces: %v", err)
	}
	resp.Body.Close()
	if len(ifaces) == 0 {
		t.Fatalf("expected non-empty network interfaces list")
	}
}

func TestVaultPathFlagAndEnvOverride(t *testing.T) {
	envVault := filepath.Join(t.TempDir(), "env-vault.tgod")
	flagVault := filepath.Join(t.TempDir(), "flag-vault.tgod")

	t.Setenv("TERMGOD_VAULT_PATH", envVault)
	if got := resolveVaultPathFromFlagOrEnv(""); got != envVault {
		t.Fatalf("expected env vault path %q, got %q", envVault, got)
	}
	if got := resolveVaultPathFromFlagOrEnv(flagVault); got != flagVault {
		t.Fatalf("expected flag vault path %q to take precedence, got %q", flagVault, got)
	}

	app := NewApp()
	defer app.shutdown(context.Background())

	st, err := app.GetVaultState()
	if err != nil {
		t.Fatalf("GetVaultState failed: %v", err)
	}
	if st.VaultPath != envVault {
		t.Fatalf("expected NewApp() to honor TERMGOD_VAULT_PATH=%q, got %q", envVault, st.VaultPath)
	}
}

func TestSystemFontsAndUpdateHTTPRoutes(t *testing.T) {
	app, _ := newTestApp(t)
	srv := httptest.NewServer(withCORS(app.devMux()))
	defer srv.Close()

	// 1. ListSystemFonts & GET /api/system/fonts
	fonts := app.ListSystemFonts()
	if fonts == nil {
		t.Fatalf("expected non-nil font slice")
	}
	if runtime.GOOS == "windows" && len(fonts) == 0 {
		t.Fatalf("expected installed Windows fonts from registry")
	}
	for _, f := range fonts {
		if strings.HasPrefix(f, "@") || strings.Contains(f, "(TrueType)") || strings.Contains(f, "(OpenType)") {
			t.Fatalf("unexpected raw font registry suffix or vertical prefix: %q", f)
		}
	}

	resp, err := http.Get(srv.URL + "/api/system/fonts")
	if err != nil {
		t.Fatalf("GET /api/system/fonts failed: %v", err)
	}
	var httpFonts []string
	if err := json.NewDecoder(resp.Body).Decode(&httpFonts); err != nil {
		resp.Body.Close()
		t.Fatalf("decode /api/system/fonts: %v", err)
	}
	resp.Body.Close()
	if len(httpFonts) != len(fonts) {
		t.Fatalf("expected /api/system/fonts len %d == %d", len(httpFonts), len(fonts))
	}

	// 2. OpenExternalURL validation & route
	badURLPayload, _ := json.Marshal(map[string]string{"url": "javascript:alert(1)"})
	resp, err = http.Post(srv.URL+"/api/system/open-url", "application/json", bytes.NewReader(badURLPayload))
	if err != nil {
		t.Fatalf("POST invalid /api/system/open-url failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected 400 for unsafe URL scheme, got %d", resp.StatusCode)
	}

	goodURLPayload, _ := json.Marshal(map[string]string{"url": "https://github.com/wutianxiang991216/TermGod/releases"})
	resp, err = http.Post(srv.URL+"/api/system/open-url", "application/json", bytes.NewReader(goodURLPayload))
	if err != nil {
		t.Fatalf("POST valid /api/system/open-url failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("expected 204 for valid https URL, got %d", resp.StatusCode)
	}

	// 3. Auto-update endpoints against mock GitHub Releases server
	installerPayload := []byte("mock-termgod-installer-payload-v9.9.9")
	sum := sha256.Sum256(installerPayload)
	sumHex := hex.EncodeToString(sum[:])

	var mockGH *httptest.Server
	mockGH = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/releases/latest":
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"tag_name":     "v9.9.9",
				"name":         "TermGod v9.9.9",
				"body":         "## Highlights\n- Custom Fonts & Unified Layout",
				"html_url":     mockGH.URL + "/releases/tag/v9.9.9",
				"published_at": "2026-12-23T12:00:00Z",
				"assets": []map[string]any{
					{
						"name":                 "TermGod-9.9.9-windows-amd64-setup.exe",
						"browser_download_url": mockGH.URL + "/dl/setup.exe",
						"size":                 len(installerPayload),
					},
					{
						"name":                 "TermGod-9.9.9-windows-amd64-portable.zip",
						"browser_download_url": mockGH.URL + "/dl/portable.zip",
						"size":                 len(installerPayload),
					},
					{
						"name":                 "TermGod-9.9.9-macos-universal.dmg",
						"browser_download_url": mockGH.URL + "/dl/TermGod.dmg",
						"size":                 len(installerPayload),
					},
					{
						"name":                 "TermGod-9.9.9-linux-amd64.AppImage",
						"browser_download_url": mockGH.URL + "/dl/TermGod.AppImage",
						"size":                 len(installerPayload),
					},
					{
						"name":                 "TermGod-9.9.9-linux-amd64.deb",
						"browser_download_url": mockGH.URL + "/dl/TermGod.deb",
						"size":                 len(installerPayload),
					},
					{
						"name":                 "SHA256SUMS.txt",
						"browser_download_url": mockGH.URL + "/dl/SHA256SUMS.txt",
						"size":                 128,
					},
				},
			})
		case "/dl/portable.zip", "/dl/setup.exe", "/dl/TermGod.dmg", "/dl/TermGod.AppImage", "/dl/TermGod.deb":
			w.Header().Set("Content-Type", "application/octet-stream")
			_, _ = w.Write(installerPayload)
		case "/dl/SHA256SUMS.txt":
			w.Header().Set("Content-Type", "text/plain")
			_, _ = fmt.Fprintf(w, "%s  TermGod-9.9.9-windows-amd64-portable.zip\n%s  TermGod-9.9.9-windows-amd64-setup.exe\n%s  TermGod-9.9.9-macos-universal.dmg\n%s  TermGod-9.9.9-linux-amd64.AppImage\n%s  TermGod-9.9.9-linux-amd64.deb\n", sumHex, sumHex, sumHex, sumHex, sumHex)
		default:
			http.NotFound(w, r)
		}
	}))
	defer mockGH.Close()
	t.Setenv("TERMGOD_UPDATE_API_URL", mockGH.URL+"/releases/latest")

	resp, err = http.Get(srv.URL + "/api/update/version")
	if err != nil {
		t.Fatalf("GET /api/update/version failed: %v", err)
	}
	var verInfo types.AppVersionInfo
	if err := json.NewDecoder(resp.Body).Decode(&verInfo); err != nil {
		resp.Body.Close()
		t.Fatalf("decode /api/update/version: %v", err)
	}
	resp.Body.Close()
	if verInfo.Version == "" || !strings.Contains(verInfo.RepoURL, "TermGod") {
		t.Fatalf("unexpected AppVersionInfo: %+v", verInfo)
	}

	resp, err = http.Post(srv.URL+"/api/update/check", "application/json", bytes.NewReader([]byte(`{"force":true}`)))
	if err != nil {
		t.Fatalf("POST /api/update/check failed: %v", err)
	}
	var checkRes types.UpdateCheckResult
	if err := json.NewDecoder(resp.Body).Decode(&checkRes); err != nil {
		resp.Body.Close()
		t.Fatalf("decode /api/update/check: %v", err)
	}
	resp.Body.Close()
	if !checkRes.HasUpdate || checkRes.LatestVersion != "9.9.9" || checkRes.RecommendedAsset == nil || checkRes.ChecksumsURL == "" {
		t.Fatalf("unexpected /api/update/check result: %+v", checkRes)
	}

	dlReq, _ := json.Marshal(map[string]string{
		"downloadUrl":  checkRes.RecommendedAsset.DownloadURL,
		"fileName":     checkRes.RecommendedAsset.Name,
		"version":      checkRes.LatestVersion,
		"checksumsUrl": checkRes.ChecksumsURL,
	})
	resp, err = http.Post(srv.URL+"/api/update/download", "application/json", bytes.NewReader(dlReq))
	if err != nil {
		t.Fatalf("POST /api/update/download failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("expected 204 from /api/update/download, got %d", resp.StatusCode)
	}

	deadline := time.Now().Add(5 * time.Second)
	var finalSt types.UpdateProgressStatus
	for time.Now().Before(deadline) {
		resp, err = http.Get(srv.URL + "/api/update/status")
		if err != nil {
			t.Fatalf("GET /api/update/status failed: %v", err)
		}
		if err := json.NewDecoder(resp.Body).Decode(&finalSt); err != nil {
			resp.Body.Close()
			t.Fatalf("decode /api/update/status: %v", err)
		}
		resp.Body.Close()
		if finalSt.Phase == "downloaded" || finalSt.Phase == "error" {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	if finalSt.Phase != "downloaded" || finalSt.DownloadedPath == "" {
		t.Fatalf("expected downloaded phase, got %+v", finalSt)
	}
	t.Cleanup(func() {
		_ = os.RemoveAll(filepath.Dir(finalSt.DownloadedPath))
	})

	resp, err = http.Post(srv.URL+"/api/update/cancel", "application/json", nil)
	if err != nil {
		t.Fatalf("POST /api/update/cancel failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("expected 204 from /api/update/cancel, got %d", resp.StatusCode)
	}
}
