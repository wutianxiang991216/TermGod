package sync

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"termgod/internal/types"
)

const (
	vaultFileName   = "termgod-vault.tgod"
	maxResponseSize = 64 << 20 // 64 MiB safety limit
)

// VaultSyncer defines the vault operations required for end-to-end encrypted cloud sync.
type VaultSyncer interface {
	ExportEncrypted(passphrase string) (string, error)
	ImportEncrypted(base64Data, passphrase string) error
	Snapshot() (types.VaultSnapshot, error)
	SaveSettings(s types.AppSettings) (types.AppSettings, error)
}

var httpClient = &http.Client{Timeout: 30 * time.Second}

// TestConnection verifies connectivity and credentials for the configured cloud sync provider.
func TestConnection(ctx context.Context, cfg types.CloudSyncConfig) (types.CloudSyncStatus, error) {
	provider, err := normalizeProvider(cfg.Provider)
	if err != nil {
		return failStatus(cfg, err)
	}

	switch provider {
	case "webdav":
		err = testWebDAV(ctx, cfg)
	case "github_gist":
		err = testGitHubGist(ctx, cfg)
	case "gitee_gist":
		err = testGiteeGist(ctx, cfg)
	}
	if err != nil {
		return failStatus(cfg, err)
	}

	return types.CloudSyncStatus{
		OK:           true,
		Message:      "云同步连接测试成功",
		LastSyncedAt: cfg.LastSyncedAt,
		GistID:       strings.TrimSpace(cfg.GistID),
	}, nil
}

// Push exports the vault encrypted with cfg.SyncPassphrase and uploads it to the remote provider.
func Push(ctx context.Context, cfg types.CloudSyncConfig, v VaultSyncer) (types.CloudSyncStatus, error) {
	if v == nil {
		return failStatus(cfg, errors.New("vault syncer is nil"))
	}
	provider, err := normalizeProvider(cfg.Provider)
	if err != nil {
		return failStatus(cfg, err)
	}
	if strings.TrimSpace(cfg.SyncPassphrase) == "" {
		return failStatus(cfg, errors.New("sync passphrase is required"))
	}

	blob, err := v.ExportEncrypted(cfg.SyncPassphrase)
	if err != nil {
		return failStatus(cfg, fmt.Errorf("export encrypted vault: %w", err))
	}

	gistID := strings.TrimSpace(cfg.GistID)
	switch provider {
	case "webdav":
		err = pushWebDAV(ctx, cfg, blob)
	case "github_gist":
		gistID, err = pushGitHubGist(ctx, cfg, blob)
	case "gitee_gist":
		gistID, err = pushGiteeGist(ctx, cfg, blob)
	}
	if err != nil {
		return failStatus(cfg, err)
	}

	now := time.Now().UTC().Format(time.RFC3339)
	snap, err := v.Snapshot()
	if err != nil {
		return failStatus(cfg, err)
	}
	updatedCfg := cfg
	updatedCfg.GistID = gistID
	updatedCfg.LastSyncedAt = now
	updatedCfg.LastError = ""
	snap.Settings.CloudSync = updatedCfg
	if _, err := v.SaveSettings(snap.Settings); err != nil {
		return failStatus(cfg, err)
	}

	return types.CloudSyncStatus{
		OK:           true,
		Message:      "已加密推送到云端",
		LastSyncedAt: now,
		GistID:       gistID,
		HostCount:    len(snap.Hosts),
	}, nil
}

// Pull downloads the encrypted vault blob from the remote provider and imports it using cfg.SyncPassphrase.
func Pull(ctx context.Context, cfg types.CloudSyncConfig, v VaultSyncer) (types.CloudSyncStatus, error) {
	if v == nil {
		return failStatus(cfg, errors.New("vault syncer is nil"))
	}
	provider, err := normalizeProvider(cfg.Provider)
	if err != nil {
		return failStatus(cfg, err)
	}
	if strings.TrimSpace(cfg.SyncPassphrase) == "" {
		return failStatus(cfg, errors.New("sync passphrase is required"))
	}

	var blob string
	switch provider {
	case "webdav":
		blob, err = pullWebDAV(ctx, cfg)
	case "github_gist":
		blob, err = pullGitHubGist(ctx, cfg)
	case "gitee_gist":
		blob, err = pullGiteeGist(ctx, cfg)
	}
	if err != nil {
		return failStatus(cfg, err)
	}

	if err := v.ImportEncrypted(strings.TrimSpace(blob), cfg.SyncPassphrase); err != nil {
		return failStatus(cfg, fmt.Errorf("decrypt remote vault: %w", err))
	}

	now := time.Now().UTC().Format(time.RFC3339)
	snap, err := v.Snapshot()
	if err != nil {
		return failStatus(cfg, err)
	}
	updatedCfg := cfg
	updatedCfg.LastSyncedAt = now
	updatedCfg.LastError = ""
	snap.Settings.CloudSync = updatedCfg
	if _, err := v.SaveSettings(snap.Settings); err != nil {
		return failStatus(cfg, err)
	}

	return types.CloudSyncStatus{
		OK:           true,
		Message:      "已从云端拉取并解密恢复",
		LastSyncedAt: now,
		GistID:       strings.TrimSpace(cfg.GistID),
		HostCount:    len(snap.Hosts),
	}, nil
}

func normalizeProvider(provider string) (string, error) {
	p := strings.ToLower(strings.TrimSpace(provider))
	switch p {
	case "webdav", "github_gist", "gitee_gist":
		return p, nil
	default:
		return "", fmt.Errorf("unsupported cloud sync provider %q", provider)
	}
}

func failStatus(cfg types.CloudSyncConfig, err error) (types.CloudSyncStatus, error) {
	return types.CloudSyncStatus{
		OK:           false,
		Message:      err.Error(),
		LastSyncedAt: cfg.LastSyncedAt,
		GistID:       strings.TrimSpace(cfg.GistID),
	}, err
}

// --- WebDAV ---

func resolveWebDAVFileURL(endpoint string) (string, error) {
	raw := strings.TrimSpace(endpoint)
	if raw == "" {
		return "", errors.New("WebDAV endpoint URL is required")
	}
	if strings.HasSuffix(strings.ToLower(raw), ".tgod") {
		return raw, nil
	}
	return strings.TrimRight(raw, "/") + "/" + vaultFileName, nil
}

func setWebDAVAuth(req *http.Request, cfg types.CloudSyncConfig) {
	if cfg.Username != "" || cfg.Token != "" {
		req.SetBasicAuth(cfg.Username, cfg.Token)
	}
}

func testWebDAV(ctx context.Context, cfg types.CloudSyncConfig) error {
	fileURL, err := resolveWebDAVFileURL(cfg.Endpoint)
	if err != nil {
		return err
	}
	baseURL := strings.TrimSpace(cfg.Endpoint)

	req, err := http.NewRequestWithContext(ctx, "PROPFIND", baseURL, nil)
	if err != nil {
		return fmt.Errorf("build PROPFIND request: %w", err)
	}
	req.Header.Set("Depth", "0")
	setWebDAVAuth(req, cfg)

	resp, err := httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("WebDAV connection failed: %w", err)
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	resp.Body.Close()

	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		return nil
	}
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return fmt.Errorf("WebDAV authentication failed (HTTP %d)", resp.StatusCode)
	}
	// Fallback to HEAD on target file if PROPFIND is disallowed/unimplemented, or if
	// endpoint points directly to a .tgod file that has not been uploaded yet.
	isDirectFile := strings.HasSuffix(strings.ToLower(baseURL), ".tgod")
	if resp.StatusCode == http.StatusMethodNotAllowed || resp.StatusCode == http.StatusNotImplemented ||
		(isDirectFile && resp.StatusCode == http.StatusNotFound) {
		headReq, herr := http.NewRequestWithContext(ctx, http.MethodHead, fileURL, nil)
		if herr != nil {
			return herr
		}
		setWebDAVAuth(headReq, cfg)
		headResp, herr := httpClient.Do(headReq)
		if herr != nil {
			return fmt.Errorf("WebDAV HEAD failed: %w", herr)
		}
		headResp.Body.Close()
		if (headResp.StatusCode >= 200 && headResp.StatusCode < 300) || headResp.StatusCode == http.StatusNotFound {
			return nil
		}
		return fmt.Errorf("WebDAV test failed (HTTP %d)", headResp.StatusCode)
	}
	return fmt.Errorf("WebDAV test failed (HTTP %d)", resp.StatusCode)
}

func pushWebDAV(ctx context.Context, cfg types.CloudSyncConfig, blob string) error {
	fileURL, err := resolveWebDAVFileURL(cfg.Endpoint)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, fileURL, strings.NewReader(blob))
	if err != nil {
		return fmt.Errorf("build PUT request: %w", err)
	}
	req.Header.Set("Content-Type", "text/plain; charset=utf-8")
	setWebDAVAuth(req, cfg)

	resp, err := httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("WebDAV upload failed: %w", err)
	}
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("WebDAV upload failed (HTTP %d): %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	return nil
}

func pullWebDAV(ctx context.Context, cfg types.CloudSyncConfig) (string, error) {
	fileURL, err := resolveWebDAVFileURL(cfg.Endpoint)
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fileURL, nil)
	if err != nil {
		return "", fmt.Errorf("build GET request: %w", err)
	}
	setWebDAVAuth(req, cfg)

	resp, err := httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("WebDAV download failed: %w", err)
	}
	body, readErr := io.ReadAll(io.LimitReader(resp.Body, maxResponseSize))
	resp.Body.Close()
	if readErr != nil {
		return "", fmt.Errorf("read WebDAV response: %w", readErr)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("WebDAV download failed (HTTP %d): %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	return string(body), nil
}

// --- GitHub & Gitee Gist Shared Helpers ---

type gistFilePayload struct {
	Content string `json:"content"`
}

type gistWritePayload struct {
	AccessToken string                     `json:"access_token,omitempty"`
	Description string                     `json:"description"`
	Public      bool                       `json:"public"`
	Files       map[string]gistFilePayload `json:"files"`
}

type gistResponse struct {
	ID    string `json:"id"`
	Files map[string]struct {
		Content   string `json:"content"`
		Truncated bool   `json:"truncated"`
		RawURL    string `json:"raw_url"`
	} `json:"files"`
}

func resolveGitHubBase(endpoint string) string {
	base := strings.TrimRight(strings.TrimSpace(endpoint), "/")
	if base == "" {
		return "https://api.github.com"
	}
	return base
}

func setGitHubHeaders(req *http.Request, token string) {
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "TermGod/0.1")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
}

func testGitHubGist(ctx context.Context, cfg types.CloudSyncConfig) error {
	token := strings.TrimSpace(cfg.Token)
	if token == "" {
		return errors.New("GitHub token is required")
	}
	base := resolveGitHubBase(cfg.Endpoint)
	target := base + "/user"
	if gistID := strings.TrimSpace(cfg.GistID); gistID != "" {
		target = base + "/gists/" + url.PathEscape(gistID)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return err
	}
	setGitHubHeaders(req, token)

	_, err = doJSONRequest(req, nil)
	return err
}

func pushGitHubGist(ctx context.Context, cfg types.CloudSyncConfig, blob string) (string, error) {
	token := strings.TrimSpace(cfg.Token)
	if token == "" {
		return "", errors.New("GitHub token is required")
	}
	base := resolveGitHubBase(cfg.Endpoint)
	gistID := strings.TrimSpace(cfg.GistID)

	method := http.MethodPost
	target := base + "/gists"
	if gistID != "" {
		method = http.MethodPatch
		target = base + "/gists/" + url.PathEscape(gistID)
	}

	payload := gistWritePayload{
		Description: "TermGod Encrypted Vault Sync",
		Public:      false,
		Files: map[string]gistFilePayload{
			vaultFileName: {Content: blob},
		},
	}
	rawBody, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}

	req, err := http.NewRequestWithContext(ctx, method, target, bytes.NewReader(rawBody))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	setGitHubHeaders(req, token)

	var out gistResponse
	if _, err := doJSONRequest(req, &out); err != nil {
		return "", err
	}
	if out.ID != "" {
		return out.ID, nil
	}
	if gistID != "" {
		return gistID, nil
	}
	return "", errors.New("GitHub API did not return a gist ID")
}

func pullGitHubGist(ctx context.Context, cfg types.CloudSyncConfig) (string, error) {
	token := strings.TrimSpace(cfg.Token)
	if token == "" {
		return "", errors.New("GitHub token is required")
	}
	gistID := strings.TrimSpace(cfg.GistID)
	if gistID == "" {
		return "", errors.New("Gist ID is required to pull")
	}
	base := resolveGitHubBase(cfg.Endpoint)
	target := base + "/gists/" + url.PathEscape(gistID)

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return "", err
	}
	setGitHubHeaders(req, token)

	var out gistResponse
	if _, err := doJSONRequest(req, &out); err != nil {
		return "", err
	}
	file, ok := out.Files[vaultFileName]
	if !ok {
		return "", fmt.Errorf("gist %q does not contain %s", gistID, vaultFileName)
	}
	if file.Truncated && file.RawURL != "" {
		rawReq, err := http.NewRequestWithContext(ctx, http.MethodGet, file.RawURL, nil)
		if err != nil {
			return "", err
		}
		setGitHubHeaders(rawReq, token)
		rawResp, err := httpClient.Do(rawReq)
		if err != nil {
			return "", err
		}
		rawBytes, readErr := io.ReadAll(io.LimitReader(rawResp.Body, maxResponseSize))
		rawResp.Body.Close()
		if readErr != nil {
			return "", readErr
		}
		if rawResp.StatusCode < 200 || rawResp.StatusCode >= 300 {
			return "", fmt.Errorf("fetch truncated gist raw content failed (HTTP %d)", rawResp.StatusCode)
		}
		return string(rawBytes), nil
	}
	return file.Content, nil
}

// --- Gitee Gist ---

func resolveGiteeBase(endpoint string) string {
	base := strings.TrimRight(strings.TrimSpace(endpoint), "/")
	if base == "" {
		return "https://gitee.com/api/v5"
	}
	return base
}

func appendAccessToken(rawURL, token string) string {
	sep := "?"
	if strings.Contains(rawURL, "?") {
		sep = "&"
	}
	return rawURL + sep + "access_token=" + url.QueryEscape(token)
}

func testGiteeGist(ctx context.Context, cfg types.CloudSyncConfig) error {
	token := strings.TrimSpace(cfg.Token)
	if token == "" {
		return errors.New("Gitee access token is required")
	}
	base := resolveGiteeBase(cfg.Endpoint)
	target := base + "/user"
	if gistID := strings.TrimSpace(cfg.GistID); gistID != "" {
		target = base + "/gists/" + url.PathEscape(gistID)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, appendAccessToken(target, token), nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "TermGod/0.1")

	_, err = doJSONRequest(req, nil)
	return err
}

func pushGiteeGist(ctx context.Context, cfg types.CloudSyncConfig, blob string) (string, error) {
	token := strings.TrimSpace(cfg.Token)
	if token == "" {
		return "", errors.New("Gitee access token is required")
	}
	base := resolveGiteeBase(cfg.Endpoint)
	gistID := strings.TrimSpace(cfg.GistID)

	method := http.MethodPost
	target := base + "/gists"
	if gistID != "" {
		method = http.MethodPatch
		target = base + "/gists/" + url.PathEscape(gistID)
	}

	payload := gistWritePayload{
		AccessToken: token,
		Description: "TermGod Encrypted Vault Sync",
		Public:      false,
		Files: map[string]gistFilePayload{
			vaultFileName: {Content: blob},
		},
	}
	rawBody, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}

	req, err := http.NewRequestWithContext(ctx, method, appendAccessToken(target, token), bytes.NewReader(rawBody))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "TermGod/0.1")

	var out gistResponse
	if _, err := doJSONRequest(req, &out); err != nil {
		return "", err
	}
	if out.ID != "" {
		return out.ID, nil
	}
	if gistID != "" {
		return gistID, nil
	}
	return "", errors.New("Gitee API did not return a gist ID")
}

func pullGiteeGist(ctx context.Context, cfg types.CloudSyncConfig) (string, error) {
	token := strings.TrimSpace(cfg.Token)
	if token == "" {
		return "", errors.New("Gitee access token is required")
	}
	gistID := strings.TrimSpace(cfg.GistID)
	if gistID == "" {
		return "", errors.New("Gist ID is required to pull")
	}
	base := resolveGiteeBase(cfg.Endpoint)
	target := base + "/gists/" + url.PathEscape(gistID)

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, appendAccessToken(target, token), nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "TermGod/0.1")

	var out gistResponse
	if _, err := doJSONRequest(req, &out); err != nil {
		return "", err
	}
	file, ok := out.Files[vaultFileName]
	if !ok {
		return "", fmt.Errorf("Gitee gist %q does not contain %s", gistID, vaultFileName)
	}
	return file.Content, nil
}

func doJSONRequest(req *http.Request, out any) (int, error) {
	resp, err := httpClient.Do(req)
	if err != nil {
		return 0, fmt.Errorf("request failed: %w", err)
	}
	body, readErr := io.ReadAll(io.LimitReader(resp.Body, maxResponseSize))
	resp.Body.Close()
	if readErr != nil {
		return resp.StatusCode, fmt.Errorf("read response: %w", readErr)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return resp.StatusCode, fmt.Errorf("remote API error (HTTP %d): %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	if out != nil && len(body) > 0 {
		if err := json.Unmarshal(body, out); err != nil {
			return resp.StatusCode, fmt.Errorf("decode response JSON: %w", err)
		}
	}
	return resp.StatusCode, nil
}
