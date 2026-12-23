package sftp

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"net"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	pkgsftp "github.com/pkg/sftp"
	gossh "golang.org/x/crypto/ssh"

	"termgod/internal/ssh"
	"termgod/internal/types"
)

type memKnownHosts struct {
	mu    sync.Mutex
	items map[string]types.KnownHost
}

func (m *memKnownHosts) GetKnownHost(hostPort string) (types.KnownHost, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	v, ok := m.items[hostPort]
	return v, ok
}

func (m *memKnownHosts) SaveKnownHost(kh types.KnownHost) (types.KnownHost, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.items[kh.HostPort] = kh
	return kh, nil
}

func startTestSFTPServer(t *testing.T, rootDir string) (types.Host, *memKnownHosts) {
	t.Helper()

	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate ed25519 key: %v", err)
	}
	signer, err := gossh.NewSignerFromKey(priv)
	if err != nil {
		t.Fatalf("new signer: %v", err)
	}

	cfg := &gossh.ServerConfig{
		PasswordCallback: func(_ gossh.ConnMetadata, pass []byte) (*gossh.Permissions, error) {
			if string(pass) == "sftppass" {
				return nil, nil
			}
			return nil, errors.New("bad password")
		},
	}
	cfg.AddHostKey(signer)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen sftp ssh server: %v", err)
	}
	t.Cleanup(func() { _ = ln.Close() })

	go func() {
		for {
			nc, err := ln.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				sc, chans, reqs, err := gossh.NewServerConn(c, cfg)
				if err != nil {
					_ = c.Close()
					return
				}
				defer sc.Close()
				go gossh.DiscardRequests(reqs)

				for newChan := range chans {
					if newChan.ChannelType() != "session" {
						_ = newChan.Reject(gossh.UnknownChannelType, "unknown")
						continue
					}
					ch, chReqs, err := newChan.Accept()
					if err != nil {
						continue
					}
					go func(channel gossh.Channel, requests <-chan *gossh.Request) {
						defer channel.Close()
						for req := range requests {
							if req.Type == "subsystem" && len(req.Payload) >= 4 && string(req.Payload[4:]) == "sftp" {
								if req.WantReply {
									_ = req.Reply(true, nil)
								}
								srv, err := pkgsftp.NewServer(channel, pkgsftp.WithServerWorkingDirectory(rootDir))
								if err == nil {
									_ = srv.Serve()
									_ = srv.Close()
								}
								return
							}
							if req.WantReply {
								_ = req.Reply(false, nil)
							}
						}
					}(ch, chReqs)
				}
			}(nc)
		}
	}()

	tcpAddr := ln.Addr().(*net.TCPAddr)
	hostPort := net.JoinHostPort("127.0.0.1", strconv.Itoa(tcpAddr.Port))
	kh := &memKnownHosts{items: map[string]types.KnownHost{
		hostPort: {
			HostPort:    hostPort,
			KeyType:     signer.PublicKey().Type(),
			Fingerprint: gossh.FingerprintSHA256(signer.PublicKey()),
		},
	}}

	host := types.Host{
		ID:       "sftp-host-1",
		Address:  "127.0.0.1",
		Port:     tcpAddr.Port,
		Username: "tester",
		AuthType: "password",
		Password: "sftppass",
	}
	return host, kh
}

func TestLocalDirAndOps(t *testing.T) {
	base := t.TempDir()
	mgr := NewManager(nil, nil, nil)

	// Empty path defaults to UserHomeDir
	home, err := os.UserHomeDir()
	if err == nil {
		res, listErr := mgr.ListLocalDir("")
		if listErr != nil {
			t.Fatalf("ListLocalDir empty failed: %v", listErr)
		}
		if res.Path != filepath.Clean(home) {
			t.Fatalf("expected home %q, got %q", home, res.Path)
		}
	}

	if err := mgr.LocalMkdir(filepath.Join(base, "beta")); err != nil {
		t.Fatalf("LocalMkdir beta: %v", err)
	}
	if err := mgr.LocalMkdir(filepath.Join(base, "Alpha", "nested")); err != nil {
		t.Fatalf("LocalMkdir Alpha/nested: %v", err)
	}
	if err := os.WriteFile(filepath.Join(base, "zeta.txt"), []byte("z"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(base, "apple.txt"), []byte("ab"), 0o644); err != nil {
		t.Fatal(err)
	}

	listed, err := mgr.ListLocalDir(base)
	if err != nil {
		t.Fatalf("ListLocalDir failed: %v", err)
	}
	if len(listed.Entries) != 4 {
		t.Fatalf("expected 4 entries, got %d", len(listed.Entries))
	}
	wantNames := []string{"Alpha", "beta", "apple.txt", "zeta.txt"}
	for i, want := range wantNames {
		if listed.Entries[i].Name != want {
			t.Fatalf("entry[%d] expected %q, got %q", i, want, listed.Entries[i].Name)
		}
	}

	if err := mgr.LocalDelete(filepath.Join(base, "apple.txt"), false); err != nil {
		t.Fatalf("LocalDelete file: %v", err)
	}
	if err := mgr.LocalDelete(filepath.Join(base, "Alpha"), true); err != nil {
		t.Fatalf("LocalDelete dir: %v", err)
	}
	if _, err := os.Stat(filepath.Join(base, "Alpha")); !os.IsNotExist(err) {
		t.Fatal("expected Alpha dir to be deleted recursively")
	}
}

func TestSFTPFullWorkflow(t *testing.T) {
	remoteRoot := t.TempDir()
	localDir := t.TempDir()

	// Seed remoteRoot
	if err := os.MkdirAll(filepath.Join(remoteRoot, "z_dir"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(remoteRoot, "a_dir"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(remoteRoot, "b_file.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatal(err)
	}

	host, kh := startTestSFTPServer(t, remoteRoot)
	sshMgr := ssh.NewManager(func(id string) (types.Host, bool) {
		if id == host.ID {
			return host, true
		}
		return types.Host{}, false
	}, nil, kh, nil)
	defer sshMgr.CloseAll()

	var progressMu sync.Mutex
	var progressEvents []types.TransferProgress

	sftpMgr := NewManager(sshMgr, func(id string) (types.Host, bool) {
		if id == host.ID {
			return host, true
		}
		return types.Host{}, false
	}, func(p types.TransferProgress) {
		progressMu.Lock()
		progressEvents = append(progressEvents, p)
		progressMu.Unlock()
	})
	defer sftpMgr.CloseAll()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// ListRemoteDir with empty path resolves Getwd() and sorts dirs first
	listRes, err := sftpMgr.ListRemoteDir(ctx, host.ID, "")
	if err != nil {
		t.Fatalf("ListRemoteDir empty failed: %v", err)
	}
	if len(listRes.Entries) != 3 {
		t.Fatalf("expected 3 remote entries, got %d (%+v)", len(listRes.Entries), listRes.Entries)
	}
	if listRes.Entries[0].Name != "a_dir" || listRes.Entries[1].Name != "z_dir" || listRes.Entries[2].Name != "b_file.txt" {
		t.Fatalf("unexpected remote sort order: %+v", listRes.Entries)
	}
	remoteBase := listRes.Path

	// Upload 130KB file -> verify chunked progress + final done:true + matching content
	payload := bytes.Repeat([]byte("TERMGOD-SFTP-DATA-"), 7500) // ~135KB
	localSrc := filepath.Join(localDir, "payload.bin")
	if err := os.WriteFile(localSrc, payload, 0o644); err != nil {
		t.Fatal(err)
	}

	uploadID, err := sftpMgr.UploadFile(ctx, host.ID, localSrc, remoteBase)
	if err != nil {
		t.Fatalf("UploadFile failed: %v", err)
	}
	if uploadID == "" {
		t.Fatal("expected non-empty upload transferId")
	}

	gotRemote, err := os.ReadFile(filepath.Join(remoteRoot, "payload.bin"))
	if err != nil {
		t.Fatalf("read uploaded file on disk: %v", err)
	}
	if !bytes.Equal(gotRemote, payload) {
		t.Fatal("uploaded file content mismatch")
	}

	progressMu.Lock()
	var uploadUpdates []types.TransferProgress
	for _, ev := range progressEvents {
		if ev.TransferID == uploadID {
			uploadUpdates = append(uploadUpdates, ev)
		}
	}
	progressMu.Unlock()

	if len(uploadUpdates) < 4 {
		t.Fatalf("expected >=4 progress events for ~135KB upload, got %d", len(uploadUpdates))
	}
	lastUp := uploadUpdates[len(uploadUpdates)-1]
	if !lastUp.Done || lastUp.Transferred != int64(len(payload)) || lastUp.Total != int64(len(payload)) || lastUp.Direction != "upload" {
		t.Fatalf("unexpected final upload progress: %+v", lastUp)
	}

	// Download back
	dlDir := filepath.Join(localDir, "downloads")
	dlID, err := sftpMgr.DownloadFile(ctx, host.ID, path.Join(remoteBase, "payload.bin"), dlDir)
	if err != nil {
		t.Fatalf("DownloadFile failed: %v", err)
	}
	gotLocal, err := os.ReadFile(filepath.Join(dlDir, "payload.bin"))
	if err != nil {
		t.Fatalf("read downloaded file: %v", err)
	}
	if !bytes.Equal(gotLocal, payload) {
		t.Fatal("downloaded file content mismatch")
	}

	progressMu.Lock()
	var dlDone bool
	for _, ev := range progressEvents {
		if ev.TransferID == dlID && ev.Done && ev.Direction == "download" && ev.Transferred == int64(len(payload)) {
			dlDone = true
		}
	}
	progressMu.Unlock()
	if !dlDone {
		t.Fatal("expected final download done=true progress event")
	}

	// Explicit-path UploadFileTo / DownloadFileTo
	customRemote := path.Join(remoteBase, "explicit-upload.bin")
	if _, err := sftpMgr.UploadFileTo(ctx, host.ID, localSrc, customRemote); err != nil {
		t.Fatalf("UploadFileTo failed: %v", err)
	}
	customLocal := filepath.Join(dlDir, "explicit-download.bin")
	if _, err := sftpMgr.DownloadFileTo(ctx, host.ID, customRemote, customLocal); err != nil {
		t.Fatalf("DownloadFileTo failed: %v", err)
	}
	gotExplicit, err := os.ReadFile(customLocal)
	if err != nil || !bytes.Equal(gotExplicit, payload) {
		t.Fatalf("explicit-path round-trip mismatch (err=%v)", err)
	}

	// Mkdir, WriteRemoteTextFile, ReadRemoteTextFile, Rename, Chmod, Delete
	newDir := path.Join(remoteBase, "sub", "deep")
	if err := sftpMgr.RemoteMkdir(ctx, host.ID, newDir); err != nil {
		t.Fatalf("RemoteMkdir failed: %v", err)
	}

	notePath := path.Join(newDir, "note.txt")
	if err := sftpMgr.WriteRemoteTextFile(ctx, host.ID, notePath, "line1\nline2"); err != nil {
		t.Fatalf("WriteRemoteTextFile failed: %v", err)
	}
	text, err := sftpMgr.ReadRemoteTextFile(ctx, host.ID, notePath)
	if err != nil || text != "line1\nline2" {
		t.Fatalf("ReadRemoteTextFile got %q (err=%v)", text, err)
	}

	renamedPath := path.Join(newDir, "renamed.txt")
	if err := sftpMgr.RemoteRename(ctx, host.ID, notePath, renamedPath); err != nil {
		t.Fatalf("RemoteRename failed: %v", err)
	}
	if err := sftpMgr.RemoteChmod(ctx, host.ID, renamedPath, 0o600); err != nil {
		t.Fatalf("RemoteChmod failed: %v", err)
	}

	// >2MB read guard
	bigData := make([]byte, maxRemoteTextBytes+64)
	if err := os.WriteFile(filepath.Join(remoteRoot, "huge.txt"), bigData, 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := sftpMgr.ReadRemoteTextFile(ctx, host.ID, path.Join(remoteBase, "huge.txt")); err == nil || !strings.Contains(err.Error(), "2MB") {
		t.Fatalf("expected 2MB limit error, got: %v", err)
	}

	// Delete file & recursive dir delete
	if err := sftpMgr.RemoteDelete(ctx, host.ID, renamedPath, false); err != nil {
		t.Fatalf("RemoteDelete file failed: %v", err)
	}
	if err := sftpMgr.RemoteDelete(ctx, host.ID, path.Join(remoteBase, "sub"), true); err != nil {
		t.Fatalf("RemoteDelete recursive dir failed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(remoteRoot, "sub")); !os.IsNotExist(err) {
		t.Fatal("expected remote sub directory to be removed")
	}
}
