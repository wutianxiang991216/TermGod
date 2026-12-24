package updater

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"termgod/internal/types"
)

var (
	// CurrentVersion is embedded at build time via -ldflags.
	CurrentVersion = "0.1.1"
	// DefaultRepoSlug identifies the upstream GitHub repository for releases.
	DefaultRepoSlug = "wutianxiang991216/TermGod"
)

const (
	checkCacheTTL   = 5 * time.Minute
	checkTimeout    = 8 * time.Second
	downloadChunk   = 32 * 1024
	emitInterval    = 150 * time.Millisecond
)

// StatusEmitter receives real-time update download and verification progress.
type StatusEmitter func(types.UpdateProgressStatus)

type githubRelease struct {
	TagName     string `json:"tag_name"`
	Name        string `json:"name"`
	Body        string `json:"body"`
	HTMLURL     string `json:"html_url"`
	PublishedAt string `json:"published_at"`
	Draft       bool   `json:"draft"`
	Prerelease  bool   `json:"prerelease"`
	Assets      []struct {
		Name               string `json:"name"`
		BrowserDownloadURL string `json:"browser_download_url"`
		Size               int64  `json:"size"`
	} `json:"assets"`
}

// Manager checks GitHub Releases, downloads updates with SHA-256 verification,
// and launches platform installers.
type Manager struct {
	onStatus       StatusEmitter
	apiURLOverride string
	httpClient     *http.Client

	mu             sync.Mutex
	cache          *types.UpdateCheckResult
	cacheAt        time.Time
	status         types.UpdateProgressStatus
	cancelDownload context.CancelFunc
	downloadedPath string
}

// NewManager creates an update manager that notifies onStatus on progress changes.
func NewManager(onStatus StatusEmitter) *Manager {
	return &Manager{
		onStatus: onStatus,
		status:   types.UpdateProgressStatus{Phase: "idle"},
	}
}

// NewManagerWithOptions creates an update manager with optional endpoint and HTTP client overrides (for tests).
func NewManagerWithOptions(onStatus StatusEmitter, apiURLOverride string, client *http.Client) *Manager {
	return &Manager{
		onStatus:       onStatus,
		apiURLOverride: apiURLOverride,
		httpClient:     client,
		status:         types.UpdateProgressStatus{Phase: "idle"},
	}
}

// AppVersionInfo returns the running version, OS/arch, install kind, and repo URL.
func (m *Manager) AppVersionInfo() types.AppVersionInfo {
	return types.AppVersionInfo{
		Version:     normalizeVersion(CurrentVersion),
		Platform:    runtime.GOOS,
		Arch:        runtime.GOARCH,
		InstallKind: detectInstallKind(runtime.GOOS),
		RepoURL:     "https://github.com/" + DefaultRepoSlug,
	}
}

func detectInstallKind(goos string) string {
	switch goos {
	case "windows":
		if exe, err := os.Executable(); err == nil {
			dir := filepath.Dir(exe)
			for _, name := range []string{"unins000.exe", "uninstall.exe", "Uninstall.exe"} {
				if _, statErr := os.Stat(filepath.Join(dir, name)); statErr == nil {
					return "win-nsis"
				}
			}
		}
		return "win-portable"
	case "darwin":
		return "mac-dmg"
	case "linux":
		if os.Getenv("APPIMAGE") != "" {
			return "linux-appimage"
		}
		return "linux-package"
	default:
		return "dev"
	}
}

// Status returns the current update download/verification progress status.
func (m *Manager) Status() types.UpdateProgressStatus {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.status
}

func (m *Manager) setStatus(st types.UpdateProgressStatus) {
	m.mu.Lock()
	m.status = st
	m.mu.Unlock()
	if m.onStatus != nil {
		m.onStatus(st)
	}
}

func (m *Manager) resolveAPIURL() (string, bool) {
	if override := strings.TrimSpace(m.apiURLOverride); override != "" {
		return override, true
	}
	if envURL := strings.TrimSpace(os.Getenv("TERMGOD_UPDATE_API_URL")); envURL != "" {
		return envURL, true
	}
	return fmt.Sprintf("https://api.github.com/repos/%s/releases/latest", DefaultRepoSlug), false
}

func (m *Manager) getHTTPClient(timeout time.Duration) *http.Client {
	if m.httpClient != nil {
		return m.httpClient
	}
	return &http.Client{Timeout: timeout}
}

// CheckForUpdates queries GitHub Releases for a newer version (using a 5-minute TTL cache unless force is true).
func (m *Manager) CheckForUpdates(ctx context.Context, force bool) (types.UpdateCheckResult, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	if !force {
		m.mu.Lock()
		if m.cache != nil && time.Since(m.cacheAt) < checkCacheTTL {
			cached := *m.cache
			cached.Cached = true
			if m.cache.Assets != nil {
				cached.Assets = append([]types.ReleaseAssetInfo(nil), m.cache.Assets...)
			}
			if m.cache.RecommendedAsset != nil {
				recCopy := *m.cache.RecommendedAsset
				cached.RecommendedAsset = &recCopy
			}
			m.mu.Unlock()
			return cached, nil
		}
		m.mu.Unlock()
	}

	info := m.AppVersionInfo()
	apiURL, allowLocalHTTP := m.resolveAPIURL()
	if !isAllowedURL(apiURL, allowLocalHTTP) {
		return types.UpdateCheckResult{}, fmt.Errorf("更新源地址不安全: %s", apiURL)
	}

	m.mu.Lock()
	wasBusy := m.status.Phase == "downloading" || m.status.Phase == "downloaded"
	m.mu.Unlock()
	if !wasBusy {
		m.setStatus(types.UpdateProgressStatus{Phase: "checking", Message: "正在检查更新..."})
	}
	restoreIdle := func() {
		m.mu.Lock()
		isChecking := m.status.Phase == "checking"
		m.mu.Unlock()
		if isChecking {
			m.setStatus(types.UpdateProgressStatus{Phase: "idle"})
		}
	}

	reqCtx, cancel := context.WithTimeout(ctx, checkTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, apiURL, nil)
	if err != nil {
		restoreIdle()
		return types.UpdateCheckResult{}, fmt.Errorf("检查更新请求构建失败: %w", err)
	}
	req.Header.Set("User-Agent", "TermGod/"+info.Version)
	req.Header.Set("Accept", "application/vnd.github+json")

	resp, err := m.getHTTPClient(checkTimeout).Do(req)
	if err != nil {
		restoreIdle()
		return types.UpdateCheckResult{}, errors.New("检查更新失败：无法连接到 GitHub（网络超时或离线），请稍后重试")
	}
	defer resp.Body.Close()

	nowStr := time.Now().UTC().Format(time.RFC3339)

	if resp.StatusCode == http.StatusNotFound {
		restoreIdle()
		res := types.UpdateCheckResult{
			CurrentVersion: info.Version,
			LatestVersion:  info.Version,
			TagName:        "v" + info.Version,
			HasUpdate:      false,
			ReleaseURL:     info.RepoURL + "/releases",
			Platform:       info.Platform,
			Arch:           info.Arch,
			InstallKind:    info.InstallKind,
			Assets:         []types.ReleaseAssetInfo{},
			CheckedAt:      nowStr,
			Source:         "github",
		}
		m.storeCache(res)
		return res, nil
	}

	if resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusTooManyRequests {
		restoreIdle()
		return types.UpdateCheckResult{}, errors.New("GitHub API 请求频率受限（403/429），请稍后再试或前往 Releases 页面手动下载")
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		restoreIdle()
		return types.UpdateCheckResult{}, fmt.Errorf("检查更新失败：GitHub 返回状态码 %d", resp.StatusCode)
	}

	var rel githubRelease
	if err := json.NewDecoder(io.LimitReader(resp.Body, 2*1024*1024)).Decode(&rel); err != nil {
		restoreIdle()
		return types.UpdateCheckResult{}, fmt.Errorf("解析更新信息失败: %w", err)
	}

	latest := normalizeVersion(rel.TagName)
	if latest == "" {
		latest = info.Version
	}

	var checksumsURL string
	assets := make([]types.ReleaseAssetInfo, 0, len(rel.Assets))
	for _, a := range rel.Assets {
		if !isAllowedURL(a.BrowserDownloadURL, allowLocalHTTP) {
			continue
		}
		lower := strings.ToLower(a.Name)
		if lower == "sha256sums.txt" || strings.HasSuffix(lower, ".sha256") || strings.HasSuffix(lower, "sha256sums.txt") {
			if strings.Contains(lower, "sha256sums") {
				checksumsURL = a.BrowserDownloadURL
			}
			continue
		}
		if strings.HasSuffix(lower, ".yml") || strings.HasSuffix(lower, ".yaml") ||
			strings.HasSuffix(lower, ".blockmap") || strings.HasSuffix(lower, ".sig") ||
			strings.HasSuffix(lower, ".asc") {
			continue
		}
		assets = append(assets, types.ReleaseAssetInfo{
			Name:        a.Name,
			DownloadURL: a.BrowserDownloadURL,
			Size:        a.Size,
			Label:       labelForAsset(a.Name),
		})
	}

	rec, assets := selectReleaseAssets(info.Platform, info.InstallKind, assets)

	releaseURL := rel.HTMLURL
	if !isAllowedURL(releaseURL, allowLocalHTTP) {
		releaseURL = info.RepoURL + "/releases"
	}

	res := types.UpdateCheckResult{
		CurrentVersion:   info.Version,
		LatestVersion:    latest,
		TagName:          rel.TagName,
		HasUpdate:        CompareVersions(latest, info.Version) > 0,
		ReleaseName:      rel.Name,
		ReleaseNotes:     rel.Body,
		ReleaseURL:       releaseURL,
		PublishedAt:      rel.PublishedAt,
		Platform:         info.Platform,
		Arch:             info.Arch,
		InstallKind:      info.InstallKind,
		RecommendedAsset: rec,
		ChecksumsURL:     checksumsURL,
		Assets:           assets,
		CheckedAt:        nowStr,
		Source:           "github",
	}

	restoreIdle()
	m.storeCache(res)
	return res, nil
}

func (m *Manager) storeCache(res types.UpdateCheckResult) {
	m.mu.Lock()
	copyRes := res
	m.cache = &copyRes
	m.cacheAt = time.Now()
	m.mu.Unlock()
}

// StartDownload starts an asynchronous download of downloadURL into the temp
// updates directory, verifying SHA-256 against checksumsURL when provided.
func (m *Manager) StartDownload(_ context.Context, downloadURL, fileName, version, checksumsURL string) error {
	_, allowLocalHTTP := m.resolveAPIURL()
	if !isAllowedURL(downloadURL, allowLocalHTTP) {
		return fmt.Errorf("无效或不安全的下载地址: %s", downloadURL)
	}
	if checksumsURL != "" && !isAllowedURL(checksumsURL, allowLocalHTTP) {
		return fmt.Errorf("无效或不安全的校验文件地址: %s", checksumsURL)
	}

	baseName := filepath.Base(strings.TrimSpace(fileName))
	if baseName == "" || baseName == "." || baseName == ".." || baseName == string(filepath.Separator) {
		return errors.New("无效的安装包文件名")
	}

	safeVer := sanitizePathSegment(normalizeVersion(version))
	destDir := filepath.Join(os.TempDir(), "termgod-updates", safeVer)
	if err := os.MkdirAll(destDir, 0o755); err != nil {
		return fmt.Errorf("创建更新临时目录失败: %w", err)
	}
	destPath := filepath.Join(destDir, baseName)

	m.mu.Lock()
	if m.status.Phase == "downloading" {
		m.mu.Unlock()
		return errors.New("已有更新包正在下载中")
	}
	dlCtx, cancel := context.WithCancel(context.Background())
	m.cancelDownload = cancel
	m.downloadedPath = ""
	m.mu.Unlock()

	m.setStatus(types.UpdateProgressStatus{
		Phase:   "downloading",
		Version: normalizeVersion(version),
		Percent: 0,
		Message: "正在连接下载服务器...",
	})

	go m.runDownload(dlCtx, downloadURL, baseName, normalizeVersion(version), checksumsURL, destPath)
	return nil
}

func (m *Manager) runDownload(
	ctx context.Context,
	downloadURL, baseName, version, checksumsURL, destPath string,
) {
	defer func() {
		m.mu.Lock()
		m.cancelDownload = nil
		m.mu.Unlock()
	}()

	fail := func(msg string) {
		m.setStatus(types.UpdateProgressStatus{
			Phase:   "error",
			Version: version,
			Message: msg,
		})
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, downloadURL, nil)
	if err != nil {
		fail(fmt.Sprintf("创建下载请求失败: %v", err))
		return
	}
	req.Header.Set("User-Agent", "TermGod/"+normalizeVersion(CurrentVersion))

	resp, err := m.getHTTPClient(0).Do(req)
	if err != nil {
		if errors.Is(ctx.Err(), context.Canceled) {
			m.setStatus(types.UpdateProgressStatus{Phase: "idle", Version: version, Message: "下载已取消"})
			return
		}
		fail(fmt.Sprintf("下载安装包失败: %v", err))
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		fail(fmt.Sprintf("下载失败：服务器返回 HTTP %d", resp.StatusCode))
		return
	}

	partPath := destPath + ".part"
	out, err := os.OpenFile(partPath, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o644)
	if err != nil {
		fail(fmt.Sprintf("创建临时安装包失败: %v", err))
		return
	}

	cleanupPart := func() {
		_ = out.Close()
		_ = os.Remove(partPath)
	}

	total := resp.ContentLength
	hasher := sha256.New()
	buf := make([]byte, downloadChunk)
	var transferred int64
	startTime := time.Now()
	lastEmit := time.Time{}

	for {
		if err := ctx.Err(); err != nil {
			cleanupPart()
			if errors.Is(err, context.Canceled) {
				m.setStatus(types.UpdateProgressStatus{Phase: "idle", Version: version, Message: "下载已取消"})
				return
			}
			fail(fmt.Sprintf("下载被中断: %v", err))
			return
		}

		n, readErr := resp.Body.Read(buf)
		if n > 0 {
			if err := writeAll(out, buf[:n]); err != nil {
				cleanupPart()
				fail(fmt.Sprintf("写入安装包失败: %v", err))
				return
			}
			_, _ = hasher.Write(buf[:n])
			transferred += int64(n)

			if time.Since(lastEmit) >= emitInterval {
				lastEmit = time.Now()
				m.setStatus(buildProgressStatus(version, transferred, total, startTime))
			}
		}

		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			cleanupPart()
			if errors.Is(ctx.Err(), context.Canceled) {
				m.setStatus(types.UpdateProgressStatus{Phase: "idle", Version: version, Message: "下载已取消"})
				return
			}
			fail(fmt.Sprintf("读取下载流失败: %v", readErr))
			return
		}
	}

	if err := out.Close(); err != nil {
		_ = os.Remove(partPath)
		fail(fmt.Sprintf("关闭临时安装包失败: %v", err))
		return
	}

	if checksumsURL != "" {
		actualHex := hex.EncodeToString(hasher.Sum(nil))
		if verifyErr := m.verifySHA256(ctx, checksumsURL, baseName, actualHex); verifyErr != nil {
			_ = os.Remove(partPath)
			if errors.Is(ctx.Err(), context.Canceled) {
				m.setStatus(types.UpdateProgressStatus{Phase: "idle", Version: version, Message: "下载已取消"})
				return
			}
			fail(verifyErr.Error())
			return
		}
	}

	_ = os.Remove(destPath)
	if err := os.Rename(partPath, destPath); err != nil {
		_ = os.Remove(partPath)
		fail(fmt.Sprintf("保存安装包失败: %v", err))
		return
	}

	m.mu.Lock()
	m.downloadedPath = destPath
	m.mu.Unlock()

	finalTotal := total
	if finalTotal <= 0 {
		finalTotal = transferred
	}
	m.setStatus(types.UpdateProgressStatus{
		Phase:          "downloaded",
		Version:        version,
		Percent:        100,
		Transferred:    transferred,
		Total:          finalTotal,
		DownloadedPath: destPath,
		Message:        "安装包校验通过，已就绪",
	})
}

func buildProgressStatus(version string, transferred, total int64, start time.Time) types.UpdateProgressStatus {
	var pct float64
	if total > 0 {
		pct = float64(transferred) / float64(total) * 100.0
		if pct > 100 {
			pct = 100
		}
	}
	var bps int64
	if elapsed := time.Since(start).Seconds(); elapsed > 0.05 {
		bps = int64(float64(transferred) / elapsed)
	}
	return types.UpdateProgressStatus{
		Phase:          "downloading",
		Version:        version,
		Percent:        pct,
		Transferred:    transferred,
		Total:          total,
		BytesPerSecond: bps,
	}
}

func (m *Manager) verifySHA256(ctx context.Context, checksumsURL, fileName, actualHex string) error {
	reqCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, checksumsURL, nil)
	if err != nil {
		return fmt.Errorf("校验 SHA-256 失败：无法构建校验请求: %w", err)
	}
	req.Header.Set("User-Agent", "TermGod/"+normalizeVersion(CurrentVersion))

	resp, err := m.getHTTPClient(15 * time.Second).Do(req)
	if err != nil {
		return fmt.Errorf("下载 SHA-256 校验文件失败: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("下载 SHA-256 校验文件失败（HTTP %d）", resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 512*1024))
	if err != nil {
		return fmt.Errorf("读取 SHA-256 校验文件失败: %w", err)
	}

	expectedHex, found := parseChecksumForFile(string(body), fileName)
	if !found {
		return nil
	}
	if !strings.EqualFold(expectedHex, actualHex) {
		return fmt.Errorf("安装包 SHA-256 校验失败（期望 %s...，实际 %s...），已删除损坏文件",
			expectedHex[:minInt(12, len(expectedHex))],
			actualHex[:minInt(12, len(actualHex))])
	}
	return nil
}

func parseChecksumForFile(checksumsText, targetFile string) (string, bool) {
	for _, line := range strings.Split(strings.ReplaceAll(checksumsText, "\r\n", "\n"), "\n") {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		hash := strings.TrimSpace(fields[0])
		name := strings.TrimPrefix(strings.TrimSpace(fields[1]), "*")
		if filepath.Base(name) == targetFile || name == targetFile {
			if len(hash) == 64 {
				return strings.ToLower(hash), true
			}
		}
	}
	return "", false
}

// CancelDownload aborts an active update download if one is running.
func (m *Manager) CancelDownload() error {
	m.mu.Lock()
	cancel := m.cancelDownload
	m.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	return nil
}

// InstallDownloaded launches the downloaded installer and indicates whether the
// caller should quit the running application for an in-place upgrade.
func (m *Manager) InstallDownloaded() (bool, error) {
	m.mu.Lock()
	path := m.downloadedPath
	m.mu.Unlock()

	if path == "" {
		return false, errors.New("尚无已下载的更新安装包")
	}
	info, err := os.Stat(path)
	if err != nil || info.IsDir() {
		return false, fmt.Errorf("更新安装包不可用: %s", path)
	}
	return launchInstaller(path)
}

// CompareVersions compares two SemVer strings (ignoring leading 'v'/'V' and '+build').
// Returns 1 if a > b, -1 if a < b, 0 if equal.
func CompareVersions(a, b string) int {
	na := normalizeVersion(a)
	nb := normalizeVersion(b)

	coreA, preA, _ := strings.Cut(na, "-")
	coreB, preB, _ := strings.Cut(nb, "-")

	numsA := parseCoreSemVer(coreA)
	numsB := parseCoreSemVer(coreB)
	for i := 0; i < 3; i++ {
		if numsA[i] > numsB[i] {
			return 1
		}
		if numsA[i] < numsB[i] {
			return -1
		}
	}

	if preA == "" && preB == "" {
		return 0
	}
	if preA == "" {
		return 1
	}
	if preB == "" {
		return -1
	}
	return comparePreRelease(preA, preB)
}

func normalizeVersion(v string) string {
	s := strings.TrimSpace(v)
	s = strings.TrimPrefix(strings.TrimPrefix(s, "v"), "V")
	if core, _, hasBuild := strings.Cut(s, "+"); hasBuild {
		s = core
	}
	return s
}

func parseCoreSemVer(core string) [3]int {
	var out [3]int
	parts := strings.Split(core, ".")
	for i := 0; i < 3 && i < len(parts); i++ {
		n, err := strconv.Atoi(strings.TrimSpace(parts[i]))
		if err == nil && n >= 0 {
			out[i] = n
		}
	}
	return out
}

func comparePreRelease(a, b string) int {
	partsA := strings.Split(a, ".")
	partsB := strings.Split(b, ".")
	n := len(partsA)
	if len(partsB) < n {
		n = len(partsB)
	}
	for i := 0; i < n; i++ {
		pa, pb := partsA[i], partsB[i]
		if pa == pb {
			continue
		}
		na, errA := strconv.Atoi(pa)
		nb, errB := strconv.Atoi(pb)
		switch {
		case errA == nil && errB == nil:
			if na > nb {
				return 1
			}
			return -1
		case errA == nil && errB != nil:
			return -1 // numeric identifiers have lower precedence than non-numeric
		case errA != nil && errB == nil:
			return 1
		default:
			if pa > pb {
				return 1
			}
			return -1
		}
	}
	if len(partsA) > len(partsB) {
		return 1
	}
	if len(partsA) < len(partsB) {
		return -1
	}
	return 0
}

func labelForAsset(name string) string {
	lower := strings.ToLower(name)
	switch {
	case strings.Contains(lower, "windows") && strings.HasSuffix(lower, ".exe"):
		return "Windows 安装版 (.exe)"
	case strings.Contains(lower, "windows") && strings.HasSuffix(lower, ".zip"):
		return "Windows 绿色便携版 (.zip)"
	case strings.Contains(lower, "macos") && strings.HasSuffix(lower, ".dmg"):
		return "macOS 通用安装镜像 (.dmg)"
	case strings.Contains(lower, "macos") && strings.HasSuffix(lower, ".zip"):
		return "macOS 通用压缩包 (.zip)"
	case strings.HasSuffix(lower, ".appimage"):
		return "Linux AppImage"
	case strings.HasSuffix(lower, ".deb"):
		return "Linux Debian/Ubuntu (.deb)"
	case strings.HasSuffix(lower, ".rpm"):
		return "Linux Fedora/RPM (.rpm)"
	case strings.HasSuffix(lower, ".tar.gz"):
		return "Linux 便携包 (.tar.gz)"
	default:
		return name
	}
}

func isSameOSAsset(goos, name string) bool {
	l := strings.ToLower(name)
	switch goos {
	case "windows":
		if strings.Contains(l, "macos") || strings.Contains(l, "darwin") || strings.Contains(l, "linux") {
			return false
		}
		return (strings.Contains(l, "windows") && (strings.HasSuffix(l, ".exe") || strings.HasSuffix(l, ".zip"))) ||
			strings.HasSuffix(l, ".exe")
	case "darwin":
		if strings.Contains(l, "windows") || strings.Contains(l, "linux") {
			return false
		}
		return (strings.Contains(l, "macos") && (strings.HasSuffix(l, ".dmg") || strings.HasSuffix(l, ".zip"))) ||
			strings.Contains(l, "darwin") ||
			strings.HasSuffix(l, ".dmg")
	case "linux":
		if strings.Contains(l, "windows") || strings.Contains(l, "macos") || strings.Contains(l, "darwin") {
			return false
		}
		return strings.HasSuffix(l, ".appimage") ||
			strings.HasSuffix(l, ".deb") ||
			strings.HasSuffix(l, ".rpm") ||
			strings.HasSuffix(l, ".tar.gz")
	default:
		return false
	}
}

func selectReleaseAssets(goos, installKind string, assets []types.ReleaseAssetInfo) (*types.ReleaseAssetInfo, []types.ReleaseAssetInfo) {
	out := make([]types.ReleaseAssetInfo, len(assets))
	copy(out, assets)
	for i := range out {
		out[i].Recommended = false
	}

	rec := selectRecommendedAsset(goos, installKind, out)
	if rec == nil {
		return nil, out
	}
	for i := range out {
		if out[i].Name == rec.Name {
			out[i].Recommended = true
			recCopy := out[i]
			return &recCopy, out
		}
	}
	return nil, out
}

func selectRecommendedAsset(goos, installKind string, assets []types.ReleaseAssetInfo) *types.ReleaseAssetInfo {
	findFirst := func(matchers ...func(lower string) bool) *types.ReleaseAssetInfo {
		for _, match := range matchers {
			for i := range assets {
				if !isSameOSAsset(goos, assets[i].Name) {
					continue
				}
				if match(strings.ToLower(assets[i].Name)) {
					return &assets[i]
				}
			}
		}
		return nil
	}

	switch goos {
	case "windows":
		if installKind == "win-portable" {
			return findFirst(
				func(l string) bool { return strings.HasSuffix(l, ".zip") },
				func(l string) bool { return strings.HasSuffix(l, ".exe") },
			)
		}
		return findFirst(
			func(l string) bool { return strings.HasSuffix(l, ".exe") },
			func(l string) bool { return strings.HasSuffix(l, ".zip") },
		)
	case "darwin":
		return findFirst(
			func(l string) bool { return strings.HasSuffix(l, ".dmg") },
			func(l string) bool { return strings.HasSuffix(l, ".zip") },
		)
	case "linux":
		if installKind == "linux-appimage" {
			return findFirst(
				func(l string) bool { return strings.HasSuffix(l, ".appimage") },
				func(l string) bool { return strings.HasSuffix(l, ".tar.gz") },
				func(l string) bool { return strings.HasSuffix(l, ".deb") },
				func(l string) bool { return strings.HasSuffix(l, ".rpm") },
			)
		}
		return findFirst(
			func(l string) bool { return strings.HasSuffix(l, ".deb") },
			func(l string) bool { return strings.HasSuffix(l, ".appimage") },
			func(l string) bool { return strings.HasSuffix(l, ".rpm") },
			func(l string) bool { return strings.HasSuffix(l, ".tar.gz") },
		)
	default:
		return nil
	}
}

func isAllowedURL(raw string, allowLocalHTTP bool) bool {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return false
	}
	if u.Scheme == "https" && u.Host != "" {
		return true
	}
	if allowLocalHTTP && u.Scheme == "http" {
		h := strings.ToLower(u.Hostname())
		return h == "127.0.0.1" || h == "localhost"
	}
	return false
}

func sanitizePathSegment(s string) string {
	if s == "" {
		return "latest"
	}
	var sb strings.Builder
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '.' || r == '_' || r == '-' {
			sb.WriteRune(r)
		} else {
			sb.WriteByte('_')
		}
	}
	out := strings.Trim(sb.String(), ".")
	if out == "" {
		return "latest"
	}
	return out
}

func writeAll(w io.Writer, data []byte) error {
	for len(data) > 0 {
		n, err := w.Write(data)
		data = data[n:]
		if err != nil {
			return err
		}
		if n == 0 {
			return io.ErrShortWrite
		}
	}
	return nil
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}
