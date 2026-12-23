package sftp

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	pkgsftp "github.com/pkg/sftp"
	gossh "golang.org/x/crypto/ssh"

	"termgod/internal/ssh"
	"termgod/internal/types"
)

const (
	transferChunkSize   = 32 * 1024
	maxRemoteTextBytes  = 2 * 1024 * 1024
)

// ProgressEmitter receives real-time upload and download progress updates.
type ProgressEmitter func(types.TransferProgress)

type sftpClientEntry struct {
	sshClient  *gossh.Client
	sftpClient *pkgsftp.Client
}

// Manager performs dual-pane local and SFTP filesystem operations over shared
// SSH connections managed by ssh.Manager.
type Manager struct {
	sshMgr     *ssh.Manager
	hostLookup ssh.HostLookup
	onProgress ProgressEmitter

	mu      sync.Mutex
	clients map[string]*sftpClientEntry
}

// NewManager creates an SFTP manager wired to sshMgr and hostLookup.
func NewManager(sshMgr *ssh.Manager, hostLookup ssh.HostLookup, onProgress ProgressEmitter) *Manager {
	return &Manager{
		sshMgr:     sshMgr,
		hostLookup: hostLookup,
		onProgress: onProgress,
		clients:    make(map[string]*sftpClientEntry),
	}
}

func (m *Manager) getSFTPClient(ctx context.Context, hostID string) (*pkgsftp.Client, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if m.sshMgr == nil {
		return nil, errors.New("sftp: ssh manager is nil")
	}
	if m.hostLookup == nil {
		return nil, errors.New("sftp: host lookup is nil")
	}
	host, ok := m.hostLookup(hostID)
	if !ok {
		return nil, fmt.Errorf("sftp: host %q not found", hostID)
	}
	if host.ID == "" {
		host.ID = hostID
	}

	sshClient, err := m.sshMgr.GetOrDialClient(ctx, host)
	if err != nil {
		return nil, fmt.Errorf("sftp: dial host %q: %w", hostID, err)
	}

	m.mu.Lock()
	cached := m.clients[hostID]
	m.mu.Unlock()

	if cached != nil {
		if cached.sshClient == sshClient {
			if _, wdErr := cached.sftpClient.Getwd(); wdErr == nil {
				return cached.sftpClient, nil
			}
		}
		_ = cached.sftpClient.Close()
		m.mu.Lock()
		if m.clients[hostID] == cached {
			delete(m.clients, hostID)
		}
		m.mu.Unlock()
	}

	client, err := pkgsftp.NewClient(sshClient)
	if err != nil {
		return nil, fmt.Errorf("sftp: open subsystem for %q: %w", hostID, err)
	}

	entry := &sftpClientEntry{sshClient: sshClient, sftpClient: client}
	m.mu.Lock()
	if prev := m.clients[hostID]; prev != nil {
		_ = prev.sftpClient.Close()
	}
	m.clients[hostID] = entry
	m.mu.Unlock()

	return client, nil
}

// CloseHost closes any cached SFTP client associated with hostID.
func (m *Manager) CloseHost(hostID string) error {
	m.mu.Lock()
	entry, ok := m.clients[hostID]
	if ok {
		delete(m.clients, hostID)
	}
	m.mu.Unlock()
	if ok && entry.sftpClient != nil {
		return entry.sftpClient.Close()
	}
	return nil
}

// CloseAll closes all cached SFTP clients.
func (m *Manager) CloseAll() {
	m.mu.Lock()
	entries := make([]*sftpClientEntry, 0, len(m.clients))
	for id, e := range m.clients {
		entries = append(entries, e)
		delete(m.clients, id)
	}
	m.mu.Unlock()
	for _, e := range entries {
		if e.sftpClient != nil {
			_ = e.sftpClient.Close()
		}
	}
}

// ListLocalDir lists entries in dirPath (defaulting to os.UserHomeDir when empty),
// sorted directories-first and then alphabetically by name.
func (m *Manager) ListLocalDir(dirPath string) (types.ListDirResult, error) {
	resolved, err := resolveLocalPath(dirPath)
	if err != nil {
		return types.ListDirResult{}, err
	}

	dirEntries, err := os.ReadDir(resolved)
	if err != nil {
		return types.ListDirResult{}, fmt.Errorf("sftp: read local dir %q: %w", resolved, err)
	}

	entries := make([]types.SFTPEntry, 0, len(dirEntries))
	for _, de := range dirEntries {
		info, err := de.Info()
		if err != nil {
			continue
		}
		fullPath := filepath.Join(resolved, de.Name())
		isSymlink := de.Type()&os.ModeSymlink != 0
		isDir := de.IsDir()
		if isSymlink {
			if targetInfo, statErr := os.Stat(fullPath); statErr == nil {
				isDir = targetInfo.IsDir()
			}
		}
		entries = append(entries, types.SFTPEntry{
			Name:      de.Name(),
			Path:      fullPath,
			IsDir:     isDir,
			Size:      info.Size(),
			Mode:      info.Mode().String(),
			ModTime:   info.ModTime().UTC().Format(time.RFC3339),
			IsSymlink: isSymlink,
		})
	}

	sortEntries(entries)
	return types.ListDirResult{
		Path:    resolved,
		Entries: entries,
	}, nil
}

// ListRemoteDir lists entries in remote dirPath (defaulting to remote Getwd when
// empty), sorted directories-first and then alphabetically by name.
func (m *Manager) ListRemoteDir(ctx context.Context, hostID, dirPath string) (types.ListDirResult, error) {
	client, err := m.getSFTPClient(ctx, hostID)
	if err != nil {
		return types.ListDirResult{}, err
	}

	resolved, err := resolveRemotePath(client, dirPath)
	if err != nil {
		return types.ListDirResult{}, err
	}

	infos, err := client.ReadDir(resolved)
	if err != nil {
		return types.ListDirResult{}, fmt.Errorf("sftp: read remote dir %q: %w", resolved, err)
	}

	entries := make([]types.SFTPEntry, 0, len(infos))
	for _, info := range infos {
		entryPath := path.Join(resolved, info.Name())
		isSymlink := info.Mode()&os.ModeSymlink != 0
		isDir := info.IsDir()
		if isSymlink {
			if targetInfo, statErr := client.Stat(entryPath); statErr == nil {
				isDir = targetInfo.IsDir()
			}
		}
		entries = append(entries, types.SFTPEntry{
			Name:      info.Name(),
			Path:      entryPath,
			IsDir:     isDir,
			Size:      info.Size(),
			Mode:      info.Mode().String(),
			ModTime:   info.ModTime().UTC().Format(time.RFC3339),
			IsSymlink: isSymlink,
		})
	}

	sortEntries(entries)
	return types.ListDirResult{
		Path:    resolved,
		Entries: entries,
	}, nil
}

// UploadFile streams localPath to remoteDir in 32KB chunks, emitting real-time
// TransferProgress updates and returning the generated transferId.
func (m *Manager) UploadFile(ctx context.Context, hostID, localPath, remoteDir string) (string, error) {
	client, err := m.getSFTPClient(ctx, hostID)
	if err != nil {
		return "", err
	}
	resolvedLocal, err := resolveLocalPath(localPath)
	if err != nil {
		return "", err
	}
	resolvedDir, err := resolveRemotePath(client, remoteDir)
	if err != nil {
		return "", err
	}
	return m.uploadWithClient(ctx, client, resolvedLocal, path.Join(resolvedDir, filepath.Base(resolvedLocal)))
}

// UploadFileTo streams localPath to an explicit remote file path remotePath in
// 32KB chunks, emitting real-time TransferProgress updates.
func (m *Manager) UploadFileTo(ctx context.Context, hostID, localPath, remotePath string) (string, error) {
	client, err := m.getSFTPClient(ctx, hostID)
	if err != nil {
		return "", err
	}
	resolvedLocal, err := resolveLocalPath(localPath)
	if err != nil {
		return "", err
	}
	resolvedRemote, err := resolveRemotePath(client, remotePath)
	if err != nil {
		return "", err
	}
	return m.uploadWithClient(ctx, client, resolvedLocal, resolvedRemote)
}

func (m *Manager) uploadWithClient(ctx context.Context, client *pkgsftp.Client, resolvedLocal, remotePath string) (string, error) {
	src, err := os.Open(resolvedLocal)
	if err != nil {
		return "", fmt.Errorf("sftp: open local file %q: %w", resolvedLocal, err)
	}
	defer src.Close()

	info, err := src.Stat()
	if err != nil {
		return "", fmt.Errorf("sftp: stat local file %q: %w", resolvedLocal, err)
	}

	fileName := filepath.Base(resolvedLocal)
	dst, err := client.OpenFile(remotePath, os.O_WRONLY|os.O_CREATE|os.O_TRUNC)
	if err != nil {
		return "", fmt.Errorf("sftp: create remote file %q: %w", remotePath, err)
	}

	transferID := uuid.NewString()
	err = m.streamTransfer(ctx, transferID, "upload", fileName, resolvedLocal, remotePath, info.Size(), src, dst)
	closeErr := dst.Close()
	if err != nil {
		return transferID, err
	}
	if closeErr != nil {
		m.emitProgress(types.TransferProgress{
			TransferID:  transferID,
			Direction:   "upload",
			FileName:    fileName,
			LocalPath:   resolvedLocal,
			RemotePath:  remotePath,
			Transferred: info.Size(),
			Total:       info.Size(),
			Done:        true,
			Error:       closeErr.Error(),
		})
		return transferID, fmt.Errorf("sftp: close remote file %q: %w", remotePath, closeErr)
	}
	return transferID, nil
}

// DownloadFile streams remotePath into localDir in 32KB chunks, emitting real-time
// TransferProgress updates and returning the generated transferId.
func (m *Manager) DownloadFile(ctx context.Context, hostID, remotePath, localDir string) (string, error) {
	client, err := m.getSFTPClient(ctx, hostID)
	if err != nil {
		return "", err
	}
	resolvedRemote, err := resolveRemotePath(client, remotePath)
	if err != nil {
		return "", err
	}
	resolvedDir, err := resolveLocalPath(localDir)
	if err != nil {
		return "", err
	}
	return m.downloadWithClient(ctx, client, resolvedRemote, filepath.Join(resolvedDir, path.Base(resolvedRemote)))
}

// DownloadFileTo streams remotePath to an explicit local file path localPath in
// 32KB chunks, emitting real-time TransferProgress updates.
func (m *Manager) DownloadFileTo(ctx context.Context, hostID, remotePath, localPath string) (string, error) {
	client, err := m.getSFTPClient(ctx, hostID)
	if err != nil {
		return "", err
	}
	resolvedRemote, err := resolveRemotePath(client, remotePath)
	if err != nil {
		return "", err
	}
	resolvedLocal, err := resolveLocalPath(localPath)
	if err != nil {
		return "", err
	}
	return m.downloadWithClient(ctx, client, resolvedRemote, resolvedLocal)
}

func (m *Manager) downloadWithClient(ctx context.Context, client *pkgsftp.Client, resolvedRemote, localPath string) (string, error) {
	src, err := client.Open(resolvedRemote)
	if err != nil {
		return "", fmt.Errorf("sftp: open remote file %q: %w", resolvedRemote, err)
	}
	defer src.Close()

	info, err := src.Stat()
	if err != nil {
		return "", fmt.Errorf("sftp: stat remote file %q: %w", resolvedRemote, err)
	}

	if err := os.MkdirAll(filepath.Dir(localPath), 0o755); err != nil {
		return "", fmt.Errorf("sftp: ensure local dir %q: %w", filepath.Dir(localPath), err)
	}

	fileName := path.Base(resolvedRemote)
	dst, err := os.OpenFile(localPath, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o644)
	if err != nil {
		return "", fmt.Errorf("sftp: create local file %q: %w", localPath, err)
	}

	transferID := uuid.NewString()
	err = m.streamTransfer(ctx, transferID, "download", fileName, localPath, resolvedRemote, info.Size(), src, dst)
	closeErr := dst.Close()
	if err != nil {
		return transferID, err
	}
	if closeErr != nil {
		m.emitProgress(types.TransferProgress{
			TransferID:  transferID,
			Direction:   "download",
			FileName:    fileName,
			LocalPath:   localPath,
			RemotePath:  resolvedRemote,
			Transferred: info.Size(),
			Total:       info.Size(),
			Done:        true,
			Error:       closeErr.Error(),
		})
		return transferID, fmt.Errorf("sftp: close local file %q: %w", localPath, closeErr)
	}
	return transferID, nil
}

func (m *Manager) streamTransfer(
	ctx context.Context,
	transferID, direction, fileName, localPath, remotePath string,
	total int64,
	src io.Reader,
	dst io.Writer,
) error {
	if ctx == nil {
		ctx = context.Background()
	}

	buf := make([]byte, transferChunkSize)
	var transferred int64

	for {
		if err := ctx.Err(); err != nil {
			m.emitProgress(types.TransferProgress{
				TransferID:  transferID,
				Direction:   direction,
				FileName:    fileName,
				LocalPath:   localPath,
				RemotePath:  remotePath,
				Transferred: transferred,
				Total:       total,
				Done:        true,
				Error:       err.Error(),
			})
			return err
		}

		n, readErr := src.Read(buf)
		if n > 0 {
			if err := writeFull(dst, buf[:n]); err != nil {
				m.emitProgress(types.TransferProgress{
					TransferID:  transferID,
					Direction:   direction,
					FileName:    fileName,
					LocalPath:   localPath,
					RemotePath:  remotePath,
					Transferred: transferred,
					Total:       total,
					Done:        true,
					Error:       err.Error(),
				})
				return err
			}
			transferred += int64(n)
			if readErr == nil {
				m.emitProgress(types.TransferProgress{
					TransferID:  transferID,
					Direction:   direction,
					FileName:    fileName,
					LocalPath:   localPath,
					RemotePath:  remotePath,
					Transferred: transferred,
					Total:       total,
					Done:        false,
				})
			}
		}

		if readErr == io.EOF {
			m.emitProgress(types.TransferProgress{
				TransferID:  transferID,
				Direction:   direction,
				FileName:    fileName,
				LocalPath:   localPath,
				RemotePath:  remotePath,
				Transferred: transferred,
				Total:       total,
				Done:        true,
			})
			return nil
		}

		if readErr != nil {
			m.emitProgress(types.TransferProgress{
				TransferID:  transferID,
				Direction:   direction,
				FileName:    fileName,
				LocalPath:   localPath,
				RemotePath:  remotePath,
				Transferred: transferred,
				Total:       total,
				Done:        true,
				Error:       readErr.Error(),
			})
			return readErr
		}
	}
}

func writeFull(w io.Writer, data []byte) error {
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

func (m *Manager) emitProgress(p types.TransferProgress) {
	if m.onProgress != nil {
		m.onProgress(p)
	}
}

// RemoteMkdir creates a remote directory (and parent directories if needed).
func (m *Manager) RemoteMkdir(ctx context.Context, hostID, remotePath string) error {
	client, err := m.getSFTPClient(ctx, hostID)
	if err != nil {
		return err
	}
	resolved, err := resolveRemotePath(client, remotePath)
	if err != nil {
		return err
	}
	return client.MkdirAll(resolved)
}

// RemoteRename renames or moves a remote file or directory.
func (m *Manager) RemoteRename(ctx context.Context, hostID, oldPath, newPath string) error {
	client, err := m.getSFTPClient(ctx, hostID)
	if err != nil {
		return err
	}
	oldResolved, err := resolveRemotePath(client, oldPath)
	if err != nil {
		return err
	}
	newResolved, err := resolveRemotePath(client, newPath)
	if err != nil {
		return err
	}
	if _, hasPosix := client.HasExtension("posix-rename@openssh.com"); hasPosix {
		return client.PosixRename(oldResolved, newResolved)
	}
	return client.Rename(oldResolved, newResolved)
}

// RemoteDelete deletes a remote file or recursively deletes a remote directory.
func (m *Manager) RemoteDelete(ctx context.Context, hostID, remotePath string, isDir bool) error {
	client, err := m.getSFTPClient(ctx, hostID)
	if err != nil {
		return err
	}
	resolved, err := resolveRemotePath(client, remotePath)
	if err != nil {
		return err
	}
	if isDir {
		return client.RemoveAll(resolved)
	}
	return client.Remove(resolved)
}

// RemoteChmod updates UNIX permissions on a remote path.
func (m *Manager) RemoteChmod(ctx context.Context, hostID, remotePath string, mode uint32) error {
	client, err := m.getSFTPClient(ctx, hostID)
	if err != nil {
		return err
	}
	resolved, err := resolveRemotePath(client, remotePath)
	if err != nil {
		return err
	}
	return client.Chmod(resolved, os.FileMode(mode))
}

// ReadRemoteTextFile reads a remote file up to 2MB for inline text preview/editing.
func (m *Manager) ReadRemoteTextFile(ctx context.Context, hostID, remotePath string) (string, error) {
	client, err := m.getSFTPClient(ctx, hostID)
	if err != nil {
		return "", err
	}
	resolved, err := resolveRemotePath(client, remotePath)
	if err != nil {
		return "", err
	}

	info, err := client.Stat(resolved)
	if err != nil {
		return "", fmt.Errorf("sftp: stat %q: %w", resolved, err)
	}
	if info.Size() > maxRemoteTextBytes {
		return "", fmt.Errorf("sftp: file %q exceeds 2MB limit (%d bytes)", resolved, info.Size())
	}

	f, err := client.Open(resolved)
	if err != nil {
		return "", fmt.Errorf("sftp: open %q: %w", resolved, err)
	}
	defer f.Close()

	data, err := io.ReadAll(io.LimitReader(f, maxRemoteTextBytes+1))
	if err != nil {
		return "", fmt.Errorf("sftp: read %q: %w", resolved, err)
	}
	if len(data) > maxRemoteTextBytes {
		return "", fmt.Errorf("sftp: file %q exceeds 2MB limit", resolved)
	}
	return string(data), nil
}

// WriteRemoteTextFile writes text content to remotePath, creating or truncating it.
func (m *Manager) WriteRemoteTextFile(ctx context.Context, hostID, remotePath, content string) error {
	client, err := m.getSFTPClient(ctx, hostID)
	if err != nil {
		return err
	}
	resolved, err := resolveRemotePath(client, remotePath)
	if err != nil {
		return err
	}

	f, err := client.OpenFile(resolved, os.O_WRONLY|os.O_CREATE|os.O_TRUNC)
	if err != nil {
		return fmt.Errorf("sftp: open %q for write: %w", resolved, err)
	}
	err = writeFull(f, []byte(content))
	closeErr := f.Close()
	if err != nil {
		return fmt.Errorf("sftp: write %q: %w", resolved, err)
	}
	if closeErr != nil {
		return fmt.Errorf("sftp: close %q: %w", resolved, closeErr)
	}
	return nil
}

// LocalMkdir creates a local directory (including parents).
func (m *Manager) LocalMkdir(dirPath string) error {
	resolved, err := resolveLocalPath(dirPath)
	if err != nil {
		return err
	}
	return os.MkdirAll(resolved, 0o755)
}

// LocalDelete removes a local file or recursively deletes a local directory.
func (m *Manager) LocalDelete(targetPath string, isDir bool) error {
	resolved, err := resolveLocalPath(targetPath)
	if err != nil {
		return err
	}
	if isDir {
		return os.RemoveAll(resolved)
	}
	return os.Remove(resolved)
}

func resolveLocalPath(p string) (string, error) {
	trimmed := strings.TrimSpace(p)
	if trimmed == "" || trimmed == "~" {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", fmt.Errorf("sftp: resolve home dir: %w", err)
		}
		return filepath.Clean(home), nil
	}
	if strings.HasPrefix(trimmed, "~/") || strings.HasPrefix(trimmed, `~\`) {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", fmt.Errorf("sftp: resolve home dir: %w", err)
		}
		return filepath.Clean(filepath.Join(home, trimmed[2:])), nil
	}
	return filepath.Clean(trimmed), nil
}

func resolveRemotePath(client *pkgsftp.Client, p string) (string, error) {
	trimmed := strings.TrimSpace(p)
	trimmed = strings.ReplaceAll(trimmed, "\\", "/")
	if trimmed == "" || trimmed == "~" {
		wd, err := client.Getwd()
		if err != nil {
			return "", fmt.Errorf("sftp: remote Getwd: %w", err)
		}
		return wd, nil
	}
	if strings.HasPrefix(trimmed, "~/") {
		wd, err := client.Getwd()
		if err != nil {
			return "", fmt.Errorf("sftp: remote Getwd: %w", err)
		}
		return path.Join(wd, trimmed[2:]), nil
	}
	return path.Clean(trimmed), nil
}

func sortEntries(entries []types.SFTPEntry) {
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].IsDir != entries[j].IsDir {
			return entries[i].IsDir
		}
		li := strings.ToLower(entries[i].Name)
		lj := strings.ToLower(entries[j].Name)
		if li != lj {
			return li < lj
		}
		return entries[i].Name < entries[j].Name
	})
}
