package sftp

import (
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"termgod/internal/types"
)

const (
	maxImagePreviewBytes   = 10 * 1024 * 1024
	maxPDFPreviewBytes     = 15 * 1024 * 1024
	maxTextPreviewBytes    = 2 * 1024 * 1024
	truncatedTextHeadBytes = 256 * 1024
	binaryHexPreviewBytes  = 4096
)

var imageMimeByExt = map[string]string{
	".png":  "image/png",
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".gif":  "image/gif",
	".webp": "image/webp",
	".svg":  "image/svg+xml",
	".bmp":  "image/bmp",
	".ico":  "image/x-icon",
}

var codeLangByExt = map[string]string{
	".go":     "go",
	".ts":     "typescript",
	".tsx":    "tsx",
	".js":     "javascript",
	".jsx":    "jsx",
	".mjs":    "javascript",
	".cjs":    "javascript",
	".py":     "python",
	".java":   "java",
	".kt":     "kotlin",
	".kts":    "kotlin",
	".rs":     "rust",
	".c":      "c",
	".h":      "c",
	".cpp":    "cpp",
	".cc":     "cpp",
	".cxx":    "cpp",
	".hpp":    "cpp",
	".hh":     "cpp",
	".cs":     "csharp",
	".rb":     "ruby",
	".php":    "php",
	".sh":     "shell",
	".bash":   "shell",
	".zsh":    "shell",
	".ps1":    "powershell",
	".bat":    "bat",
	".cmd":    "bat",
	".yaml":   "yaml",
	".yml":    "yaml",
	".toml":   "toml",
	".ini":    "ini",
	".conf":   "ini",
	".cfg":    "ini",
	".env":    "dotenv",
	".sql":    "sql",
	".xml":    "xml",
	".html":   "html",
	".htm":    "html",
	".css":    "css",
	".scss":   "scss",
	".vue":    "vue",
	".svelte": "svelte",
}

var codeLangByFilename = map[string]string{
	"makefile":      "makefile",
	"gnumakefile":   "makefile",
	"dockerfile":    "dockerfile",
	".gitignore":    "gitignore",
	".gitattributes": "gitignore",
	".dockerignore": "gitignore",
	".editorconfig": "ini",
	".env":          "dotenv",
}

var explicitBinaryExts = map[string]bool{
	".exe": true, ".dll": true, ".so": true, ".dylib": true,
	".zip": true, ".gz": true, ".tgz": true, ".bz2": true, ".xz": true, ".7z": true, ".rar": true, ".tar": true,
	".bin": true, ".db": true, ".sqlite": true, ".sqlite3": true, ".wasm": true,
	".o": true, ".a": true, ".class": true, ".jar": true, ".pyc": true,
	".mp3": true, ".mp4": true, ".mov": true, ".avi": true,
	".woff": true, ".woff2": true, ".ttf": true, ".otf": true, ".eot": true,
}

// PreviewLocalFile inspects and reads localPath into a structured FilePreviewResult.
func (m *Manager) PreviewLocalFile(localPath string) (types.FilePreviewResult, error) {
	resolved, err := resolveLocalPath(localPath)
	if err != nil {
		return types.FilePreviewResult{}, err
	}

	info, err := os.Stat(resolved)
	if err != nil {
		return types.FilePreviewResult{}, fmt.Errorf("sftp: stat local file %q: %w", resolved, err)
	}
	if info.IsDir() {
		return types.FilePreviewResult{}, fmt.Errorf("sftp: cannot preview directory %q", resolved)
	}

	f, err := os.Open(resolved)
	if err != nil {
		return types.FilePreviewResult{}, fmt.Errorf("sftp: open local file %q: %w", resolved, err)
	}
	defer f.Close()

	return buildFilePreview(
		resolved,
		info.Name(),
		info.Size(),
		info.Mode().String(),
		info.ModTime().UTC().Format(time.RFC3339),
		func(limit int64) ([]byte, error) {
			if _, seekErr := f.Seek(0, io.SeekStart); seekErr != nil {
				return nil, seekErr
			}
			return io.ReadAll(io.LimitReader(f, limit))
		},
	)
}

// WriteLocalTextFile writes text content to localPath atomically while
// preserving existing file permissions when the file already exists.
func (m *Manager) WriteLocalTextFile(localPath, content string) error {
	resolved, err := resolveLocalPath(localPath)
	if err != nil {
		return err
	}

	mode := os.FileMode(0o644)
	if info, statErr := os.Stat(resolved); statErr == nil {
		if info.IsDir() {
			return fmt.Errorf("sftp: cannot write text to directory %q", resolved)
		}
		mode = info.Mode().Perm()
	}

	dir := filepath.Dir(resolved)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("sftp: ensure local dir %q: %w", dir, err)
	}

	tmp, err := os.CreateTemp(dir, ".termgod-edit-*")
	if err != nil {
		return fmt.Errorf("sftp: create temp file for %q: %w", resolved, err)
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()

	if err := writeFull(tmp, []byte(content)); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("sftp: write temp file for %q: %w", resolved, err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("sftp: close temp file for %q: %w", resolved, err)
	}
	if err := os.Chmod(tmpName, mode); err != nil {
		return fmt.Errorf("sftp: chmod temp file for %q: %w", resolved, err)
	}
	if err := os.Rename(tmpName, resolved); err != nil {
		return fmt.Errorf("sftp: rename temp file to %q: %w", resolved, err)
	}
	cleanup = false
	return nil
}

// PreviewRemoteFile inspects and reads remotePath over SFTP into a structured FilePreviewResult.
func (m *Manager) PreviewRemoteFile(ctx context.Context, hostID, remotePath string) (types.FilePreviewResult, error) {
	client, err := m.getSFTPClient(ctx, hostID)
	if err != nil {
		return types.FilePreviewResult{}, err
	}
	resolved, err := resolveRemotePath(client, remotePath)
	if err != nil {
		return types.FilePreviewResult{}, err
	}

	info, err := client.Stat(resolved)
	if err != nil {
		return types.FilePreviewResult{}, fmt.Errorf("sftp: stat remote file %q: %w", resolved, err)
	}
	if info.IsDir() {
		return types.FilePreviewResult{}, fmt.Errorf("sftp: cannot preview directory %q", resolved)
	}

	f, err := client.Open(resolved)
	if err != nil {
		return types.FilePreviewResult{}, fmt.Errorf("sftp: open remote file %q: %w", resolved, err)
	}
	defer f.Close()

	return buildFilePreview(
		resolved,
		path.Base(resolved),
		info.Size(),
		info.Mode().String(),
		info.ModTime().UTC().Format(time.RFC3339),
		func(limit int64) ([]byte, error) {
			if _, seekErr := f.Seek(0, io.SeekStart); seekErr != nil {
				return nil, seekErr
			}
			return io.ReadAll(io.LimitReader(f, limit))
		},
	)
}

func buildFilePreview(
	fullPath, name string,
	size int64,
	mode, modTime string,
	readHead func(limit int64) ([]byte, error),
) (types.FilePreviewResult, error) {
	if strings.HasPrefix(mode, "d") {
		return types.FilePreviewResult{}, fmt.Errorf("sftp: cannot preview directory %q", fullPath)
	}

	base := types.FilePreviewResult{
		Path:    fullPath,
		Name:    name,
		Size:    size,
		Mode:    mode,
		ModTime: modTime,
	}

	ext := strings.ToLower(path.Ext(name))
	lowerName := strings.ToLower(name)

	// 1. Images
	if mime, isImage := imageMimeByExt[ext]; isImage {
		if size > maxImagePreviewBytes {
			return makeBinaryPreview(base, size, mime, readHead)
		}
		data, err := readHead(maxImagePreviewBytes)
		if err != nil {
			return types.FilePreviewResult{}, fmt.Errorf("sftp: read image %q: %w", fullPath, err)
		}
		base.Kind = "image"
		base.MimeType = mime
		base.Base64Data = base64.StdEncoding.EncodeToString(data)
		if ext == ".svg" {
			base.Language = "xml"
			if isValidUTF8Text(data) {
				base.Content = string(data)
				base.LineCount = countLines(data)
				base.Editable = true
			}
		}
		return base, nil
	}

	// 2. PDF
	if ext == ".pdf" {
		if size > maxPDFPreviewBytes {
			return makeBinaryPreview(base, size, "application/pdf", readHead)
		}
		data, err := readHead(maxPDFPreviewBytes)
		if err != nil {
			return types.FilePreviewResult{}, fmt.Errorf("sftp: read pdf %q: %w", fullPath, err)
		}
		base.Kind = "pdf"
		base.MimeType = "application/pdf"
		base.Base64Data = base64.StdEncoding.EncodeToString(data)
		return base, nil
	}

	// 3. Explicit binary extensions
	if explicitBinaryExts[ext] {
		return makeBinaryPreview(base, size, "", readHead)
	}

	// 4. Text / Markdown / JSON / Code / Fallback text-or-binary sniff
	kind, lang, mime := classifyTextType(lowerName, ext)

	truncated := size > maxTextPreviewBytes
	limit := int64(maxTextPreviewBytes)
	if truncated {
		limit = truncatedTextHeadBytes
	}

	data, err := readHead(limit)
	if err != nil {
		return types.FilePreviewResult{}, fmt.Errorf("sftp: read file %q: %w", fullPath, err)
	}

	checkData := data
	if truncated {
		checkData = trimTrailingPartialRune(data)
	}
	if !isValidUTF8Text(checkData) {
		head := data
		if len(head) > binaryHexPreviewBytes {
			head = head[:binaryHexPreviewBytes]
		}
		base.Kind = "binary"
		base.MimeType = detectBinaryMime(head)
		base.HexPreview = formatHexDump(head)
		base.Truncated = size > binaryHexPreviewBytes
		base.Editable = false
		return base, nil
	}

	base.Kind = kind
	base.Language = lang
	base.MimeType = mime
	base.Content = string(checkData)
	base.LineCount = countLines(checkData)
	base.Truncated = truncated
	base.Editable = !truncated
	return base, nil
}

func classifyTextType(lowerName, ext string) (kind, lang, mime string) {
	switch ext {
	case ".md", ".markdown":
		return "markdown", "markdown", "text/markdown; charset=utf-8"
	case ".json":
		return "json", "json", "application/json"
	}

	if l, ok := codeLangByExt[ext]; ok {
		return "code", l, mimeForCodeExt(ext)
	}
	if l, ok := codeLangByFilename[lowerName]; ok {
		return "code", l, "text/plain; charset=utf-8"
	}
	if strings.HasPrefix(lowerName, "dockerfile.") {
		return "code", "dockerfile", "text/plain; charset=utf-8"
	}
	if strings.HasPrefix(lowerName, ".env.") {
		return "code", "dotenv", "text/plain; charset=utf-8"
	}

	switch ext {
	case ".log":
		return "text", "log", "text/plain; charset=utf-8"
	case ".csv":
		return "text", "csv", "text/csv; charset=utf-8"
	default:
		return "text", "plaintext", "text/plain; charset=utf-8"
	}
}

func mimeForCodeExt(ext string) string {
	switch ext {
	case ".html", ".htm":
		return "text/html; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".xml":
		return "application/xml; charset=utf-8"
	case ".js", ".mjs", ".cjs":
		return "text/javascript; charset=utf-8"
	case ".yaml", ".yml":
		return "application/yaml; charset=utf-8"
	default:
		return "text/plain; charset=utf-8"
	}
}

func makeBinaryPreview(
	base types.FilePreviewResult,
	size int64,
	knownMime string,
	readHead func(limit int64) ([]byte, error),
) (types.FilePreviewResult, error) {
	head, err := readHead(binaryHexPreviewBytes)
	if err != nil {
		return types.FilePreviewResult{}, fmt.Errorf("sftp: read binary head %q: %w", base.Path, err)
	}
	mime := knownMime
	if mime == "" {
		mime = detectBinaryMime(head)
	}
	base.Kind = "binary"
	base.MimeType = mime
	base.HexPreview = formatHexDump(head)
	base.Truncated = size > binaryHexPreviewBytes
	base.Editable = false
	return base, nil
}

func detectBinaryMime(head []byte) string {
	if len(head) == 0 {
		return "application/octet-stream"
	}
	return http.DetectContentType(head)
}

func isValidUTF8Text(data []byte) bool {
	if bytes.IndexByte(data, 0) >= 0 {
		return false
	}
	return utf8.Valid(data)
}

func trimTrailingPartialRune(b []byte) []byte {
	n := len(b)
	if n == 0 {
		return b
	}
	// Walk past up to 3 UTF-8 continuation bytes to find the trailing rune start.
	start := n - 1
	for i := 0; i < 3 && start > 0 && !utf8.RuneStart(b[start]); i++ {
		start--
	}
	if utf8.RuneStart(b[start]) && !utf8.FullRune(b[start:]) {
		return b[:start]
	}
	return b
}

func countLines(data []byte) int {
	if len(data) == 0 {
		return 0
	}
	n := bytes.Count(data, []byte{'\n'})
	if data[len(data)-1] != '\n' {
		n++
	}
	return n
}

func formatHexDump(data []byte) string {
	if len(data) == 0 {
		return ""
	}
	var sb strings.Builder
	for offset := 0; offset < len(data); offset += 16 {
		end := offset + 16
		if end > len(data) {
			end = len(data)
		}
		row := data[offset:end]

		fmt.Fprintf(&sb, "%08x  ", offset)
		for i := 0; i < 16; i++ {
			if i == 8 {
				sb.WriteByte(' ')
			}
			if i < len(row) {
				fmt.Fprintf(&sb, "%02x ", row[i])
			} else {
				sb.WriteString("   ")
			}
		}

		sb.WriteString(" |")
		for _, b := range row {
			if b >= 0x20 && b <= 0x7e {
				sb.WriteByte(b)
			} else {
				sb.WriteByte('.')
			}
		}
		sb.WriteByte('|')
		if end < len(data) {
			sb.WriteByte('\n')
		}
	}
	return sb.String()
}
