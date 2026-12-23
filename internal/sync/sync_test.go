package sync

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	gosync "sync"
	"testing"

	"termgod/internal/types"
	"termgod/internal/vault"
)

// Compile-time check that *vault.Manager implements VaultSyncer.
var _ VaultSyncer = (*vault.Manager)(nil)

func newTestVault(t *testing.T) *vault.Manager {
	t.Helper()
	mgr, err := vault.NewManager(filepath.Join(t.TempDir(), "vault.tgod"))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	return mgr
}

func TestWebDAVSyncPushPullAndBadPassphrase(t *testing.T) {
	var (
		mu    gosync.Mutex
		files = map[string]string{}
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, pass, ok := r.BasicAuth()
		if !ok || user != "alice" || pass != "dav-secret" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		mu.Lock()
		defer mu.Unlock()
		switch r.Method {
		case "PROPFIND":
			w.WriteHeader(http.StatusMultiStatus)
		case http.MethodPut:
			b, _ := io.ReadAll(r.Body)
			files[r.URL.Path] = string(b)
			w.WriteHeader(http.StatusCreated)
		case http.MethodGet:
			data, exists := files[r.URL.Path]
			if !exists {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			_, _ = w.Write([]byte(data))
		default:
			w.WriteHeader(http.StatusMethodNotAllowed)
		}
	}))
	defer srv.Close()

	cfg := types.CloudSyncConfig{
		Enabled:        true,
		Provider:       "webdav",
		Endpoint:       srv.URL + "/remote.php/dav/files/alice",
		Username:       "alice",
		Token:          "dav-secret",
		SyncPassphrase: "e2e-sync-password",
	}

	ctx := context.Background()
	st, err := TestConnection(ctx, cfg)
	if err != nil || !st.OK {
		t.Fatalf("TestConnection webdav failed: st=%+v err=%v", st, err)
	}

	src := newTestVault(t)
	if _, err := src.SaveHost(types.Host{Label: "web-01", Address: "10.0.0.5", Username: "ops"}); err != nil {
		t.Fatalf("SaveHost: %v", err)
	}

	pushSt, err := Push(ctx, cfg, src)
	if err != nil || !pushSt.OK || pushSt.HostCount != 1 {
		t.Fatalf("Push webdav failed: st=%+v err=%v", pushSt, err)
	}

	dst := newTestVault(t)
	badCfg := cfg
	badCfg.SyncPassphrase = "wrong-passphrase"
	if _, err := Pull(ctx, badCfg, dst); err == nil {
		t.Fatalf("expected Pull with wrong sync passphrase to fail")
	}

	pullSt, err := Pull(ctx, cfg, dst)
	if err != nil || !pullSt.OK || pullSt.HostCount != 1 {
		t.Fatalf("Pull webdav failed: st=%+v err=%v", pullSt, err)
	}
	snap, err := dst.Snapshot()
	if err != nil || len(snap.Hosts) != 1 || snap.Hosts[0].Label != "web-01" {
		t.Fatalf("pulled snapshot mismatch: err=%v hosts=%+v", err, snap.Hosts)
	}
}

func TestGitHubGistSyncPushPull(t *testing.T) {
	var (
		mu      gosync.Mutex
		content string
		gistID  = "gh_gist_123"
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer gh-token" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		mu.Lock()
		defer mu.Unlock()
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/user":
			_ = json.NewEncoder(w).Encode(map[string]string{"login": "tester"})
		case r.Method == http.MethodPost && r.URL.Path == "/gists":
			var body gistWritePayload
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body.Public {
				t.Errorf("expected private GitHub gist (public: false)")
			}
			content = body.Files[vaultFileName].Content
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(map[string]string{"id": gistID})
		case r.Method == http.MethodPatch && r.URL.Path == "/gists/"+gistID:
			var body gistWritePayload
			_ = json.NewDecoder(r.Body).Decode(&body)
			content = body.Files[vaultFileName].Content
			_ = json.NewEncoder(w).Encode(map[string]string{"id": gistID})
		case r.Method == http.MethodGet && r.URL.Path == "/gists/"+gistID:
			_ = json.NewEncoder(w).Encode(map[string]any{
				"id": gistID,
				"files": map[string]any{
					vaultFileName: map[string]any{
						"content": content,
					},
				},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	cfg := types.CloudSyncConfig{
		Enabled:        true,
		Provider:       "github_gist",
		Endpoint:       srv.URL,
		Token:          "gh-token",
		SyncPassphrase: "gist-secret-passphrase",
	}

	ctx := context.Background()
	if st, err := TestConnection(ctx, cfg); err != nil || !st.OK {
		t.Fatalf("TestConnection github failed: st=%+v err=%v", st, err)
	}

	src := newTestVault(t)
	if _, err := src.SaveHost(types.Host{Label: "gh-host", Address: "192.168.10.1"}); err != nil {
		t.Fatalf("SaveHost: %v", err)
	}

	pushSt, err := Push(ctx, cfg, src)
	if err != nil || !pushSt.OK || pushSt.GistID != gistID {
		t.Fatalf("Push github create failed: st=%+v err=%v", pushSt, err)
	}

	// Update existing gist via PATCH.
	cfg.GistID = pushSt.GistID
	if _, err := src.SaveHost(types.Host{Label: "gh-host-2", Address: "192.168.10.2"}); err != nil {
		t.Fatalf("SaveHost 2: %v", err)
	}
	pushSt2, err := Push(ctx, cfg, src)
	if err != nil || !pushSt2.OK || pushSt2.HostCount != 2 {
		t.Fatalf("Push github patch failed: st=%+v err=%v", pushSt2, err)
	}

	dst := newTestVault(t)
	pullSt, err := Pull(ctx, cfg, dst)
	if err != nil || !pullSt.OK || pullSt.HostCount != 2 {
		t.Fatalf("Pull github failed: st=%+v err=%v", pullSt, err)
	}
	snap, _ := dst.Snapshot()
	if len(snap.Hosts) != 2 {
		t.Fatalf("expected 2 hosts after pull, got %d", len(snap.Hosts))
	}
}

func TestGiteeGistSyncPushPull(t *testing.T) {
	var (
		mu      gosync.Mutex
		content string
		gistID  = "gitee_gist_456"
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("access_token") != "gitee-token" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		mu.Lock()
		defer mu.Unlock()
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/user":
			_ = json.NewEncoder(w).Encode(map[string]string{"login": "gitee_user"})
		case r.Method == http.MethodPost && r.URL.Path == "/gists":
			var body gistWritePayload
			_ = json.NewDecoder(r.Body).Decode(&body)
			content = body.Files[vaultFileName].Content
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(map[string]string{"id": gistID})
		case r.Method == http.MethodPatch && r.URL.Path == "/gists/"+gistID:
			var body gistWritePayload
			_ = json.NewDecoder(r.Body).Decode(&body)
			content = body.Files[vaultFileName].Content
			_ = json.NewEncoder(w).Encode(map[string]string{"id": gistID})
		case r.Method == http.MethodGet && r.URL.Path == "/gists/"+gistID:
			_ = json.NewEncoder(w).Encode(map[string]any{
				"id": gistID,
				"files": map[string]any{
					vaultFileName: map[string]any{
						"content": content,
					},
				},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	cfg := types.CloudSyncConfig{
		Enabled:        true,
		Provider:       "gitee_gist",
		Endpoint:       srv.URL,
		Token:          "gitee-token",
		SyncPassphrase: "gitee-passphrase",
	}

	ctx := context.Background()
	if st, err := TestConnection(ctx, cfg); err != nil || !st.OK {
		t.Fatalf("TestConnection gitee failed: st=%+v err=%v", st, err)
	}

	src := newTestVault(t)
	if _, err := src.SaveHost(types.Host{Label: "gitee-node", Address: "172.16.0.9"}); err != nil {
		t.Fatalf("SaveHost: %v", err)
	}
	pushSt, err := Push(ctx, cfg, src)
	if err != nil || !pushSt.OK || pushSt.GistID != gistID {
		t.Fatalf("Push gitee failed: st=%+v err=%v", pushSt, err)
	}

	cfg.GistID = pushSt.GistID
	dst := newTestVault(t)
	pullSt, err := Pull(ctx, cfg, dst)
	if err != nil || !pullSt.OK || pullSt.HostCount != 1 {
		t.Fatalf("Pull gitee failed: st=%+v err=%v", pullSt, err)
	}
	snap, _ := dst.Snapshot()
	if len(snap.Hosts) != 1 || snap.Hosts[0].Label != "gitee-node" {
		t.Fatalf("pulled gitee snapshot mismatch: %+v", snap.Hosts)
	}
}
