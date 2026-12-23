package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"termgod/internal/types"
)

// runDevServer starts the local HTTP API server used in --dev-server mode for browser and Playwright testing.
func (a *App) runDevServer(ctx context.Context, addr string) error {
	mux := a.devMux()
	srv := &http.Server{
		Addr:              addr,
		Handler:           withCORS(mux),
		ReadHeaderTimeout: 10 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Printf("TermGod dev server listening on http://%s", addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
		close(errCh)
	}()

	select {
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return srv.Shutdown(shutdownCtx)
	case err := <-errCh:
		return err
	}
}

func (a *App) devMux() *http.ServeMux {
	mux := http.NewServeMux()

	// Stream endpoint & window / shells metadata
	mux.HandleFunc("GET /api/stream/endpoint", func(w http.ResponseWriter, r *http.Request) {
		writeResult(w, a.GetStreamEndpoint)
	})
	mux.HandleFunc("GET /api/window/maximized", func(w http.ResponseWriter, r *http.Request) {
		writeJSONOrErr(w, map[string]bool{"maximized": a.WindowIsMaximised()}, nil)
	})
	mux.HandleFunc("GET /api/shells", func(w http.ResponseWriter, r *http.Request) {
		writeJSONOrErr(w, a.ListAvailableShells(), nil)
	})
	mux.HandleFunc("GET /api/system/fonts", func(w http.ResponseWriter, r *http.Request) {
		writeJSONOrErr(w, a.ListSystemFonts(), nil)
	})
	mux.HandleFunc("POST /api/system/open-url", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			URL    string `json:"url"`
			RawURL string `json:"rawUrl"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		target := strings.TrimSpace(body.URL)
		if target == "" {
			target = strings.TrimSpace(body.RawURL)
		}
		writeEmptyOrErr(w, a.OpenExternalURL(target))
	})

	// Auto-update
	mux.HandleFunc("GET /api/update/version", func(w http.ResponseWriter, r *http.Request) {
		writeJSONOrErr(w, a.GetAppVersionInfo(), nil)
	})
	mux.HandleFunc("POST /api/update/check", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Force bool `json:"force"`
		}
		if r.Body != nil {
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil && !errors.Is(err, io.EOF) {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
		}
		res, err := a.CheckForUpdates(body.Force)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("GET /api/update/status", func(w http.ResponseWriter, r *http.Request) {
		writeJSONOrErr(w, a.GetUpdateStatus(), nil)
	})
	mux.HandleFunc("POST /api/update/download", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			DownloadURL  string `json:"downloadUrl"`
			FileName     string `json:"fileName"`
			Version      string `json:"version"`
			ChecksumsURL string `json:"checksumsUrl"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		writeEmptyOrErr(w, a.StartUpdateDownload(body.DownloadURL, body.FileName, body.Version, body.ChecksumsURL))
	})
	mux.HandleFunc("POST /api/update/cancel", func(w http.ResponseWriter, r *http.Request) {
		writeEmptyOrErr(w, a.CancelUpdateDownload())
	})
	mux.HandleFunc("POST /api/update/install", func(w http.ResponseWriter, r *http.Request) {
		writeEmptyOrErr(w, a.InstallDownloadedUpdate())
	})

	// Vault
	mux.HandleFunc("GET /api/vault/state", func(w http.ResponseWriter, r *http.Request) {
		writeResult(w, a.GetVaultState)
	})
	mux.HandleFunc("GET /api/vault/snapshot", func(w http.ResponseWriter, r *http.Request) {
		writeResult(w, a.GetVaultSnapshot)
	})
	mux.HandleFunc("POST /api/vault/unlock", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Password string `json:"password"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.UnlockVault(body.Password)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/vault/lock", func(w http.ResponseWriter, r *http.Request) {
		writeEmptyOrErr(w, a.LockVault())
	})
	mux.HandleFunc("POST /api/vault/password", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CurrentPassword string `json:"currentPassword"`
			NewPassword     string `json:"newPassword"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.SetMasterPassword(body.CurrentPassword, body.NewPassword)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/vault/export", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Password string `json:"password"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		data, err := a.ExportVault(body.Password)
		writeJSONOrErr(w, map[string]string{"data": data}, err)
	})
	mux.HandleFunc("POST /api/vault/import", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Data     string `json:"data"`
			Password string `json:"password"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.ImportVault(body.Data, body.Password)
		writeJSONOrErr(w, res, err)
	})

	// Hosts & Groups
	mux.HandleFunc("POST /api/hosts", func(w http.ResponseWriter, r *http.Request) {
		var host types.Host
		if !decodeJSON(w, r, &host) {
			return
		}
		res, err := a.SaveHost(host)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("DELETE /api/hosts/{id}", func(w http.ResponseWriter, r *http.Request) {
		writeEmptyOrErr(w, a.DeleteHost(r.PathValue("id")))
	})
	mux.HandleFunc("POST /api/hosts/import-ssh-config", func(w http.ResponseWriter, r *http.Request) {
		writeResult(w, a.ImportSSHConfig)
	})
	mux.HandleFunc("POST /api/groups", func(w http.ResponseWriter, r *http.Request) {
		var group types.HostGroup
		if !decodeJSON(w, r, &group) {
			return
		}
		res, err := a.SaveGroup(group)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("DELETE /api/groups/{id}", func(w http.ResponseWriter, r *http.Request) {
		writeEmptyOrErr(w, a.DeleteGroup(r.PathValue("id")))
	})

	// SSH Keys
	mux.HandleFunc("POST /api/keys", func(w http.ResponseWriter, r *http.Request) {
		var key types.SSHKey
		if !decodeJSON(w, r, &key) {
			return
		}
		res, err := a.SaveKey(key)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/keys/generate", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Name       string `json:"name"`
			KeyType    string `json:"keyType"`
			Passphrase string `json:"passphrase"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.GenerateKey(body.Name, body.KeyType, body.Passphrase)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/keys/import-local", func(w http.ResponseWriter, r *http.Request) {
		writeResult(w, a.ImportLocalSSHKeys)
	})
	mux.HandleFunc("DELETE /api/keys/{id}", func(w http.ResponseWriter, r *http.Request) {
		writeEmptyOrErr(w, a.DeleteKey(r.PathValue("id")))
	})

	// Snippets
	mux.HandleFunc("POST /api/snippets", func(w http.ResponseWriter, r *http.Request) {
		var snippet types.Snippet
		if !decodeJSON(w, r, &snippet) {
			return
		}
		res, err := a.SaveSnippet(snippet)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("DELETE /api/snippets/{id}", func(w http.ResponseWriter, r *http.Request) {
		writeEmptyOrErr(w, a.DeleteSnippet(r.PathValue("id")))
	})

	// Port Forwards
	mux.HandleFunc("POST /api/tunnels", func(w http.ResponseWriter, r *http.Request) {
		var pf types.PortForward
		if !decodeJSON(w, r, &pf) {
			return
		}
		res, err := a.SavePortForward(pf)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("DELETE /api/tunnels/{id}", func(w http.ResponseWriter, r *http.Request) {
		writeEmptyOrErr(w, a.DeletePortForward(r.PathValue("id")))
	})
	mux.HandleFunc("POST /api/tunnels/{id}/start", func(w http.ResponseWriter, r *http.Request) {
		res, err := a.StartPortForward(r.PathValue("id"))
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/tunnels/{id}/stop", func(w http.ResponseWriter, r *http.Request) {
		res, err := a.StopPortForward(r.PathValue("id"))
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("GET /api/tunnels/statuses", func(w http.ResponseWriter, r *http.Request) {
		writeResult(w, a.ListPortForwardStatuses)
	})

	// Known Hosts & Host Key Challenge
	mux.HandleFunc("GET /api/known-hosts", func(w http.ResponseWriter, r *http.Request) {
		writeResult(w, a.ListKnownHosts)
	})
	mux.HandleFunc("DELETE /api/known-hosts/{id}", func(w http.ResponseWriter, r *http.Request) {
		writeEmptyOrErr(w, a.DeleteKnownHost(r.PathValue("id")))
	})
	mux.HandleFunc("POST /api/ssh/hostkey-response", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ChallengeID string `json:"challengeId"`
			Accept      bool   `json:"accept"`
			Remember    bool   `json:"remember"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		writeEmptyOrErr(w, a.RespondHostKeyChallenge(body.ChallengeID, body.Accept, body.Remember))
	})

	// Settings
	mux.HandleFunc("POST /api/settings", func(w http.ResponseWriter, r *http.Request) {
		var settings types.AppSettings
		if !decodeJSON(w, r, &settings) {
			return
		}
		res, err := a.SaveSettings(settings)
		writeJSONOrErr(w, res, err)
	})

	// Sessions
	mux.HandleFunc("POST /api/sessions/ssh", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			HostID string `json:"hostId"`
			Cols   int    `json:"cols"`
			Rows   int    `json:"rows"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.OpenSSHSession(body.HostID, body.Cols, body.Rows)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/sessions/quick-ssh", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Target string `json:"target"`
			Cols   int    `json:"cols"`
			Rows   int    `json:"rows"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.OpenQuickSSHSession(body.Target, body.Cols, body.Rows)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/sessions/local", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Shell string `json:"shell"`
			Cols  int    `json:"cols"`
			Rows  int    `json:"rows"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.OpenLocalSession(body.Shell, body.Cols, body.Rows)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("DELETE /api/sessions/{id}", func(w http.ResponseWriter, r *http.Request) {
		writeEmptyOrErr(w, a.CloseSession(r.PathValue("id")))
	})
	mux.HandleFunc("POST /api/sessions/{id}/resize", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Cols int `json:"cols"`
			Rows int `json:"rows"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		writeEmptyOrErr(w, a.ResizeSession(r.PathValue("id"), body.Cols, body.Rows))
	})

	// SFTP & Local Files
	mux.HandleFunc("POST /api/sftp/open", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			HostID string `json:"hostId"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		id, err := a.SFTPOpen(body.HostID)
		writeJSONOrErr(w, map[string]string{"sftpId": id}, err)
	})
	mux.HandleFunc("DELETE /api/sftp/{id}", func(w http.ResponseWriter, r *http.Request) {
		writeEmptyOrErr(w, a.SFTPClose(r.PathValue("id")))
	})
	mux.HandleFunc("GET /api/sftp/{id}/list", func(w http.ResponseWriter, r *http.Request) {
		res, err := a.SFTPListDir(r.PathValue("id"), r.URL.Query().Get("path"))
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("GET /api/local/list", func(w http.ResponseWriter, r *http.Request) {
		res, err := a.LocalListDir(r.URL.Query().Get("path"))
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/sftp/{id}/mkdir", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Path string `json:"path"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		writeEmptyOrErr(w, a.SFTPMkdir(r.PathValue("id"), body.Path))
	})
	mux.HandleFunc("POST /api/sftp/{id}/remove", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Path  string `json:"path"`
			IsDir bool   `json:"isDir"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		writeEmptyOrErr(w, a.SFTPRemove(r.PathValue("id"), body.Path, body.IsDir))
	})
	mux.HandleFunc("POST /api/sftp/{id}/rename", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			OldPath string `json:"oldPath"`
			NewPath string `json:"newPath"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		writeEmptyOrErr(w, a.SFTPRename(r.PathValue("id"), body.OldPath, body.NewPath))
	})
	mux.HandleFunc("POST /api/sftp/{id}/upload", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			LocalPath  string `json:"localPath"`
			RemotePath string `json:"remotePath"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		id, err := a.SFTPUpload(r.PathValue("id"), body.LocalPath, body.RemotePath)
		writeJSONOrErr(w, map[string]string{"transferId": id}, err)
	})
	mux.HandleFunc("POST /api/sftp/{id}/download", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			RemotePath string `json:"remotePath"`
			LocalPath  string `json:"localPath"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		id, err := a.SFTPDownload(r.PathValue("id"), body.RemotePath, body.LocalPath)
		writeJSONOrErr(w, map[string]string{"transferId": id}, err)
	})
	mux.HandleFunc("GET /api/sftp/{id}/file", func(w http.ResponseWriter, r *http.Request) {
		content, err := a.SFTPReadFile(r.PathValue("id"), r.URL.Query().Get("path"))
		writeJSONOrErr(w, map[string]string{"content": content}, err)
	})
	mux.HandleFunc("POST /api/sftp/{id}/file", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Path    string `json:"path"`
			Content string `json:"content"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		writeEmptyOrErr(w, a.SFTPWriteFile(r.PathValue("id"), body.Path, body.Content))
	})
	mux.HandleFunc("POST /api/local/preview", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Path string `json:"path"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.PreviewLocalFile(body.Path)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/local/write", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Path    string `json:"path"`
			Content string `json:"content"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		writeEmptyOrErr(w, a.WriteLocalTextFile(body.Path, body.Content))
	})
	mux.HandleFunc("POST /api/sftp/preview", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			HostID string `json:"hostId"`
			Path   string `json:"path"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.PreviewRemoteFile(body.HostID, body.Path)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/monitor/metrics", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			HostID string `json:"hostId"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.GetServerMetrics(body.HostID)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/ssh/batch-exec", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			HostIDs    []string `json:"hostIds"`
			Command    string   `json:"command"`
			TimeoutSec int      `json:"timeoutSec"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.BatchExecCommand(body.HostIDs, body.Command, body.TimeoutSec)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/hosts/notes", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			HostID string `json:"hostId"`
			Notes  string `json:"notes"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		writeEmptyOrErr(w, a.SaveHostNotes(body.HostID, body.Notes))
	})
	mux.HandleFunc("POST /api/sessions/telnet", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Address string `json:"address"`
			Port    int    `json:"port"`
			Cols    int    `json:"cols"`
			Rows    int    `json:"rows"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.OpenTelnetSession(body.Address, body.Port, body.Cols, body.Rows)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/history/record", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Command   string `json:"command"`
			HostID    string `json:"hostId"`
			HostLabel string `json:"hostLabel"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.RecordCommandHistory(body.Command, body.HostID, body.HostLabel)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/history/clear", func(w http.ResponseWriter, r *http.Request) {
		writeEmptyOrErr(w, a.ClearCommandHistory())
	})
	mux.HandleFunc("POST /api/transcript/save", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			DefaultName string `json:"defaultName"`
			Content     string `json:"content"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		path, err := a.SaveTerminalTranscript(body.DefaultName, body.Content)
		writeJSONOrErr(w, map[string]string{"path": path}, err)
	})
	mux.HandleFunc("POST /api/sync/test", func(w http.ResponseWriter, r *http.Request) {
		var cfg types.CloudSyncConfig
		if !decodeJSON(w, r, &cfg) {
			return
		}
		res, err := a.CloudSyncTest(cfg)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/sync/push", func(w http.ResponseWriter, r *http.Request) {
		var cfg types.CloudSyncConfig
		if !decodeJSON(w, r, &cfg) {
			return
		}
		res, err := a.CloudSyncPush(cfg)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/sync/pull", func(w http.ResponseWriter, r *http.Request) {
		var cfg types.CloudSyncConfig
		if !decodeJSON(w, r, &cfg) {
			return
		}
		res, err := a.CloudSyncPull(cfg)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/ai/query", func(w http.ResponseWriter, r *http.Request) {
		var req types.AIRequest
		if !decodeJSON(w, r, &req) {
			return
		}
		res, err := a.AIQuery(req)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/net/ping", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Host      string `json:"host"`
			Port      int    `json:"port"`
			TimeoutMs int    `json:"timeoutMs"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		writeJSONOrErr(w, a.NetTCPPing(body.Host, body.Port, body.TimeoutMs), nil)
	})
	mux.HandleFunc("POST /api/net/portscan", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Host      string `json:"host"`
			PortsSpec string `json:"portsSpec"`
			TimeoutMs int    `json:"timeoutMs"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.NetPortScan(body.Host, body.PortsSpec, body.TimeoutMs)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("POST /api/net/dns", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Host string `json:"host"`
		}
		if !decodeJSON(w, r, &body) {
			return
		}
		res, err := a.NetDNSLookup(body.Host)
		writeJSONOrErr(w, res, err)
	})
	mux.HandleFunc("GET /api/net/interfaces", func(w http.ResponseWriter, r *http.Request) {
		writeResult(w, a.NetLocalInterfaces)
	})

	return mux
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	if r.Body == nil {
		http.Error(w, "empty request body", http.StatusBadRequest)
		return false
	}
	if err := json.NewDecoder(r.Body).Decode(dst); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return false
	}
	return true
}

func writeResult[T any](w http.ResponseWriter, fn func() (T, error)) {
	res, err := fn()
	writeJSONOrErr(w, res, err)
}

func writeJSONOrErr(w http.ResponseWriter, payload any, err error) {
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(payload); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
	}
}

func writeEmptyOrErr(w http.ResponseWriter, err error) {
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
