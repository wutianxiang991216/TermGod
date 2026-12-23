package tunnel

import (
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"sort"
	"strconv"
	"sync"
	"sync/atomic"
	"time"

	gossh "golang.org/x/crypto/ssh"

	"termgod/internal/ssh"
	"termgod/internal/types"
)

// StatusEmitter receives live status updates when port forwards start, stop,
// accept/close connections, or fail.
type StatusEmitter func(types.PortForwardStatus)

type activeTunnel struct {
	pf       types.PortForward
	listener net.Listener

	mu          sync.Mutex
	active      bool
	lastErr     string
	conns       map[net.Conn]struct{}
	activeCount atomic.Int32
	stopOnce    sync.Once
}

// Manager manages Local (-L), Remote (-R), and Dynamic SOCKS5 (-D) SSH tunnels.
type Manager struct {
	sshMgr     *ssh.Manager
	hostLookup ssh.HostLookup
	onStatus   StatusEmitter

	mu      sync.Mutex
	tunnels map[string]*activeTunnel
}

// NewManager constructs a tunnel manager backed by sshMgr and hostLookup.
func NewManager(sshMgr *ssh.Manager, hostLookup ssh.HostLookup, onStatus StatusEmitter) *Manager {
	return &Manager{
		sshMgr:     sshMgr,
		hostLookup: hostLookup,
		onStatus:   onStatus,
		tunnels:    make(map[string]*activeTunnel),
	}
}

// Start activates the configured port forward rule (local, remote, or dynamic SOCKS5).
func (m *Manager) Start(ctx context.Context, pf types.PortForward) error {
	if ctx == nil {
		ctx = context.Background()
	}
	if pf.ID == "" {
		return errors.New("tunnel: port forward id is required")
	}

	fail := func(err error) error {
		m.emit(types.PortForwardStatus{
			ID:     pf.ID,
			Active: false,
			Error:  err.Error(),
		})
		return err
	}

	m.mu.Lock()
	if existing, exists := m.tunnels[pf.ID]; exists && existing.isActive() {
		m.mu.Unlock()
		return fail(fmt.Errorf("tunnel: port forward %q is already active", pf.ID))
	}
	m.mu.Unlock()

	if m.sshMgr == nil {
		return fail(errors.New("tunnel: ssh manager is nil"))
	}
	if m.hostLookup == nil {
		return fail(errors.New("tunnel: host lookup is nil"))
	}

	switch pf.Type {
	case "local", "remote":
		if pf.TargetAddress == "" || pf.TargetPort <= 0 {
			return fail(fmt.Errorf("tunnel: target address and port are required for %q forward", pf.Type))
		}
	case "dynamic":
		// SOCKS5 only needs bindAddress:bindPort.
	default:
		return fail(fmt.Errorf("tunnel: unsupported forward type %q", pf.Type))
	}

	host, ok := m.hostLookup(pf.HostID)
	if !ok {
		return fail(fmt.Errorf("tunnel: host %q not found", pf.HostID))
	}
	if host.ID == "" {
		host.ID = pf.HostID
	}

	sshClient, err := m.sshMgr.GetOrDialClient(ctx, host)
	if err != nil {
		return fail(fmt.Errorf("tunnel: connect host %q: %w", pf.HostID, err))
	}

	bindAddr := pf.BindAddress
	if bindAddr == "" {
		bindAddr = "127.0.0.1"
	}
	listenAddr := net.JoinHostPort(bindAddr, strconv.Itoa(pf.BindPort))

	var ln net.Listener
	switch pf.Type {
	case "local", "dynamic":
		ln, err = net.Listen("tcp", listenAddr)
	case "remote":
		ln, err = sshClient.Listen("tcp", listenAddr)
	}
	if err != nil {
		return fail(fmt.Errorf("tunnel: listen on %s (%s): %w", listenAddr, pf.Type, err))
	}

	t := &activeTunnel{
		pf:       pf,
		listener: ln,
		active:   true,
		conns:    make(map[net.Conn]struct{}),
	}

	m.mu.Lock()
	m.tunnels[pf.ID] = t
	m.mu.Unlock()

	m.emit(t.status())
	go m.acceptLoop(t, sshClient)
	return nil
}

// BoundAddr returns the actual bound listener address (useful when BindPort was 0).
func (m *Manager) BoundAddr(id string) (string, bool) {
	m.mu.Lock()
	t, ok := m.tunnels[id]
	m.mu.Unlock()
	if !ok || t.listener == nil {
		return "", false
	}
	return t.listener.Addr().String(), true
}

// Stop stops the active port forward identified by id.
func (m *Manager) Stop(id string) error {
	m.mu.Lock()
	t, ok := m.tunnels[id]
	m.mu.Unlock()
	if !ok {
		return fmt.Errorf("tunnel: port forward %q not found", id)
	}

	m.stopTunnel(t, "")
	return nil
}

// StopAll stops all active port forwards.
func (m *Manager) StopAll() {
	m.mu.Lock()
	list := make([]*activeTunnel, 0, len(m.tunnels))
	for _, t := range m.tunnels {
		list = append(list, t)
	}
	m.mu.Unlock()

	for _, t := range list {
		m.stopTunnel(t, "")
	}
}

// Statuses returns the current status snapshot for all tracked port forwards.
func (m *Manager) Statuses() []types.PortForwardStatus {
	m.mu.Lock()
	list := make([]*activeTunnel, 0, len(m.tunnels))
	for _, t := range m.tunnels {
		list = append(list, t)
	}
	m.mu.Unlock()

	out := make([]types.PortForwardStatus, 0, len(list))
	for _, t := range list {
		out = append(out, t.status())
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].ID < out[j].ID
	})
	return out
}

func (m *Manager) acceptLoop(t *activeTunnel, sshClient *gossh.Client) {
	for {
		conn, err := t.listener.Accept()
		if err != nil {
			if t.isActive() {
				m.stopTunnel(t, err.Error())
			}
			return
		}

		t.trackConn(conn)
		t.activeCount.Add(1)
		m.emit(t.status())

		go func(c net.Conn) {
			defer func() {
				_ = c.Close()
				t.untrackConn(c)
				t.activeCount.Add(-1)
				m.emit(t.status())
			}()

			switch t.pf.Type {
			case "local":
				targetAddr := net.JoinHostPort(t.pf.TargetAddress, strconv.Itoa(t.pf.TargetPort))
				remoteConn, dialErr := sshClient.Dial("tcp", targetAddr)
				if dialErr != nil {
					return
				}
				t.trackConn(remoteConn)
				defer func() {
					_ = remoteConn.Close()
					t.untrackConn(remoteConn)
				}()
				relay(c, remoteConn)

			case "remote":
				targetAddr := net.JoinHostPort(t.pf.TargetAddress, strconv.Itoa(t.pf.TargetPort))
				localConn, dialErr := net.DialTimeout("tcp", targetAddr, 10*time.Second)
				if dialErr != nil {
					return
				}
				t.trackConn(localConn)
				defer func() {
					_ = localConn.Close()
					t.untrackConn(localConn)
				}()
				relay(c, localConn)

			case "dynamic":
				m.handleSOCKS5(t, c, sshClient)
			}
		}(conn)
	}
}

func (m *Manager) handleSOCKS5(t *activeTunnel, clientConn net.Conn, sshClient *gossh.Client) {
	_ = clientConn.SetDeadline(time.Now().Add(10 * time.Second))

	var hdr [2]byte
	if _, err := io.ReadFull(clientConn, hdr[:]); err != nil {
		return
	}
	if hdr[0] != 0x05 {
		return
	}
	nMethods := int(hdr[1])
	methods := make([]byte, nMethods)
	if _, err := io.ReadFull(clientConn, methods); err != nil {
		return
	}

	supportsNoAuth := false
	for _, method := range methods {
		if method == 0x00 {
			supportsNoAuth = true
			break
		}
	}
	if !supportsNoAuth {
		_, _ = clientConn.Write([]byte{0x05, 0xFF})
		return
	}
	if _, err := clientConn.Write([]byte{0x05, 0x00}); err != nil {
		return
	}

	var reqHdr [4]byte
	if _, err := io.ReadFull(clientConn, reqHdr[:]); err != nil {
		return
	}
	if reqHdr[0] != 0x05 {
		return
	}
	cmd := reqHdr[1]
	atyp := reqHdr[3]

	var targetHost string
	switch atyp {
	case 0x01: // IPv4
		var ip [4]byte
		if _, err := io.ReadFull(clientConn, ip[:]); err != nil {
			return
		}
		targetHost = net.IP(ip[:]).String()
	case 0x03: // Domain name
		var lenBuf [1]byte
		if _, err := io.ReadFull(clientConn, lenBuf[:]); err != nil {
			return
		}
		domain := make([]byte, int(lenBuf[0]))
		if _, err := io.ReadFull(clientConn, domain); err != nil {
			return
		}
		targetHost = string(domain)
	case 0x04: // IPv6
		var ip [16]byte
		if _, err := io.ReadFull(clientConn, ip[:]); err != nil {
			return
		}
		targetHost = net.IP(ip[:]).String()
	default:
		_, _ = clientConn.Write(socks5Reply(0x08)) // Address type not supported
		return
	}

	var portBuf [2]byte
	if _, err := io.ReadFull(clientConn, portBuf[:]); err != nil {
		return
	}
	targetPort := int(binary.BigEndian.Uint16(portBuf[:]))

	if cmd != 0x01 { // CONNECT only
		_, _ = clientConn.Write(socks5Reply(0x07)) // Command not supported
		return
	}

	_ = clientConn.SetDeadline(time.Time{})

	targetAddr := net.JoinHostPort(targetHost, strconv.Itoa(targetPort))
	remoteConn, err := sshClient.Dial("tcp", targetAddr)
	if err != nil {
		_, _ = clientConn.Write(socks5Reply(0x05)) // Connection refused
		return
	}
	t.trackConn(remoteConn)
	defer func() {
		_ = remoteConn.Close()
		t.untrackConn(remoteConn)
	}()

	if _, err := clientConn.Write(socks5Reply(0x00)); err != nil {
		return
	}
	relay(clientConn, remoteConn)
}

func socks5Reply(rep byte) []byte {
	return []byte{0x05, rep, 0x00, 0x01, 0, 0, 0, 0, 0, 0}
}

func (m *Manager) stopTunnel(t *activeTunnel, errMsg string) {
	t.stopOnce.Do(func() {
		t.mu.Lock()
		t.active = false
		if errMsg != "" {
			t.lastErr = errMsg
		}
		conns := make([]net.Conn, 0, len(t.conns))
		for c := range t.conns {
			conns = append(conns, c)
		}
		t.mu.Unlock()

		if t.listener != nil {
			_ = t.listener.Close()
		}
		for _, c := range conns {
			_ = c.Close()
		}
		m.emit(t.status())
	})
}

func (m *Manager) emit(status types.PortForwardStatus) {
	if m.onStatus != nil {
		m.onStatus(status)
	}
}

func (t *activeTunnel) isActive() bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.active
}

func (t *activeTunnel) trackConn(c net.Conn) {
	t.mu.Lock()
	t.conns[c] = struct{}{}
	t.mu.Unlock()
}

func (t *activeTunnel) untrackConn(c net.Conn) {
	t.mu.Lock()
	delete(t.conns, c)
	t.mu.Unlock()
}

func (t *activeTunnel) status() types.PortForwardStatus {
	t.mu.Lock()
	active := t.active
	errMsg := t.lastErr
	t.mu.Unlock()

	count := int(t.activeCount.Load())
	if count < 0 {
		count = 0
	}
	return types.PortForwardStatus{
		ID:          t.pf.ID,
		Active:      active,
		Connections: count,
		Error:       errMsg,
	}
}

type halfCloser interface {
	CloseWrite() error
}

func relay(a, b net.Conn) {
	var wg sync.WaitGroup
	wg.Add(2)

	copySide := func(dst, src net.Conn) {
		defer wg.Done()
		_, err := io.Copy(dst, src)
		if err == nil {
			if hc, ok := dst.(halfCloser); ok {
				_ = hc.CloseWrite()
				return
			}
		}
		_ = dst.Close()
	}

	go copySide(a, b)
	go copySide(b, a)
	wg.Wait()
}
