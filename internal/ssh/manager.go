package ssh

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	gossh "golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/agent"

	"termgod/internal/types"
)

// HostLookup resolves a host record by its ID.
type HostLookup func(id string) (types.Host, bool)

// KeyLookup resolves an SSH key record by its ID.
type KeyLookup func(id string) (types.SSHKey, bool)

// KnownHostStore stores and retrieves trusted SSH host key fingerprints.
type KnownHostStore interface {
	GetKnownHost(hostPort string) (types.KnownHost, bool)
	SaveKnownHost(kh types.KnownHost) (types.KnownHost, error)
}

// HostKeyPromptEmitter notifies the caller/UI when TOFU host key verification
// requires an interactive decision.
type HostKeyPromptEmitter func(challenge types.HostKeyChallenge)

type challengeDecision struct {
	accept   bool
	remember bool
}

type pendingChallenge struct {
	respCh chan challengeDecision
	doneCh chan error
}

type managedClient struct {
	client *gossh.Client
	done   chan struct{}
}

// Manager manages SSH client connections, jump host chains, TOFU host key
// verification, keep-alives, and interactive terminal sessions.
type Manager struct {
	hostLookup HostLookup
	keyLookup  KeyLookup
	knownHosts KnownHostStore
	onPrompt   HostKeyPromptEmitter

	mu             sync.Mutex
	clients        map[string]*managedClient // cached per hostID for SFTP/tunnels
	dialLocks      map[string]*sync.Mutex    // serializes GetOrDialClient per hostID
	activeClients  map[*gossh.Client]chan struct{}
	activeSessions map[*TerminalSession]struct{}
	challenges     map[string]*pendingChallenge

	monitorMu      sync.Mutex
	monitorSamples map[string]monitorSample
}

// NewManager constructs an SSH connection manager with the provided lookup and
// host-key verification callbacks.
func NewManager(
	hostLookup HostLookup,
	keyLookup KeyLookup,
	knownHosts KnownHostStore,
	onPrompt HostKeyPromptEmitter,
) *Manager {
	return &Manager{
		hostLookup:     hostLookup,
		keyLookup:      keyLookup,
		knownHosts:     knownHosts,
		onPrompt:       onPrompt,
		clients:        make(map[string]*managedClient),
		dialLocks:      make(map[string]*sync.Mutex),
		activeClients:  make(map[*gossh.Client]chan struct{}),
		activeSessions: make(map[*TerminalSession]struct{}),
		challenges:     make(map[string]*pendingChallenge),
		monitorSamples: make(map[string]monitorSample),
	}
}

// DialClient opens a new authenticated SSH client connection to host, resolving
// any multi-hop JumpHostID chain with cycle detection and TOFU verification.
// Closing the returned client automatically closes any intermediate jump clients.
func (m *Manager) DialClient(ctx context.Context, host types.Host) (*gossh.Client, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	hops, err := m.resolveHopChain(host)
	if err != nil {
		return nil, err
	}

	var jumpClients []*gossh.Client
	closeJumps := func() {
		for i := len(jumpClients) - 1; i >= 0; i-- {
			_ = jumpClients[i].Close()
		}
	}

	var prevClient *gossh.Client
	for i := len(hops) - 1; i >= 0; i-- {
		hop := hops[i]
		isFinal := i == 0

		var teardown []io.Closer
		if isFinal && len(jumpClients) > 0 {
			for j := len(jumpClients) - 1; j >= 0; j-- {
				teardown = append(teardown, jumpClients[j])
			}
		}

		client, err := m.dialSingleHop(ctx, hop, prevClient, teardown)
		if err != nil {
			closeJumps()
			return nil, err
		}

		if !isFinal {
			jumpClients = append(jumpClients, client)
			prevClient = client
		} else {
			return client, nil
		}
	}

	return nil, errors.New("ssh: empty hop chain")
}

// resolveHopChain returns hops ordered [target, jump1, jump2, ...] while
// detecting cycles in JumpHostID references.
func (m *Manager) resolveHopChain(target types.Host) ([]types.Host, error) {
	hops := []types.Host{target}
	visited := make(map[string]bool)
	if target.ID != "" {
		visited[target.ID] = true
	}

	curr := target
	for curr.JumpHostID != "" {
		jumpID := curr.JumpHostID
		if visited[jumpID] {
			return nil, fmt.Errorf("ssh: jump host cycle detected involving %q", jumpID)
		}
		if m.hostLookup == nil {
			return nil, fmt.Errorf("ssh: jump host %q requested but host lookup is nil", jumpID)
		}
		jumpHost, ok := m.hostLookup(jumpID)
		if !ok {
			return nil, fmt.Errorf("ssh: jump host %q not found", jumpID)
		}
		if jumpHost.ID == "" {
			jumpHost.ID = jumpID
		}
		visited[jumpID] = true
		hops = append(hops, jumpHost)
		curr = jumpHost
	}

	return hops, nil
}

func (m *Manager) dialSingleHop(
	ctx context.Context,
	host types.Host,
	via *gossh.Client,
	teardownClosers []io.Closer,
) (*gossh.Client, error) {
	port := host.Port
	if port <= 0 {
		port = 22
	}
	hostPort := net.JoinHostPort(host.Address, strconv.Itoa(port))

	authMethods, authClosers, err := m.buildAuthMethods(host)
	if err != nil {
		return nil, err
	}

	var extraClosers []io.Closer
	extraClosers = append(extraClosers, authClosers...)
	extraClosers = append(extraClosers, teardownClosers...)
	closeExtras := func() {
		for _, c := range extraClosers {
			_ = c.Close()
		}
	}

	cfg := &gossh.ClientConfig{
		User:            host.Username,
		Auth:            authMethods,
		HostKeyCallback: m.makeHostKeyCallback(ctx, hostPort),
	}

	rawConn, err := dialTransport(ctx, hostPort, via)
	if err != nil {
		closeExtras()
		return nil, fmt.Errorf("ssh: dial %s: %w", hostPort, err)
	}

	wrappedConn := newTeardownNetConn(rawConn, closeExtras)

	// Cancel handshake immediately if ctx is cancelled (e.g. while waiting on TOFU prompt).
	handshakeDone := make(chan struct{})
	go func() {
		select {
		case <-ctx.Done():
			_ = wrappedConn.Close()
		case <-handshakeDone:
		}
	}()

	sshConn, chans, reqs, err := gossh.NewClientConn(wrappedConn, hostPort, cfg)
	close(handshakeDone)
	if err != nil {
		_ = wrappedConn.Close()
		return nil, err
	}

	client := gossh.NewClient(sshConn, chans, reqs)
	done := make(chan struct{})

	m.mu.Lock()
	m.activeClients[client] = done
	m.mu.Unlock()

	go func() {
		_ = client.Wait()
		close(done)
		// Ensure extras (such as jump clients) are closed even on server-side disconnect.
		wrappedConn.runOnClose()
		m.mu.Lock()
		delete(m.activeClients, client)
		m.mu.Unlock()
	}()

	if host.KeepAliveSec > 0 {
		startKeepAlive(client, time.Duration(host.KeepAliveSec)*time.Second, done)
	}

	return client, nil
}

func dialTransport(ctx context.Context, addr string, via *gossh.Client) (net.Conn, error) {
	dialCtx := ctx
	var cancel context.CancelFunc
	if _, hasDeadline := ctx.Deadline(); !hasDeadline {
		dialCtx, cancel = context.WithTimeout(ctx, 15*time.Second)
		defer cancel()
	}

	if via != nil {
		return via.DialContext(dialCtx, "tcp", addr)
	}
	var d net.Dialer
	return d.DialContext(dialCtx, "tcp", addr)
}

func (m *Manager) buildAuthMethods(host types.Host) ([]gossh.AuthMethod, []io.Closer, error) {
	var methods []gossh.AuthMethod
	var closers []io.Closer

	if host.KeyID != "" || host.AuthType == "key" {
		if host.KeyID == "" {
			return nil, nil, errors.New("ssh: key auth selected but no keyId provided")
		}
		if m.keyLookup == nil {
			return nil, nil, fmt.Errorf("ssh: key %q requested but key lookup is nil", host.KeyID)
		}
		key, ok := m.keyLookup(host.KeyID)
		if !ok {
			return nil, nil, fmt.Errorf("ssh: key %q not found", host.KeyID)
		}
		signer, err := parsePrivateKey(key.PrivateKey, key.Passphrase)
		if err != nil {
			return nil, nil, fmt.Errorf("ssh: parse private key %q: %w", host.KeyID, err)
		}
		methods = append(methods, gossh.PublicKeys(signer))
	}

	if host.AuthType == "agent" {
		sock := os.Getenv("SSH_AUTH_SOCK")
		if sock == "" {
			return nil, nil, errors.New("ssh: agent auth selected but SSH_AUTH_SOCK is not set")
		}
		conn, err := net.Dial("unix", sock)
		if err != nil {
			return nil, nil, fmt.Errorf("ssh: connect ssh-agent: %w", err)
		}
		closers = append(closers, conn)
		ag := agent.NewClient(conn)
		methods = append(methods, gossh.PublicKeysCallback(ag.Signers))
	}

	if host.Password != "" || host.AuthType == "password" {
		pw := host.Password
		methods = append(methods,
			gossh.Password(pw),
			gossh.KeyboardInteractive(func(_, _ string, questions []string, _ []bool) ([]string, error) {
				answers := make([]string, len(questions))
				for i := range questions {
					answers[i] = pw
				}
				return answers, nil
			}),
		)
	}

	if len(methods) == 0 {
		if sock := os.Getenv("SSH_AUTH_SOCK"); sock != "" {
			if conn, err := net.Dial("unix", sock); err == nil {
				closers = append(closers, conn)
				ag := agent.NewClient(conn)
				methods = append(methods, gossh.PublicKeysCallback(ag.Signers))
			}
		}
	}

	if len(methods) == 0 {
		return nil, closers, errors.New("ssh: no authentication method configured")
	}

	return methods, closers, nil
}

func parsePrivateKey(privateKeyPEM, passphrase string) (gossh.Signer, error) {
	pemBytes := []byte(privateKeyPEM)
	if passphrase != "" {
		signer, err := gossh.ParsePrivateKeyWithPassphrase(pemBytes, []byte(passphrase))
		if err == nil {
			return signer, nil
		}
		// Fallback for keys saved with a passphrase field when the PEM block itself is unencrypted.
		if unencSigner, unencErr := gossh.ParsePrivateKey(pemBytes); unencErr == nil {
			return unencSigner, nil
		}
		return nil, err
	}
	return gossh.ParsePrivateKey(pemBytes)
}

func (m *Manager) makeHostKeyCallback(ctx context.Context, hostPort string) gossh.HostKeyCallback {
	return func(_ string, _ net.Addr, key gossh.PublicKey) error {
		fp := gossh.FingerprintSHA256(key)
		keyType := key.Type()

		status := "unknown"
		var existing types.KnownHost
		if m.knownHosts != nil {
			var found bool
			existing, found = m.knownHosts.GetKnownHost(hostPort)
			if found {
				if existing.Fingerprint == fp {
					return nil
				}
				status = "mismatch"
			}
		}

		if m.onPrompt == nil {
			return fmt.Errorf("ssh: untrusted host key for %s (%s): %s", hostPort, status, fp)
		}

		challengeID := uuid.NewString()
		entry := &pendingChallenge{
			respCh: make(chan challengeDecision, 1),
			doneCh: make(chan error, 1),
		}

		m.mu.Lock()
		m.challenges[challengeID] = entry
		m.mu.Unlock()

		defer func() {
			m.mu.Lock()
			delete(m.challenges, challengeID)
			m.mu.Unlock()
		}()

		m.onPrompt(types.HostKeyChallenge{
			ChallengeID:         challengeID,
			HostPort:            hostPort,
			KeyType:             keyType,
			Fingerprint:         fp,
			Status:              status,
			PreviousFingerprint: existing.Fingerprint,
		})

		timer := time.NewTimer(60 * time.Second)
		defer timer.Stop()

		select {
		case decision := <-entry.respCh:
			if !decision.accept {
				entry.doneCh <- nil
				return fmt.Errorf("ssh: host key rejected for %s", hostPort)
			}
			if decision.remember && m.knownHosts != nil {
				kh := types.KnownHost{
					ID:          existing.ID,
					HostPort:    hostPort,
					KeyType:     keyType,
					Fingerprint: fp,
					AddedAt:     time.Now().UTC().Format(time.RFC3339),
				}
				if kh.ID == "" {
					kh.ID = uuid.NewString()
				}
				if _, err := m.knownHosts.SaveKnownHost(kh); err != nil {
					entry.doneCh <- err
					return fmt.Errorf("ssh: save known host %s: %w", hostPort, err)
				}
			}
			entry.doneCh <- nil
			return nil
		case <-timer.C:
			err := fmt.Errorf("ssh: host key verification timed out for %s", hostPort)
			entry.doneCh <- err
			return err
		case <-ctx.Done():
			err := fmt.Errorf("ssh: host key verification cancelled for %s: %w", hostPort, ctx.Err())
			entry.doneCh <- err
			return err
		}
	}
}

// RespondHostKeyChallenge resolves a pending TOFU host key verification prompt.
// When accept is true, the host key is saved to KnownHostStore before returning.
func (m *Manager) RespondHostKeyChallenge(challengeId string, accept bool) error {
	return m.RespondHostKeyChallengeWithRemember(challengeId, accept, accept)
}

// RespondHostKeyChallengeWithRemember resolves a pending TOFU host key prompt
// with explicit control over whether an accepted key is persisted to KnownHostStore.
func (m *Manager) RespondHostKeyChallengeWithRemember(challengeId string, accept, remember bool) error {
	m.mu.Lock()
	entry, ok := m.challenges[challengeId]
	if ok {
		delete(m.challenges, challengeId)
	}
	m.mu.Unlock()

	if !ok {
		return fmt.Errorf("ssh: host key challenge %q not found or expired", challengeId)
	}

	select {
	case entry.respCh <- challengeDecision{accept: accept, remember: remember}:
	default:
		return fmt.Errorf("ssh: host key challenge %q already answered", challengeId)
	}

	// Wait until HostKeyCallback finishes persisting to KnownHostStore so UI
	// refresh calls immediately after RespondHostKeyChallenge see the saved entry.
	select {
	case err := <-entry.doneCh:
		return err
	case <-time.After(10 * time.Second):
		return nil
	}
}

// GetOrDialClient returns a cached, healthy SSH client for host.ID or dials a
// new connection if none exists or the previous connection has died.
func (m *Manager) GetOrDialClient(ctx context.Context, host types.Host) (*gossh.Client, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if host.ID == "" {
		return m.DialClient(ctx, host)
	}

	dialMu := m.getHostDialLock(host.ID)
	dialMu.Lock()
	defer dialMu.Unlock()

	m.mu.Lock()
	cached := m.clients[host.ID]
	m.mu.Unlock()

	if cached != nil {
		if isClientAlive(cached) {
			return cached.client, nil
		}
		_ = cached.client.Close()
		m.mu.Lock()
		if m.clients[host.ID] == cached {
			delete(m.clients, host.ID)
		}
		m.mu.Unlock()
	}

	client, err := m.DialClient(ctx, host)
	if err != nil {
		return nil, err
	}

	m.mu.Lock()
	done, hasDone := m.activeClients[client]
	if !hasDone {
		done = make(chan struct{})
		close(done)
	}
	mc := &managedClient{client: client, done: done}
	m.clients[host.ID] = mc
	m.mu.Unlock()

	if hasDone {
		go func() {
			<-done
			m.mu.Lock()
			if m.clients[host.ID] == mc {
				delete(m.clients, host.ID)
			}
			m.mu.Unlock()
		}()
	}

	return client, nil
}

func (m *Manager) getHostDialLock(hostID string) *sync.Mutex {
	m.mu.Lock()
	defer m.mu.Unlock()
	mu, ok := m.dialLocks[hostID]
	if !ok {
		mu = &sync.Mutex{}
		m.dialLocks[hostID] = mu
	}
	return mu
}

func isClientAlive(mc *managedClient) bool {
	select {
	case <-mc.done:
		return false
	default:
	}

	aliveCh := make(chan bool, 1)
	go func() {
		_, _, err := mc.client.SendRequest("keepalive@openssh.com", true, nil)
		aliveCh <- (err == nil)
	}()

	select {
	case ok := <-aliveCh:
		return ok
	case <-mc.done:
		return false
	case <-time.After(3 * time.Second):
		return false
	}
}

func startKeepAlive(client *gossh.Client, interval time.Duration, done <-chan struct{}) {
	if interval <= 0 {
		return
	}
	probeTimeout := interval
	if probeTimeout < 10*time.Second {
		probeTimeout = 10 * time.Second
	}

	ticker := time.NewTicker(interval)
	go func() {
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				errCh := make(chan error, 1)
				go func() {
					_, _, err := client.SendRequest("keepalive@openssh.com", true, nil)
					errCh <- err
				}()
				select {
				case err := <-errCh:
					if err != nil {
						_ = client.Close()
						return
					}
				case <-done:
					return
				case <-time.After(probeTimeout):
					_ = client.Close()
					return
				}
			}
		}
	}()
}

// OpenTerminal connects to host, requests an xterm-256color PTY, starts a shell,
// optionally sends host.StartupCommand, and returns a streamable TerminalSession.
func (m *Manager) OpenTerminal(ctx context.Context, host types.Host, cols, rows int) (*TerminalSession, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if cols <= 0 {
		cols = 80
	}
	if rows <= 0 {
		rows = 24
	}

	client, err := m.DialClient(ctx, host)
	if err != nil {
		return nil, err
	}

	sess, err := client.NewSession()
	if err != nil {
		_ = client.Close()
		return nil, fmt.Errorf("ssh: new session: %w", err)
	}

	stdin, err := sess.StdinPipe()
	if err != nil {
		_ = sess.Close()
		_ = client.Close()
		return nil, fmt.Errorf("ssh: stdin pipe: %w", err)
	}

	stdout, err := sess.StdoutPipe()
	if err != nil {
		_ = sess.Close()
		_ = client.Close()
		return nil, fmt.Errorf("ssh: stdout pipe: %w", err)
	}
	stderr, err := sess.StderrPipe()
	if err != nil {
		_ = sess.Close()
		_ = client.Close()
		return nil, fmt.Errorf("ssh: stderr pipe: %w", err)
	}

	pr, pw := io.Pipe()

	modes := gossh.TerminalModes{
		gossh.ECHO:          1,
		gossh.TTY_OP_ISPEED: 14400,
		gossh.TTY_OP_OSPEED: 14400,
	}
	if err := sess.RequestPty("xterm-256color", rows, cols, modes); err != nil {
		_ = pw.Close()
		_ = pr.Close()
		_ = sess.Close()
		_ = client.Close()
		return nil, fmt.Errorf("ssh: request pty: %w", err)
	}

	if err := sess.Shell(); err != nil {
		_ = pw.Close()
		_ = pr.Close()
		_ = sess.Close()
		_ = client.Close()
		return nil, fmt.Errorf("ssh: start shell: %w", err)
	}

	var copyWG sync.WaitGroup
	copyWG.Add(2)
	go func() {
		defer copyWG.Done()
		_, _ = io.Copy(pw, stdout)
	}()
	go func() {
		defer copyWG.Done()
		_, _ = io.Copy(pw, stderr)
	}()
	go func() {
		copyWG.Wait()
		_ = pw.Close()
	}()

	ts := &TerminalSession{
		mgr:     m,
		client:  client,
		session: sess,
		stdin:   stdin,
		pr:      pr,
		pw:      pw,
		done:    make(chan struct{}),
	}

	m.mu.Lock()
	m.activeSessions[ts] = struct{}{}
	m.mu.Unlock()

	go ts.waitLoop()

	if strings.TrimSpace(host.StartupCommand) != "" {
		cmd := host.StartupCommand
		if !strings.HasSuffix(cmd, "\n") && !strings.HasSuffix(cmd, "\r") {
			cmd += "\n"
		}
		if _, err := stdin.Write([]byte(cmd)); err != nil {
			_ = ts.Close()
			return nil, fmt.Errorf("ssh: write startup command: %w", err)
		}
	}

	return ts, nil
}

// QuickConnect opens a one-off password-authenticated terminal session without
// requiring a saved host entry.
func (m *Manager) QuickConnect(
	ctx context.Context,
	address string,
	port int,
	username, password string,
	cols, rows int,
) (*TerminalSession, error) {
	if port <= 0 {
		port = 22
	}
	host := types.Host{
		Address:  address,
		Port:     port,
		Username: username,
		AuthType: "password",
		Password: password,
	}
	return m.OpenTerminal(ctx, host, cols, rows)
}

// CloseAll closes every pending challenge, active terminal session, and SSH client.
func (m *Manager) CloseAll() {
	m.mu.Lock()
	challenges := make([]*pendingChallenge, 0, len(m.challenges))
	for id, entry := range m.challenges {
		challenges = append(challenges, entry)
		delete(m.challenges, id)
	}

	sessions := make([]*TerminalSession, 0, len(m.activeSessions))
	for s := range m.activeSessions {
		sessions = append(sessions, s)
	}

	clients := make([]*gossh.Client, 0, len(m.activeClients))
	for c := range m.activeClients {
		clients = append(clients, c)
	}
	m.clients = make(map[string]*managedClient)
	m.mu.Unlock()

	for _, entry := range challenges {
		select {
		case entry.respCh <- challengeDecision{accept: false}:
		default:
		}
	}
	for _, s := range sessions {
		_ = s.Close()
	}
	for _, c := range clients {
		_ = c.Close()
	}
}

// TerminalSession wraps an interactive SSH shell session and implements ws.StreamSession.
type TerminalSession struct {
	mgr     *Manager
	client  *gossh.Client
	session *gossh.Session
	stdin   io.WriteCloser
	pr      *io.PipeReader
	pw      *io.PipeWriter

	closeOnce sync.Once
	closed    atomic.Bool

	done     chan struct{}
	waitCode int
	waitErr  error
}

func (ts *TerminalSession) waitLoop() {
	err := ts.session.Wait()

	code := 0
	var retErr error
	if err != nil {
		var exitErr *gossh.ExitError
		var missingErr *gossh.ExitMissingError
		switch {
		case errors.As(err, &exitErr):
			code = exitErr.ExitStatus()
		case errors.As(err, &missingErr):
			code = 0
		default:
			code = -1
			retErr = err
		}
	}

	ts.waitCode = code
	ts.waitErr = retErr
	close(ts.done)

	if ts.mgr != nil {
		ts.mgr.mu.Lock()
		delete(ts.mgr.activeSessions, ts)
		ts.mgr.mu.Unlock()
	}
}

// Read reads combined stdout/stderr terminal output.
func (ts *TerminalSession) Read(p []byte) (int, error) {
	return ts.pr.Read(p)
}

// Write sends raw input bytes to remote stdin.
func (ts *TerminalSession) Write(p []byte) (int, error) {
	if ts.closed.Load() {
		return 0, errors.New("ssh: terminal session closed")
	}
	return ts.stdin.Write(p)
}

// Resize updates the remote PTY window dimensions.
func (ts *TerminalSession) Resize(cols, rows int) error {
	if ts.closed.Load() {
		return errors.New("ssh: terminal session closed")
	}
	if cols <= 0 || rows <= 0 {
		return fmt.Errorf("ssh: invalid terminal size %dx%d", cols, rows)
	}
	return ts.session.WindowChange(rows, cols)
}

// Wait blocks until the remote shell exits and returns its exit code.
func (ts *TerminalSession) Wait() (int, error) {
	<-ts.done
	return ts.waitCode, ts.waitErr
}

// Close closes the terminal session, its pipes, and its underlying SSH connection.
func (ts *TerminalSession) Close() error {
	ts.closeOnce.Do(func() {
		ts.closed.Store(true)
		_ = ts.stdin.Close()
		_ = ts.session.Close()
		_ = ts.pw.Close()
		_ = ts.pr.Close()
		_ = ts.client.Close()

		if ts.mgr != nil {
			ts.mgr.mu.Lock()
			delete(ts.mgr.activeSessions, ts)
			ts.mgr.mu.Unlock()
		}
	})
	return nil
}

type teardownNetConn struct {
	net.Conn
	once    sync.Once
	onClose func()
}

func newTeardownNetConn(conn net.Conn, onClose func()) *teardownNetConn {
	return &teardownNetConn{Conn: conn, onClose: onClose}
}

func (c *teardownNetConn) runOnClose() {
	c.once.Do(func() {
		if c.onClose != nil {
			c.onClose()
		}
	})
}

func (c *teardownNetConn) Close() error {
	err := c.Conn.Close()
	c.runOnClose()
	return err
}
