package ssh

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/binary"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	gossh "golang.org/x/crypto/ssh"

	"termgod/internal/types"
)

type testKnownHostStore struct {
	mu    sync.Mutex
	items map[string]types.KnownHost
}

func newTestKnownHostStore() *testKnownHostStore {
	return &testKnownHostStore{items: make(map[string]types.KnownHost)}
}

func (s *testKnownHostStore) GetKnownHost(hostPort string) (types.KnownHost, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	kh, ok := s.items[hostPort]
	return kh, ok
}

func (s *testKnownHostStore) SaveKnownHost(kh types.KnownHost) (types.KnownHost, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.items[kh.HostPort] = kh
	return kh, nil
}

type ptyEvent struct {
	term string
	cols int
	rows int
}

type testSSHServer struct {
	addr         string
	port         int
	hostKey      gossh.Signer
	fingerprint  string
	listener     net.Listener
	activeConns  atomic.Int32
	totalConns   atomic.Int32
	keepAliveHit atomic.Int32
	ptyEvents    chan ptyEvent
	resizeEvents chan ptyEvent
}

type testServerOpts struct {
	password       string
	kbdInteractive bool
	authorizedKey  gossh.PublicKey
	allowForward   bool
	hostKey        gossh.Signer
}

func generateEd25519Signer(t *testing.T) (gossh.Signer, ed25519.PrivateKey) {
	t.Helper()
	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate ed25519 key: %v", err)
	}
	signer, err := gossh.NewSignerFromKey(priv)
	if err != nil {
		t.Fatalf("signer from key: %v", err)
	}
	return signer, priv
}

func startTestSSHServer(t *testing.T, opts testServerOpts) *testSSHServer {
	t.Helper()

	hostKey := opts.hostKey
	if hostKey == nil {
		hostKey, _ = generateEd25519Signer(t)
	}

	srv := &testSSHServer{
		hostKey:      hostKey,
		fingerprint:  gossh.FingerprintSHA256(hostKey.PublicKey()),
		ptyEvents:    make(chan ptyEvent, 8),
		resizeEvents: make(chan ptyEvent, 16),
	}

	cfg := &gossh.ServerConfig{}
	cfg.AddHostKey(hostKey)

	if opts.password != "" && !opts.kbdInteractive {
		cfg.PasswordCallback = func(_ gossh.ConnMetadata, pass []byte) (*gossh.Permissions, error) {
			if string(pass) == opts.password {
				return nil, nil
			}
			return nil, errors.New("invalid password")
		}
	}
	if opts.kbdInteractive {
		cfg.KeyboardInteractiveCallback = func(_ gossh.ConnMetadata, client gossh.KeyboardInteractiveChallenge) (*gossh.Permissions, error) {
			answers, err := client("test", "Enter password", []string{"Password: "}, []bool{false})
			if err != nil || len(answers) != 1 || answers[0] != opts.password {
				return nil, errors.New("invalid keyboard-interactive answer")
			}
			return nil, nil
		}
	}
	if opts.authorizedKey != nil {
		want := opts.authorizedKey.Marshal()
		cfg.PublicKeyCallback = func(_ gossh.ConnMetadata, key gossh.PublicKey) (*gossh.Permissions, error) {
			if bytes.Equal(key.Marshal(), want) {
				return nil, nil
			}
			return nil, errors.New("unauthorized public key")
		}
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen ssh server: %v", err)
	}
	srv.listener = ln
	tcpAddr := ln.Addr().(*net.TCPAddr)
	srv.addr = "127.0.0.1"
	srv.port = tcpAddr.Port

	t.Cleanup(func() {
		_ = ln.Close()
	})

	go func() {
		for {
			netConn, err := ln.Accept()
			if err != nil {
				return
			}
			go srv.serveConn(netConn, cfg, opts)
		}
	}()

	return srv
}

func (s *testSSHServer) hostPort() string {
	return net.JoinHostPort(s.addr, strconv.Itoa(s.port))
}

func (s *testSSHServer) serveConn(netConn net.Conn, cfg *gossh.ServerConfig, opts testServerOpts) {
	sshConn, chans, reqs, err := gossh.NewServerConn(netConn, cfg)
	if err != nil {
		_ = netConn.Close()
		return
	}

	s.activeConns.Add(1)
	s.totalConns.Add(1)
	var fwdMu sync.Mutex
	fwdConns := make(map[net.Conn]struct{})
	defer func() {
		_ = sshConn.Close()
		fwdMu.Lock()
		for rc := range fwdConns {
			_ = rc.Close()
		}
		fwdMu.Unlock()
		s.activeConns.Add(-1)
	}()

	go func() {
		for req := range reqs {
			if req.Type == "keepalive@openssh.com" {
				s.keepAliveHit.Add(1)
				if req.WantReply {
					_ = req.Reply(true, nil)
				}
				continue
			}
			if req.WantReply {
				_ = req.Reply(false, nil)
			}
		}
	}()

	for newChan := range chans {
		switch newChan.ChannelType() {
		case "session":
			ch, requests, err := newChan.Accept()
			if err != nil {
				continue
			}
			go s.handleSession(ch, requests)
		case "direct-tcpip":
			if !opts.allowForward {
				_ = newChan.Reject(gossh.Prohibited, "forwarding disabled")
				continue
			}
			var payload struct {
				DestAddr   string
				DestPort   uint32
				OriginAddr string
				OriginPort uint32
			}
			if err := gossh.Unmarshal(newChan.ExtraData(), &payload); err != nil {
				_ = newChan.Reject(gossh.ConnectionFailed, "bad payload")
				continue
			}
			target := net.JoinHostPort(payload.DestAddr, strconv.Itoa(int(payload.DestPort)))
			remoteConn, err := net.DialTimeout("tcp", target, 5*time.Second)
			if err != nil {
				_ = newChan.Reject(gossh.ConnectionFailed, err.Error())
				continue
			}
			ch, requests, err := newChan.Accept()
			if err != nil {
				_ = remoteConn.Close()
				continue
			}
			fwdMu.Lock()
			fwdConns[remoteConn] = struct{}{}
			fwdMu.Unlock()
			go gossh.DiscardRequests(requests)
			go func() {
				defer func() {
					_ = ch.Close()
					_ = remoteConn.Close()
					fwdMu.Lock()
					delete(fwdConns, remoteConn)
					fwdMu.Unlock()
				}()
				var wg sync.WaitGroup
				wg.Add(2)
				go func() {
					defer wg.Done()
					_, _ = io.Copy(ch, remoteConn)
					_ = ch.CloseWrite()
				}()
				go func() {
					defer wg.Done()
					_, _ = io.Copy(remoteConn, ch)
					if hc, ok := remoteConn.(interface{ CloseWrite() error }); ok {
						_ = hc.CloseWrite()
					} else {
						_ = remoteConn.Close()
					}
				}()
				wg.Wait()
			}()
		default:
			_ = newChan.Reject(gossh.UnknownChannelType, "unknown channel type")
		}
	}
}

func (s *testSSHServer) handleSession(ch gossh.Channel, reqs <-chan *gossh.Request) {
	defer ch.Close()
	for req := range reqs {
		switch req.Type {
		case "pty-req":
			if len(req.Payload) >= 4 {
				termLen := int(binary.BigEndian.Uint32(req.Payload[:4]))
				if len(req.Payload) >= 4+termLen+8 {
					term := string(req.Payload[4 : 4+termLen])
					cols := int(binary.BigEndian.Uint32(req.Payload[4+termLen : 8+termLen]))
					rows := int(binary.BigEndian.Uint32(req.Payload[8+termLen : 12+termLen]))
					select {
					case s.ptyEvents <- ptyEvent{term: term, cols: cols, rows: rows}:
					default:
					}
				}
			}
			if req.WantReply {
				_ = req.Reply(true, nil)
			}
		case "window-change":
			if len(req.Payload) >= 8 {
				cols := int(binary.BigEndian.Uint32(req.Payload[0:4]))
				rows := int(binary.BigEndian.Uint32(req.Payload[4:8]))
				select {
				case s.resizeEvents <- ptyEvent{cols: cols, rows: rows}:
				default:
				}
			}
			if req.WantReply {
				_ = req.Reply(true, nil)
			}
		case "shell":
			if req.WantReply {
				_ = req.Reply(true, nil)
			}
			go func() {
				_, _ = io.WriteString(ch, "READY\n")
				buf := make([]byte, 4096)
				var lineBuf strings.Builder
				for {
					n, err := ch.Read(buf)
					if n > 0 {
						chunk := string(buf[:n])
						_, _ = io.WriteString(ch, "ECHO:"+chunk)
						lineBuf.WriteString(chunk)
						if strings.Contains(lineBuf.String(), "exit ") || strings.TrimSpace(lineBuf.String()) == "exit" {
							code := uint32(0)
							for _, line := range strings.Split(lineBuf.String(), "\n") {
								line = strings.TrimSpace(line)
								if strings.HasPrefix(line, "exit ") {
									if parsed, convErr := strconv.Atoi(strings.TrimSpace(strings.TrimPrefix(line, "exit "))); convErr == nil {
										code = uint32(parsed)
									}
								}
							}
							var status [4]byte
							binary.BigEndian.PutUint32(status[:], code)
							_, _ = ch.SendRequest("exit-status", false, status[:])
							_ = ch.Close()
							return
						}
					}
					if err != nil {
						return
					}
				}
			}()
		default:
			if req.WantReply {
				_ = req.Reply(false, nil)
			}
		}
	}
}

func TestPasswordAndKeyboardInteractiveAuth(t *testing.T) {
	pwSrv := startTestSSHServer(t, testServerOpts{password: "secret123"})
	kbdSrv := startTestSSHServer(t, testServerOpts{password: "kbdpass", kbdInteractive: true})

	khStore := newTestKnownHostStore()
	_, _ = khStore.SaveKnownHost(types.KnownHost{HostPort: pwSrv.hostPort(), Fingerprint: pwSrv.fingerprint})
	_, _ = khStore.SaveKnownHost(types.KnownHost{HostPort: kbdSrv.hostPort(), Fingerprint: kbdSrv.fingerprint})

	mgr := NewManager(nil, nil, khStore, nil)
	defer mgr.CloseAll()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Valid password auth
	c1, err := mgr.DialClient(ctx, types.Host{
		Address:  pwSrv.addr,
		Port:     pwSrv.port,
		Username: "alice",
		AuthType: "password",
		Password: "secret123",
	})
	if err != nil {
		t.Fatalf("password DialClient failed: %v", err)
	}
	_ = c1.Close()

	// Wrong password rejected
	if _, err := mgr.DialClient(ctx, types.Host{
		Address:  pwSrv.addr,
		Port:     pwSrv.port,
		Username: "alice",
		AuthType: "password",
		Password: "wrong",
	}); err == nil {
		t.Fatal("expected wrong password to fail")
	}

	// Keyboard-interactive auth
	c2, err := mgr.DialClient(ctx, types.Host{
		Address:  kbdSrv.addr,
		Port:     kbdSrv.port,
		Username: "bob",
		AuthType: "password",
		Password: "kbdpass",
	})
	if err != nil {
		t.Fatalf("keyboard-interactive DialClient failed: %v", err)
	}
	_ = c2.Close()
}

func TestEd25519KeyAuth(t *testing.T) {
	unencSigner, unencPriv := generateEd25519Signer(t)
	encSigner, encPriv := generateEd25519Signer(t)

	unencPEMBlock, err := gossh.MarshalPrivateKey(unencPriv, "unenc")
	if err != nil {
		t.Fatalf("marshal unenc key: %v", err)
	}
	encPEMBlock, err := gossh.MarshalPrivateKeyWithPassphrase(encPriv, "enc", []byte("keypass"))
	if err != nil {
		t.Fatalf("marshal enc key: %v", err)
	}

	unencPEM := string(pem.EncodeToMemory(unencPEMBlock))
	encPEM := string(pem.EncodeToMemory(encPEMBlock))

	srv1 := startTestSSHServer(t, testServerOpts{authorizedKey: unencSigner.PublicKey()})
	srv2 := startTestSSHServer(t, testServerOpts{authorizedKey: encSigner.PublicKey()})

	khStore := newTestKnownHostStore()
	_, _ = khStore.SaveKnownHost(types.KnownHost{HostPort: srv1.hostPort(), Fingerprint: srv1.fingerprint})
	_, _ = khStore.SaveKnownHost(types.KnownHost{HostPort: srv2.hostPort(), Fingerprint: srv2.fingerprint})

	keys := map[string]types.SSHKey{
		"k1": {ID: "k1", PrivateKey: unencPEM},
		"k2": {ID: "k2", PrivateKey: encPEM, Passphrase: "keypass"},
		"k3": {ID: "k3", PrivateKey: encPEM, Passphrase: "bad"},
	}

	mgr := NewManager(nil, func(id string) (types.SSHKey, bool) {
		k, ok := keys[id]
		return k, ok
	}, khStore, nil)
	defer mgr.CloseAll()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	c1, err := mgr.DialClient(ctx, types.Host{
		Address: srv1.addr, Port: srv1.port, Username: "u1", AuthType: "key", KeyID: "k1",
	})
	if err != nil {
		t.Fatalf("unencrypted ed25519 auth failed: %v", err)
	}
	_ = c1.Close()

	c2, err := mgr.DialClient(ctx, types.Host{
		Address: srv2.addr, Port: srv2.port, Username: "u2", AuthType: "key", KeyID: "k2",
	})
	if err != nil {
		t.Fatalf("passphrase ed25519 auth failed: %v", err)
	}
	_ = c2.Close()

	if _, err := mgr.DialClient(ctx, types.Host{
		Address: srv2.addr, Port: srv2.port, Username: "u2", AuthType: "key", KeyID: "k3",
	}); err == nil {
		t.Fatal("expected wrong key passphrase to fail")
	}
}

func TestTOFUFlow(t *testing.T) {
	srv := startTestSSHServer(t, testServerOpts{password: "pw"})
	khStore := newTestKnownHostStore()
	challenges := make(chan types.HostKeyChallenge, 4)

	mgr := NewManager(nil, nil, khStore, func(ch types.HostKeyChallenge) {
		challenges <- ch
	})
	defer mgr.CloseAll()

	host := types.Host{
		Address:  srv.addr,
		Port:     srv.port,
		Username: "u",
		AuthType: "password",
		Password: "pw",
	}

	// 1. Unknown host -> reject
	ctx1, cancel1 := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel1()
	errCh := make(chan error, 1)
	go func() {
		_, err := mgr.DialClient(ctx1, host)
		errCh <- err
	}()

	ch1 := <-challenges
	if ch1.Status != "unknown" || ch1.Fingerprint != srv.fingerprint || ch1.HostPort != srv.hostPort() {
		t.Fatalf("unexpected initial challenge: %+v", ch1)
	}
	if err := mgr.RespondHostKeyChallenge(ch1.ChallengeID, false); err != nil {
		t.Fatalf("RespondHostKeyChallenge reject: %v", err)
	}
	if err := <-errCh; err == nil {
		t.Fatal("expected dial to fail after host key rejection")
	}
	if _, ok := khStore.GetKnownHost(srv.hostPort()); ok {
		t.Fatal("rejected host key must not be saved")
	}

	// 2. Unknown host -> accept -> saved
	ctx2, cancel2 := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel2()
	clientCh := make(chan *gossh.Client, 1)
	go func() {
		c, err := mgr.DialClient(ctx2, host)
		if err != nil {
			errCh <- err
			return
		}
		clientCh <- c
	}()

	ch2 := <-challenges
	if err := mgr.RespondHostKeyChallenge(ch2.ChallengeID, true); err != nil {
		t.Fatalf("RespondHostKeyChallenge accept: %v", err)
	}
	select {
	case err := <-errCh:
		t.Fatalf("expected dial success, got err: %v", err)
	case c := <-clientCh:
		_ = c.Close()
	}

	saved, ok := khStore.GetKnownHost(srv.hostPort())
	if !ok || saved.Fingerprint != srv.fingerprint {
		t.Fatalf("expected saved fingerprint %s, got %+v (ok=%v)", srv.fingerprint, saved, ok)
	}

	// 3. Second dial uses stored key with zero prompts
	cAgain, err := mgr.DialClient(ctx2, host)
	if err != nil {
		t.Fatalf("trusted second dial failed: %v", err)
	}
	_ = cAgain.Close()
	select {
	case extra := <-challenges:
		t.Fatalf("unexpected prompt on already-trusted host: %+v", extra)
	default:
	}

	// 4. Key mismatch detection (new server key on same hostPort)
	newKey, _ := generateEd25519Signer(t)
	newFP := gossh.FingerprintSHA256(newKey.PublicKey())
	srv2 := startTestSSHServer(t, testServerOpts{password: "pw", hostKey: newKey})
	// Save old fingerprint under srv2's hostPort to simulate key rotation.
	_, _ = khStore.SaveKnownHost(types.KnownHost{
		ID:          "old-id",
		HostPort:    srv2.hostPort(),
		KeyType:     "ssh-ed25519",
		Fingerprint: srv.fingerprint,
	})

	host2 := types.Host{Address: srv2.addr, Port: srv2.port, Username: "u", AuthType: "password", Password: "pw"}
	go func() {
		c, err := mgr.DialClient(ctx2, host2)
		if err != nil {
			errCh <- err
			return
		}
		clientCh <- c
	}()

	ch3 := <-challenges
	if ch3.Status != "mismatch" || ch3.PreviousFingerprint != srv.fingerprint || ch3.Fingerprint != newFP {
		t.Fatalf("unexpected mismatch challenge: %+v", ch3)
	}
	if err := mgr.RespondHostKeyChallenge(ch3.ChallengeID, true); err != nil {
		t.Fatalf("accept mismatch: %v", err)
	}
	select {
	case err := <-errCh:
		t.Fatalf("expected mismatch-accepted dial success, got: %v", err)
	case c := <-clientCh:
		_ = c.Close()
	}

	updated, _ := khStore.GetKnownHost(srv2.hostPort())
	if updated.Fingerprint != newFP {
		t.Fatalf("expected updated fingerprint %s, got %s", newFP, updated.Fingerprint)
	}
}

func TestTwoHopJumpHostAndCycleDetection(t *testing.T) {
	jump2 := startTestSSHServer(t, testServerOpts{password: "j2", allowForward: true})
	jump1 := startTestSSHServer(t, testServerOpts{password: "j1", allowForward: true})
	target := startTestSSHServer(t, testServerOpts{password: "tgt"})

	khStore := newTestKnownHostStore()
	_, _ = khStore.SaveKnownHost(types.KnownHost{HostPort: jump2.hostPort(), Fingerprint: jump2.fingerprint})
	_, _ = khStore.SaveKnownHost(types.KnownHost{HostPort: jump1.hostPort(), Fingerprint: jump1.fingerprint})
	_, _ = khStore.SaveKnownHost(types.KnownHost{HostPort: target.hostPort(), Fingerprint: target.fingerprint})

	hosts := map[string]types.Host{
		"jump2": {ID: "jump2", Address: jump2.addr, Port: jump2.port, Username: "u2", AuthType: "password", Password: "j2"},
		"jump1": {ID: "jump1", Address: jump1.addr, Port: jump1.port, Username: "u1", AuthType: "password", Password: "j1", JumpHostID: "jump2"},
		"tgt":   {ID: "tgt", Address: target.addr, Port: target.port, Username: "ut", AuthType: "password", Password: "tgt", JumpHostID: "jump1"},
		"cycA":  {ID: "cycA", Address: target.addr, Port: target.port, Username: "u", AuthType: "password", Password: "tgt", JumpHostID: "cycB"},
		"cycB":  {ID: "cycB", Address: target.addr, Port: target.port, Username: "u", AuthType: "password", Password: "tgt", JumpHostID: "cycA"},
	}

	mgr := NewManager(func(id string) (types.Host, bool) {
		h, ok := hosts[id]
		return h, ok
	}, nil, khStore, nil)
	defer mgr.CloseAll()

	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()

	// Cycle detection
	if _, err := mgr.DialClient(ctx, hosts["cycA"]); err == nil || !strings.Contains(err.Error(), "cycle") {
		t.Fatalf("expected jump host cycle error, got: %v", err)
	}

	// 2-hop JumpHost terminal session
	ts, err := mgr.OpenTerminal(ctx, hosts["tgt"], 100, 30)
	if err != nil {
		t.Fatalf("OpenTerminal via 2-hop jump failed: %v", err)
	}

	if jump2.totalConns.Load() == 0 || jump1.totalConns.Load() == 0 || target.totalConns.Load() == 0 {
		t.Fatalf("expected all 3 hops to receive connections, got j2=%d j1=%d tgt=%d",
			jump2.totalConns.Load(), jump1.totalConns.Load(), target.totalConns.Load())
	}

	buf := make([]byte, 256)
	n, err := ts.Read(buf)
	if err != nil || !strings.Contains(string(buf[:n]), "READY") {
		t.Fatalf("expected READY banner, got %q (err=%v)", string(buf[:n]), err)
	}

	// Closing terminal session must tear down jump1 and jump2 clients too.
	if err := ts.Close(); err != nil {
		t.Fatalf("close terminal session: %v", err)
	}

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if jump2.activeConns.Load() == 0 && jump1.activeConns.Load() == 0 && target.activeConns.Load() == 0 {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("expected all jump connections closed, remaining active: j2=%d j1=%d tgt=%d",
		jump2.activeConns.Load(), jump1.activeConns.Load(), target.activeConns.Load())
}

func TestOpenTerminalStartupResizeWaitQuickConnectAndKeepAlive(t *testing.T) {
	srv := startTestSSHServer(t, testServerOpts{password: "secret"})
	khStore := newTestKnownHostStore()
	_, _ = khStore.SaveKnownHost(types.KnownHost{HostPort: srv.hostPort(), Fingerprint: srv.fingerprint})

	mgr := NewManager(nil, nil, khStore, nil)
	defer mgr.CloseAll()

	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()

	host := types.Host{
		ID:             "h1",
		Address:        srv.addr,
		Port:           srv.port,
		Username:       "ops",
		AuthType:       "password",
		Password:       "secret",
		StartupCommand: "whoami",
		KeepAliveSec:   1,
	}

	ts, err := mgr.OpenTerminal(ctx, host, 95, 28)
	if err != nil {
		t.Fatalf("OpenTerminal failed: %v", err)
	}
	defer ts.Close()

	select {
	case ptyEv := <-srv.ptyEvents:
		if ptyEv.term != "xterm-256color" || ptyEv.cols != 95 || ptyEv.rows != 28 {
			t.Fatalf("unexpected PTY request: %+v", ptyEv)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for pty-req")
	}

	// Read until startup command echo is observed.
	var collected strings.Builder
	buf := make([]byte, 1024)
	readDeadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(readDeadline) && !strings.Contains(collected.String(), "whoami") {
		n, rErr := ts.Read(buf)
		if n > 0 {
			collected.Write(buf[:n])
		}
		if rErr != nil {
			t.Fatalf("read failed: %v", rErr)
		}
	}
	if !strings.Contains(collected.String(), "whoami") {
		t.Fatalf("expected startup command in output, got %q", collected.String())
	}

	// Resize
	if err := ts.Resize(132, 44); err != nil {
		t.Fatalf("Resize failed: %v", err)
	}
	select {
	case rs := <-srv.resizeEvents:
		if rs.cols != 132 || rs.rows != 44 {
			t.Fatalf("unexpected resize dimensions: %+v", rs)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for window-change")
	}

	// KeepAlive tick observed
	kaDeadline := time.Now().Add(2500 * time.Millisecond)
	for time.Now().Before(kaDeadline) && srv.keepAliveHit.Load() == 0 {
		time.Sleep(25 * time.Millisecond)
	}
	if srv.keepAliveHit.Load() == 0 {
		t.Fatal("expected at least one keepalive@openssh.com request")
	}

	// Exit code propagation
	if _, err := ts.Write([]byte("exit 7\n")); err != nil {
		t.Fatalf("write exit failed: %v", err)
	}
	code, err := ts.Wait()
	if err != nil || code != 7 {
		t.Fatalf("expected exit code 7 (err=nil), got code=%d err=%v", code, err)
	}

	// QuickConnect
	qts, err := mgr.QuickConnect(ctx, srv.addr, srv.port, "quick", "secret", 80, 24)
	if err != nil {
		t.Fatalf("QuickConnect failed: %v", err)
	}
	defer qts.Close()
	if _, err := qts.Write([]byte("ping\n")); err != nil {
		t.Fatalf("QuickConnect write failed: %v", err)
	}
	n, err := qts.Read(buf)
	if err != nil || n == 0 {
		t.Fatalf("QuickConnect read failed: n=%d err=%v", n, err)
	}
}

func TestGetOrDialClientReuseAndRedial(t *testing.T) {
	srv := startTestSSHServer(t, testServerOpts{password: "pw"})
	khStore := newTestKnownHostStore()
	_, _ = khStore.SaveKnownHost(types.KnownHost{HostPort: srv.hostPort(), Fingerprint: srv.fingerprint})

	mgr := NewManager(nil, nil, khStore, nil)
	defer mgr.CloseAll()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	host := types.Host{
		ID:       "cached-1",
		Address:  srv.addr,
		Port:     srv.port,
		Username: "ops",
		AuthType: "password",
		Password: "pw",
	}

	c1, err := mgr.GetOrDialClient(ctx, host)
	if err != nil {
		t.Fatalf("first GetOrDialClient failed: %v", err)
	}
	c2, err := mgr.GetOrDialClient(ctx, host)
	if err != nil {
		t.Fatalf("second GetOrDialClient failed: %v", err)
	}
	if c1 != c2 {
		t.Fatal("expected GetOrDialClient to reuse active client")
	}

	// Kill c1 and verify transparent redial
	_ = c1.Close()
	_ = c1.Wait()

	c3, err := mgr.GetOrDialClient(ctx, host)
	if err != nil {
		t.Fatalf("redial GetOrDialClient failed: %v", err)
	}
	if c3 == c1 {
		t.Fatal("expected GetOrDialClient to redial a new client after death")
	}
	if _, _, err := c3.SendRequest("keepalive@openssh.com", true, nil); err != nil {
		t.Fatalf("expected redialed client to be functional, got err: %v", err)
	}

	mgr.CloseAll()
	if _, _, err := c3.SendRequest("keepalive@openssh.com", true, nil); err == nil {
		t.Fatal("expected CloseAll to close cached client")
	}
}

func TestHostKeyChallengeTimeoutAndCancel(t *testing.T) {
	srv := startTestSSHServer(t, testServerOpts{password: "pw"})
	khStore := newTestKnownHostStore()

	challenges := make(chan types.HostKeyChallenge, 1)
	mgr := NewManager(nil, nil, khStore, func(ch types.HostKeyChallenge) {
		challenges <- ch
	})
	defer mgr.CloseAll()

	ctx, cancel := context.WithCancel(context.Background())
	errCh := make(chan error, 1)
	go func() {
		_, err := mgr.DialClient(ctx, types.Host{
			Address: srv.addr, Port: srv.port, Username: "u", AuthType: "password", Password: "pw",
		})
		errCh <- err
	}()

	<-challenges
	cancel()

	select {
	case err := <-errCh:
		if err == nil {
			t.Fatal("expected cancellation error")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("DialClient did not unblock on ctx cancel")
	}

	if err := mgr.RespondHostKeyChallenge("nonexistent", true); err == nil {
		t.Fatal("expected error for unknown challengeId")
	}
	if !strings.Contains(fmt.Sprint(errors.New("ok")), "ok") {
		t.Fatal("unreachable")
	}
}
