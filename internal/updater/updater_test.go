package updater

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"termgod/internal/types"
)

func TestCompareVersions(t *testing.T) {
	cases := []struct {
		a, b string
		want int
	}{
		{"v0.2.0", "0.1.0", 1},
		{"V0.1.0", "0.1.0", 0},
		{"0.1.0", "0.1.1", -1},
		{"1.0.0", "1.0.0-rc.1", 1},
		{"1.0.0-alpha.2", "1.0.0-alpha.10", -1},
		{"1.0.0-alpha.1", "1.0.0-alpha.beta", -1},
		{"1.2.0+build.5", "v1.2.0", 0},
	}
	for _, tc := range cases {
		if got := CompareVersions(tc.a, tc.b); got != tc.want {
			t.Fatalf("CompareVersions(%q, %q) = %d, want %d", tc.a, tc.b, got, tc.want)
		}
	}
}

func TestSelectReleaseAssets(t *testing.T) {
	assets := []types.ReleaseAssetInfo{
		{Name: "TermGod-0.2.0-windows-amd64-setup.exe"},
		{Name: "TermGod-0.2.0-windows-amd64-portable.zip"},
		{Name: "TermGod-0.2.0-macos-universal.dmg"},
		{Name: "TermGod-0.2.0-macos-universal.zip"},
		{Name: "TermGod-0.2.0-linux-amd64.AppImage"},
		{Name: "TermGod-0.2.0-linux-amd64.deb"},
		{Name: "TermGod-0.2.0-linux-amd64.rpm"},
		{Name: "TermGod-0.2.0-linux-amd64.tar.gz"},
	}

	if labelForAsset("TermGod-0.2.0-windows-amd64-setup.exe") != "Windows 安装版 (.exe)" {
		t.Fatal("unexpected Windows setup label")
	}
	if labelForAsset("TermGod-0.2.0-macos-universal.dmg") != "macOS 通用安装镜像 (.dmg)" {
		t.Fatal("unexpected macOS dmg label")
	}
	if labelForAsset("TermGod-0.2.0-linux-amd64.AppImage") != "Linux AppImage" {
		t.Fatal("unexpected Linux AppImage label")
	}

	if rec, out := selectReleaseAssets("windows", "win-nsis", assets); rec == nil || rec.Name != "TermGod-0.2.0-windows-amd64-setup.exe" || !out[0].Recommended {
		t.Fatalf("expected Windows NSIS recommendation, got %+v", rec)
	}
	if rec, out := selectReleaseAssets("windows", "win-portable", assets); rec == nil || rec.Name != "TermGod-0.2.0-windows-amd64-portable.zip" || !out[1].Recommended {
		t.Fatalf("expected Windows portable recommendation, got %+v", rec)
	}
	if rec, out := selectReleaseAssets("darwin", "mac-dmg", assets); rec == nil || rec.Name != "TermGod-0.2.0-macos-universal.dmg" || !out[2].Recommended {
		t.Fatalf("expected macOS dmg recommendation, got %+v", rec)
	}
	if rec, out := selectReleaseAssets("linux", "linux-appimage", assets); rec == nil || rec.Name != "TermGod-0.2.0-linux-amd64.AppImage" || !out[4].Recommended {
		t.Fatalf("expected Linux AppImage recommendation, got %+v", rec)
	}
	if rec, out := selectReleaseAssets("linux", "linux-package", assets); rec == nil || rec.Name != "TermGod-0.2.0-linux-amd64.deb" || !out[5].Recommended {
		t.Fatalf("expected Linux deb recommendation, got %+v", rec)
	}

	// Ensure macOS NEVER matches windows-amd64-portable.zip when no macOS assets are present.
	winOnly := []types.ReleaseAssetInfo{
		{Name: "TermGod-0.2.0-windows-amd64-setup.exe"},
		{Name: "TermGod-0.2.0-windows-amd64-portable.zip"},
	}
	if rec, _ := selectReleaseAssets("darwin", "mac-dmg", winOnly); rec != nil {
		t.Fatalf("expected macOS not to recommend Windows zip, got %+v", rec)
	}
	if isSameOSAsset("darwin", "TermGod-0.2.0-windows-amd64-portable.zip") {
		t.Fatal("isSameOSAsset(darwin) must reject windows zip")
	}
	if !isSameOSAsset("darwin", "TermGod-0.2.0-macos-universal.zip") {
		t.Fatal("isSameOSAsset(darwin) must allow macos zip")
	}
}

func TestCheckForUpdatesCacheAndErrors(t *testing.T) {
	var hits atomic.Int32
	var statusCode atomic.Int32
	statusCode.Store(http.StatusOK)
	tagName := "v0.2.0"

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if !strings.HasPrefix(r.Header.Get("User-Agent"), "TermGod/") {
			http.Error(w, "missing UA", http.StatusBadRequest)
			return
		}
		code := int(statusCode.Load())
		if code != http.StatusOK {
			w.WriteHeader(code)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"tag_name":     tagName,
			"name":         "TermGod " + tagName,
			"body":         "## Highlights\n- Auto-update support",
			"html_url":     "https://github.com/wutianxiang991216/TermGod/releases/tag/" + tagName,
			"published_at": "2026-12-23T12:00:00Z",
			"assets": []map[string]any{
				{"name": "TermGod-0.2.0-windows-amd64-setup.exe", "browser_download_url": "https://example.com/setup.exe", "size": 1000},
				{"name": "TermGod-0.2.0-windows-amd64-portable.zip", "browser_download_url": "https://example.com/port.zip", "size": 900},
				{"name": "TermGod-0.2.0-macos-universal.dmg", "browser_download_url": "https://example.com/TermGod.dmg", "size": 1100},
				{"name": "TermGod-0.2.0-linux-amd64.AppImage", "browser_download_url": "https://example.com/TermGod.AppImage", "size": 1200},
				{"name": "TermGod-0.2.0-linux-amd64.deb", "browser_download_url": "https://example.com/TermGod.deb", "size": 950},
				{"name": "SHA256SUMS.txt", "browser_download_url": "https://example.com/SHA256SUMS.txt", "size": 128},
				{"name": "latest.yml", "browser_download_url": "https://example.com/latest.yml", "size": 50},
			},
		})
	}))
	defer srv.Close()

	mgr := NewManagerWithOptions(nil, srv.URL, srv.Client())
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// 1. Update available + excludes SHA256SUMS.txt and latest.yml from Assets
	res, err := mgr.CheckForUpdates(ctx, false)
	if err != nil {
		t.Fatalf("CheckForUpdates failed: %v", err)
	}
	if !res.HasUpdate || res.LatestVersion != "0.2.0" || res.Cached {
		t.Fatalf("unexpected CheckForUpdates result: %+v", res)
	}
	if len(res.Assets) != 5 || res.ChecksumsURL != "https://example.com/SHA256SUMS.txt" {
		t.Fatalf("unexpected assets/checksums: assets=%+v checksums=%q", res.Assets, res.ChecksumsURL)
	}
	if res.RecommendedAsset == nil || !res.RecommendedAsset.Recommended {
		t.Fatalf("expected non-nil RecommendedAsset, got %+v", res.RecommendedAsset)
	}

	// 2. Cache hit without force
	cachedRes, err := mgr.CheckForUpdates(ctx, false)
	if err != nil || !cachedRes.Cached || hits.Load() != 1 {
		t.Fatalf("expected cached hit with hits=1, got cached=%v hits=%d err=%v", cachedRes.Cached, hits.Load(), err)
	}

	// 3. Force bypasses cache & handles up-to-date tag
	tagName = "v" + CurrentVersion
	upToDate, err := mgr.CheckForUpdates(ctx, true)
	if err != nil || upToDate.HasUpdate || hits.Load() != 2 {
		t.Fatalf("expected up-to-date forced check, got hasUpdate=%v hits=%d err=%v", upToDate.HasUpdate, hits.Load(), err)
	}

	// 4. 404 returns HasUpdate=false cleanly
	statusCode.Store(http.StatusNotFound)
	res404, err := mgr.CheckForUpdates(ctx, true)
	if err != nil || res404.HasUpdate {
		t.Fatalf("expected 404 to return HasUpdate=false err=nil, got %+v err=%v", res404, err)
	}

	// 5. 429 returns friendly rate-limit error
	statusCode.Store(http.StatusTooManyRequests)
	if _, err := mgr.CheckForUpdates(ctx, true); err == nil || !strings.Contains(err.Error(), "429") {
		t.Fatalf("expected 429 rate-limit error, got: %v", err)
	}
}

func TestDownloadVerifySHA256MismatchAndCancel(t *testing.T) {
	payload := bytes.Repeat([]byte("TERMGOD_BINARY_CHUNK_"), 4096) // ~84KB
	sum := sha256.Sum256(payload)
	validHash := hex.EncodeToString(sum[:])

	var badChecksum atomic.Bool
	slowGate := make(chan struct{})

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/pkg.zip":
			w.Header().Set("Content-Length", "86016")
			_, _ = w.Write(payload)
		case "/slow.zip":
			w.Header().Set("Content-Length", "86016")
			_, _ = w.Write(payload[:1024])
			if f, ok := w.(http.Flusher); ok {
				f.Flush()
			}
			select {
			case <-slowGate:
			case <-r.Context().Done():
			}
		case "/SHA256SUMS.txt":
			h := validHash
			if badChecksum.Load() {
				h = strings.Repeat("0", 64)
			}
			_, _ = w.Write([]byte(h + "  TermGod-0.2.0-windows-amd64-portable.zip\n"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	defer close(slowGate)

	var mu sync.Mutex
	var events []types.UpdateProgressStatus
	mgr := NewManagerWithOptions(func(st types.UpdateProgressStatus) {
		mu.Lock()
		events = append(events, st)
		mu.Unlock()
	}, srv.URL, srv.Client())

	// 1. Valid download + SHA-256 verification
	if err := mgr.StartDownload(context.Background(), srv.URL+"/pkg.zip", "TermGod-0.2.0-windows-amd64-portable.zip", "v0.2.0", srv.URL+"/SHA256SUMS.txt"); err != nil {
		t.Fatalf("StartDownload failed: %v", err)
	}
	st := waitForPhase(t, mgr, "downloaded", 5*time.Second)
	if st.DownloadedPath == "" || st.Percent != 100 {
		t.Fatalf("unexpected downloaded status: %+v", st)
	}
	if _, err := os.Stat(st.DownloadedPath); err != nil {
		t.Fatalf("expected downloaded file at %q: %v", st.DownloadedPath, err)
	}
	_ = os.Remove(st.DownloadedPath)
	mu.Lock()
	evCount := len(events)
	mu.Unlock()
	if evCount == 0 {
		t.Fatal("expected StatusEmitter to receive progress updates")
	}

	// 2. SHA-256 mismatch error
	badChecksum.Store(true)
	if err := mgr.StartDownload(context.Background(), srv.URL+"/pkg.zip", "TermGod-0.2.0-windows-amd64-portable.zip", "v0.2.1", srv.URL+"/SHA256SUMS.txt"); err != nil {
		t.Fatalf("StartDownload mismatch test failed: %v", err)
	}
	errSt := waitForPhase(t, mgr, "error", 5*time.Second)
	if !strings.Contains(errSt.Message, "SHA-256") {
		t.Fatalf("expected SHA-256 error message, got %+v", errSt)
	}

	// 3. CancelDownload resets cleanly to idle
	if err := mgr.StartDownload(context.Background(), srv.URL+"/slow.zip", "TermGod-0.2.0-windows-amd64-portable.zip", "v0.2.2", ""); err != nil {
		t.Fatalf("StartDownload cancel test failed: %v", err)
	}
	time.Sleep(50 * time.Millisecond)
	if err := mgr.CancelDownload(); err != nil {
		t.Fatalf("CancelDownload failed: %v", err)
	}
	cancelSt := waitForPhase(t, mgr, "idle", 5*time.Second)
	if !strings.Contains(cancelSt.Message, "取消") {
		t.Fatalf("expected cancellation message, got %+v", cancelSt)
	}
}

func waitForPhase(t *testing.T, mgr *Manager, want string, timeout time.Duration) types.UpdateProgressStatus {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		st := mgr.Status()
		if st.Phase == want {
			return st
		}
		if st.Phase == "error" && want != "error" {
			t.Fatalf("unexpected error while waiting for %s: %+v", want, st)
		}
		time.Sleep(15 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for phase %s (last=%+v)", want, mgr.Status())
	return types.UpdateProgressStatus{}
}
