package tunnel

import (
	"bufio"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	gossh "golang.org/x/crypto/ssh"

	"termgod/internal/ssh"
	"termgod/internal/types"
)

type tunnelKnownHosts struct {
	mu    sync.Mutex
	items map[string]types.KnownHost
}

func (m *tunnelKnownHosts) GetKnownHost(hostPort string) (types.KnownHost, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	v, ok := m.items[hostPort]
	return v, ok
}

func (m *tunnelKnownHosts) SaveKnownHost(kh types.KnownHost) (types.KnownHost, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.items[kh.HostPort] = kh
	return kh, nil
}

func startEchoServer(t *testing.T, network, address string) (string, int) {
	t.Helper()
	ln, err := net.Listen(network, address)
	if err != nil {
		t.Fatalf("listen echo (%s %s): %v", network, address, err)
	}
	t.Cleanup(func() { _ = ln.Close() })

	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func(conn net.Conn) {
				defer conn.Close()
				r := bufio.NewReader(conn)
				line, err := r.ReadString('\n')
				if err != nil {
					return
				}
				_, _ = io.WriteString(conn, "ECHO:"+line)
			}(c)
		}
	}()

	tcpAddr := ln.Addr().(*net.TCPAddr)
	return tcpAddr.IP.String(), tcpAddr.Port
}

func startTunnelSSHServer(t *testing.T) (types.Host, *tunnelKnownHosts) {
	t.Helper()

	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate ed25519: %v", err)
	}
	signer, err := gossh.NewSignerFromKey(priv)
	if err != nil {
		t.Fatalf("signer: %v", err)
	}

	cfg := &gossh.ServerConfig{
		PasswordCallback: func(_ gossh.ConnMetadata, pass []byte) (*gossh.Permissions, error) {
			if string(pass) == "tunnelpw" {
				return nil, nil
			}
			return nil, errors.New("bad password")
		},
	}
	cfg.AddHostKey(signer)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen ssh: %v", err)
	}
	t.Cleanup(func() { _ = ln.Close() })

	go func() {
		for {
			nc, err := ln.Accept()
			if err != nil {
				return
			}
			go serveTunnelSSHConn(t, nc, cfg)
		}
	}()

	tcpAddr := ln.Addr().(*net.TCPAddr)
	hostPort := net.JoinHostPort("127.0.0.1", strconv.Itoa(tcpAddr.Port))
	kh := &tunnelKnownHosts{items: map[string]types.KnownHost{
		hostPort: {
			HostPort:    hostPort,
			KeyType:     signer.PublicKey().Type(),
			Fingerprint: gossh.FingerprintSHA256(signer.PublicKey()),
		},
	}}

	return types.Host{
		ID:       "tunnel-host",
		Address:  "127.0.0.1",
		Port:     tcpAddr.Port,
		Username: "ops",
		AuthType: "password",
		Password: "tunnelpw",
	}, kh
}

func serveTunnelSSHConn(_ *testing.T, nc net.Conn, cfg *gossh.ServerConfig) {
	sc, chans, reqs, err := gossh.NewServerConn(nc, cfg)
	if err != nil {
		_ = nc.Close()
		return
	}
	defer sc.Close()

	var fwdMu sync.Mutex
	fwdListeners := make(map[string]net.Listener)
	defer func() {
		fwdMu.Lock()
		for _, fl := range fwdListeners {
			_ = fl.Close()
		}
		fwdMu.Unlock()
	}()

	go func() {
		for req := range reqs {
			switch req.Type {
			case "tcpip-forward":
				var payload struct {
					Addr string
					Port uint32
				}
				if err := gossh.Unmarshal(req.Payload, &payload); err != nil {
					if req.WantReply {
						_ = req.Reply(false, nil)
					}
					continue
				}
				listenAddr := net.JoinHostPort(payload.Addr, strconv.Itoa(int(payload.Port)))
				fl, err := net.Listen("tcp", listenAddr)
				if err != nil {
					if req.WantReply {
						_ = req.Reply(false, nil)
					}
					continue
				}
				boundPort := uint32(fl.Addr().(*net.TCPAddr).Port)
				key := net.JoinHostPort(payload.Addr, strconv.Itoa(int(boundPort)))
				fwdMu.Lock()
				fwdListeners[key] = fl
				fwdMu.Unlock()

				if req.WantReply {
					var reply [4]byte
					binary.BigEndian.PutUint32(reply[:], boundPort)
					_ = req.Reply(true, reply[:])
				}

				go func(listener net.Listener, bindAddr string, port uint32) {
					for {
						c, err := listener.Accept()
						if err != nil {
							return
						}
						go func(rc net.Conn) {
							defer rc.Close()
							origin := rc.RemoteAddr().(*net.TCPAddr)
							openPayload := struct {
								DestAddr   string
								DestPort   uint32
								OriginAddr string
								OriginPort uint32
							}{
								DestAddr:   bindAddr,
								DestPort:   port,
								OriginAddr: origin.IP.String(),
								OriginPort: uint32(origin.Port),
							}
							ch, chReqs, err := sc.OpenChannel("forwarded-tcpip", gossh.Marshal(openPayload))
							if err != nil {
								return
							}
							defer ch.Close()
							go gossh.DiscardRequests(chReqs)
							copyBiDir(ch, rc)
						}(c)
					}
				}(fl, payload.Addr, boundPort)

			case "cancel-tcpip-forward":
				var payload struct {
					Addr string
					Port uint32
				}
				if err := gossh.Unmarshal(req.Payload, &payload); err == nil {
					key := net.JoinHostPort(payload.Addr, strconv.Itoa(int(payload.Port)))
					fwdMu.Lock()
					if fl, ok := fwdListeners[key]; ok {
						_ = fl.Close()
						delete(fwdListeners, key)
					}
					fwdMu.Unlock()
				}
				if req.WantReply {
					_ = req.Reply(true, nil)
				}

			case "keepalive@openssh.com":
				if req.WantReply {
					_ = req.Reply(true, nil)
				}

			default:
				if req.WantReply {
					_ = req.Reply(false, nil)
				}
			}
		}
	}()

	for newChan := range chans {
		if newChan.ChannelType() != "direct-tcpip" {
			_ = newChan.Reject(gossh.UnknownChannelType, "unknown")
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
		rc, err := net.DialTimeout("tcp", target, 5*time.Second)
		if err != nil {
			_ = newChan.Reject(gossh.ConnectionFailed, err.Error())
			continue
		}
		ch, chReqs, err := newChan.Accept()
		if err != nil {
			_ = rc.Close()
			continue
		}
		go gossh.DiscardRequests(chReqs)
		go func() {
			defer ch.Close()
			defer rc.Close()
			copyBiDir(ch, rc)
		}()
	}
}

func copyBiDir(ch gossh.Channel, c net.Conn) {
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		_, _ = io.Copy(ch, c)
		_ = ch.CloseWrite()
	}()
	go func() {
		defer wg.Done()
		_, _ = io.Copy(c, ch)
	}()
	wg.Wait()
}

func TestLocalRemoteAndSOCKS5Tunnels(t *testing.T) {
	echoIP, echoPort := startEchoServer(t, "tcp4", "127.0.0.1:0")
	host, kh := startTunnelSSHServer(t)

	lookup := func(id string) (types.Host, bool) {
		if id == host.ID {
			return host, true
		}
		return types.Host{}, false
	}

	sshMgr := ssh.NewManager(lookup, nil, kh, nil)
	defer sshMgr.CloseAll()

	var statusMu sync.Mutex
	var statuses []types.PortForwardStatus
	tunMgr := NewManager(sshMgr, lookup, func(st types.PortForwardStatus) {
		statusMu.Lock()
		statuses = append(statuses, st)
		statusMu.Unlock()
	})
	defer tunMgr.StopAll()

	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()

	// 1. Local (-L) forward
	localPF := types.PortForward{
		ID:            "pf-local",
		Name:          "Local Echo",
		Type:          "local",
		HostID:        host.ID,
		BindAddress:   "127.0.0.1",
		BindPort:      0,
		TargetAddress: echoIP,
		TargetPort:    echoPort,
	}
	if err := tunMgr.Start(ctx, localPF); err != nil {
		t.Fatalf("start local forward: %v", err)
	}
	localBound, ok := tunMgr.BoundAddr("pf-local")
	if !ok {
		t.Fatal("missing bound addr for pf-local")
	}

	conn, err := net.DialTimeout("tcp", localBound, 3*time.Second)
	if err != nil {
		t.Fatalf("dial local forward %s: %v", localBound, err)
	}
	_, _ = io.WriteString(conn, "hello-local\n")
	resp, err := bufio.NewReader(conn).ReadString('\n')
	_ = conn.Close()
	if err != nil || resp != "ECHO:hello-local\n" {
		t.Fatalf("unexpected local forward echo: %q (err=%v)", resp, err)
	}

	// 2. Remote (-R) forward
	remotePF := types.PortForward{
		ID:            "pf-remote",
		Name:          "Remote Echo",
		Type:          "remote",
		HostID:        host.ID,
		BindAddress:   "127.0.0.1",
		BindPort:      0,
		TargetAddress: echoIP,
		TargetPort:    echoPort,
	}
	if err := tunMgr.Start(ctx, remotePF); err != nil {
		t.Fatalf("start remote forward: %v", err)
	}
	remoteBound, ok := tunMgr.BoundAddr("pf-remote")
	if !ok {
		t.Fatal("missing bound addr for pf-remote")
	}
	rConn, err := net.DialTimeout("tcp", remoteBound, 3*time.Second)
	if err != nil {
		t.Fatalf("dial remote forward %s: %v", remoteBound, err)
	}
	_, _ = io.WriteString(rConn, "hello-remote\n")
	rResp, err := bufio.NewReader(rConn).ReadString('\n')
	_ = rConn.Close()
	if err != nil || rResp != "ECHO:hello-remote\n" {
		t.Fatalf("unexpected remote forward echo: %q (err=%v)", rResp, err)
	}

	// 3. Dynamic SOCKS5 (-D) forward
	dynPF := types.PortForward{
		ID:          "pf-socks",
		Name:        "SOCKS5",
		Type:        "dynamic",
		HostID:      host.ID,
		BindAddress: "127.0.0.1",
		BindPort:    0,
	}
	if err := tunMgr.Start(ctx, dynPF); err != nil {
		t.Fatalf("start dynamic forward: %v", err)
	}
	socksAddr, ok := tunMgr.BoundAddr("pf-socks")
	if !ok {
		t.Fatal("missing bound addr for pf-socks")
	}

	// 3a. SOCKS5 IPv4 CONNECT
	verifySOCKS5Connect(t, socksAddr, 0x01, net.ParseIP("127.0.0.1").To4(), echoPort, "socks-ipv4\n")
	// 3b. SOCKS5 Domain CONNECT
	verifySOCKS5Connect(t, socksAddr, 0x03, append([]byte{byte(len("127.0.0.1"))}, []byte("127.0.0.1")...), echoPort, "socks-domain\n")
	// 3c. SOCKS5 IPv6 CONNECT (if ::1 is available on test machine)
	if ln6, err6 := net.Listen("tcp6", "[::1]:0"); err6 == nil {
		port6 := ln6.Addr().(*net.TCPAddr).Port
		_ = ln6.Close()
		_, echo6Port := startEchoServer(t, "tcp6", "[::1]:"+strconv.Itoa(port6))
		verifySOCKS5Connect(t, socksAddr, 0x04, net.ParseIP("::1").To16(), echo6Port, "socks-ipv6\n")
	}

	// 3d. SOCKS5 rejects unsupported auth method
	badAuthConn, err := net.DialTimeout("tcp", socksAddr, 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = badAuthConn.Write([]byte{0x05, 0x01, 0x02})
	var authResp [2]byte
	if _, err := io.ReadFull(badAuthConn, authResp[:]); err != nil {
		t.Fatal(err)
	}
	_ = badAuthConn.Close()
	if authResp != [2]byte{0x05, 0xFF} {
		t.Fatalf("expected SOCKS5 auth reject [0x05 0xFF], got %v", authResp)
	}

	// 3e. SOCKS5 rejects BIND command (0x02) with REP 0x07
	badCmdConn, err := net.DialTimeout("tcp", socksAddr, 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = badCmdConn.Write([]byte{0x05, 0x01, 0x00})
	if _, err := io.ReadFull(badCmdConn, authResp[:]); err != nil {
		t.Fatal(err)
	}
	req := []byte{0x05, 0x02, 0x00, 0x01, 127, 0, 0, 1, 0, 80}
	_, _ = badCmdConn.Write(req)
	var cmdResp [10]byte
	if _, err := io.ReadFull(badCmdConn, cmdResp[:]); err != nil {
		t.Fatal(err)
	}
	_ = badCmdConn.Close()
	if cmdResp[1] != 0x07 {
		t.Fatalf("expected REP 0x07 command not supported, got 0x%02x", cmdResp[1])
	}

	// Verify Statuses & Stop / StopAll
	all := tunMgr.Statuses()
	if len(all) != 3 {
		t.Fatalf("expected 3 statuses, got %d", len(all))
	}
	for _, st := range all {
		if !st.Active {
			t.Fatalf("expected tunnel %s to be active: %+v", st.ID, st)
		}
	}

	if err := tunMgr.Stop("pf-local"); err != nil {
		t.Fatalf("Stop pf-local failed: %v", err)
	}
	if _, dialErr := net.DialTimeout("tcp", localBound, 300*time.Millisecond); dialErr == nil {
		t.Fatal("expected stopped local listener to reject connections")
	}

	tunMgr.StopAll()
	for _, st := range tunMgr.Statuses() {
		if st.Active {
			t.Fatalf("expected all tunnels stopped after StopAll, got %+v", st)
		}
	}

	statusMu.Lock()
	sawActive := false
	for _, s := range statuses {
		if s.ID == "pf-local" && s.Active {
			sawActive = true
		}
	}
	statusMu.Unlock()
	if !sawActive {
		t.Fatal("expected StatusEmitter to receive active status update")
	}
}

func verifySOCKS5Connect(t *testing.T, socksAddr string, atyp byte, addrPayload []byte, targetPort int, msg string) {
	t.Helper()
	conn, err := net.DialTimeout("tcp", socksAddr, 3*time.Second)
	if err != nil {
		t.Fatalf("dial socks5 %s: %v", socksAddr, err)
	}
	defer conn.Close()

	_, _ = conn.Write([]byte{0x05, 0x01, 0x00})
	var greet [2]byte
	if _, err := io.ReadFull(conn, greet[:]); err != nil {
		t.Fatalf("read socks5 greeting: %v", err)
	}
	if greet != [2]byte{0x05, 0x00} {
		t.Fatalf("unexpected socks5 greeting reply: %v", greet)
	}

	req := make([]byte, 0, 6+len(addrPayload))
	req = append(req, 0x05, 0x01, 0x00, atyp)
	req = append(req, addrPayload...)
	var portBuf [2]byte
	binary.BigEndian.PutUint16(portBuf[:], uint16(targetPort))
	req = append(req, portBuf[:]...)
	_, _ = conn.Write(req)

	var rep [10]byte
	if _, err := io.ReadFull(conn, rep[:]); err != nil {
		t.Fatalf("read socks5 connect reply: %v", err)
	}
	if rep[0] != 0x05 || rep[1] != 0x00 {
		t.Fatalf("expected socks5 connect success, got %v", rep)
	}

	_, _ = io.WriteString(conn, msg)
	got, err := bufio.NewReader(conn).ReadString('\n')
	if err != nil || !strings.EqualFold(got, "ECHO:"+msg) && got != "ECHO:"+msg {
		t.Fatalf("unexpected socks5 echoed reply: %q (err=%v)", got, err)
	}
}
