package ws

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"runtime"
	"sync"
	"time"

	"github.com/gorilla/websocket"

	"termgod/internal/types"
)

const preAttachBufferSize = 64 * 1024

// StreamSession represents an attachable bidirectional terminal stream.
type StreamSession interface {
	Read([]byte) (int, error)
	Write([]byte) (int, error)
	Resize(cols, rows int) error
	Close() error
	Wait() (int, error)
}

type clientControlMsg struct {
	Type string `json:"type"`
	Cols int    `json:"cols,omitempty"`
	Rows int    `json:"rows,omitempty"`
}

type serverControlMsg struct {
	Type  string `json:"type"`
	State string `json:"state,omitempty"`
	Code  *int   `json:"code,omitempty"`
}

// ringBuffer keeps up to capBytes of the most recent bytes written to it.
type ringBuffer struct {
	buf   []byte
	start int
	size  int
}

func newRingBuffer(capBytes int) *ringBuffer {
	return &ringBuffer{buf: make([]byte, capBytes)}
}

func (r *ringBuffer) Write(p []byte) {
	capBytes := len(r.buf)
	if capBytes == 0 || len(p) == 0 {
		return
	}
	if len(p) >= capBytes {
		copy(r.buf, p[len(p)-capBytes:])
		r.start = 0
		r.size = capBytes
		return
	}

	// Evict oldest bytes if appending exceeds capacity.
	if r.size+len(p) > capBytes {
		drop := r.size + len(p) - capBytes
		r.start = (r.start + drop) % capBytes
		r.size -= drop
	}

	writePos := (r.start + r.size) % capBytes
	firstPart := capBytes - writePos
	if firstPart > len(p) {
		firstPart = len(p)
	}
	copy(r.buf[writePos:], p[:firstPart])
	if firstPart < len(p) {
		copy(r.buf[0:], p[firstPart:])
	}
	r.size += len(p)
}

func (r *ringBuffer) Drain() []byte {
	if r.size == 0 {
		return nil
	}
	capBytes := len(r.buf)
	out := make([]byte, r.size)
	firstPart := capBytes - r.start
	if firstPart > r.size {
		firstPart = r.size
	}
	copy(out, r.buf[r.start:r.start+firstPart])
	if firstPart < r.size {
		copy(out[firstPart:], r.buf[:r.size-firstPart])
	}
	r.start = 0
	r.size = 0
	return out
}

type wsAttachment struct {
	conn     *websocket.Conn
	detachCh chan struct{}
	wakeCh   chan struct{}
}

type managedSession struct {
	id   string
	sess StreamSession

	mu       sync.Mutex
	ring     *ringBuffer
	attached *wsAttachment
	outData  [][]byte
	outCtrl  [][]byte
	readEOF  bool
	exited   bool
	exitCode int
	closed   bool
}

func newManagedSession(id string, sess StreamSession) *managedSession {
	ms := &managedSession{
		id:   id,
		sess: sess,
		ring: newRingBuffer(preAttachBufferSize),
	}
	go ms.readLoop()
	go ms.waitLoop()
	return ms
}

func (ms *managedSession) readLoop() {
	buf := make([]byte, 32*1024)
	for {
		n, err := ms.sess.Read(buf)
		if n > 0 {
			chunk := make([]byte, n)
			copy(chunk, buf[:n])

			ms.mu.Lock()
			if ms.attached != nil {
				ms.outData = append(ms.outData, chunk)
				ms.signalLocked()
			} else {
				ms.ring.Write(chunk)
			}
			ms.mu.Unlock()
		}
		if err != nil {
			ms.mu.Lock()
			ms.readEOF = true
			ms.signalLocked()
			ms.mu.Unlock()
			return
		}
	}
}

func (ms *managedSession) waitLoop() {
	code, err := ms.sess.Wait()
	if err != nil && code == 0 {
		code = -1
	}
	ms.mu.Lock()
	ms.exited = true
	ms.exitCode = code
	ms.signalLocked()
	ms.mu.Unlock()
}

func (ms *managedSession) signalLocked() {
	if ms.attached != nil {
		select {
		case ms.attached.wakeCh <- struct{}{}:
		default:
		}
	}
}

func (ms *managedSession) attach(conn *websocket.Conn) *wsAttachment {
	ms.mu.Lock()
	defer ms.mu.Unlock()

	if prev := ms.attached; prev != nil {
		close(prev.detachCh)
		_ = prev.conn.Close()
		ms.attached = nil
	}

	att := &wsAttachment{
		conn:     conn,
		detachCh: make(chan struct{}),
		wakeCh:   make(chan struct{}, 1),
	}
	if backlog := ms.ring.Drain(); len(backlog) > 0 {
		ms.outData = append(ms.outData, backlog)
	}
	ms.attached = att
	ms.signalLocked()
	return att
}

func (ms *managedSession) detach(att *wsAttachment) {
	ms.mu.Lock()
	if ms.attached == att {
		ms.attached = nil
		close(att.detachCh)
	}
	ms.mu.Unlock()
	_ = att.conn.Close()
}

func (ms *managedSession) enqueueCtrl(msg []byte) {
	ms.mu.Lock()
	if ms.attached != nil {
		ms.outCtrl = append(ms.outCtrl, msg)
		ms.signalLocked()
	}
	ms.mu.Unlock()
}

func (ms *managedSession) close() {
	ms.mu.Lock()
	if ms.closed {
		ms.mu.Unlock()
		return
	}
	ms.closed = true
	att := ms.attached
	ms.attached = nil
	if att != nil {
		close(att.detachCh)
	}
	ms.mu.Unlock()

	if att != nil {
		_ = att.conn.Close()
	}
	_ = ms.sess.Close()
}

// Server serves authenticated localhost WebSocket streams for active terminal sessions.
type Server struct {
	listener net.Listener
	httpSrv  *http.Server
	port     int
	token    string
	upgrader websocket.Upgrader

	mu        sync.Mutex
	sessions  map[string]*managedSession
	closed    bool
	closeOnce sync.Once
}

// NewServer binds to 127.0.0.1 on an ephemeral port, generates a 32-byte
// cryptographic random hex token, and begins serving /ws.
func NewServer() (*Server, error) {
	var rawToken [32]byte
	if _, err := rand.Read(rawToken[:]); err != nil {
		return nil, fmt.Errorf("ws: generate token: %w", err)
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("ws: listen 127.0.0.1:0: %w", err)
	}

	tcpAddr, ok := ln.Addr().(*net.TCPAddr)
	if !ok {
		_ = ln.Close()
		return nil, errors.New("ws: unexpected listener address type")
	}

	srv := &Server{
		listener: ln,
		port:     tcpAddr.Port,
		token:    hex.EncodeToString(rawToken[:]),
		sessions: make(map[string]*managedSession),
		upgrader: websocket.Upgrader{
			ReadBufferSize:  32 * 1024,
			WriteBufferSize: 32 * 1024,
			CheckOrigin: func(*http.Request) bool {
				return true
			},
		},
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/ws", srv.handleWS)
	srv.httpSrv = &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		_ = srv.httpSrv.Serve(ln)
	}()

	return srv, nil
}

// Endpoint returns the authenticated localhost WebSocket endpoint metadata.
func (s *Server) Endpoint() types.StreamEndpoint {
	return types.StreamEndpoint{
		WsURL:    fmt.Sprintf("ws://127.0.0.1:%d/ws", s.port),
		Token:    s.token,
		Platform: runtime.GOOS,
	}
}

// RegisterSession registers sess under sessionID and immediately starts reading
// its output into a 64KB pre-attach buffer so early banners are preserved.
func (s *Server) RegisterSession(sessionID string, sess StreamSession) {
	ms := newManagedSession(sessionID, sess)

	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		ms.close()
		return
	}
	prev := s.sessions[sessionID]
	s.sessions[sessionID] = ms
	s.mu.Unlock()

	if prev != nil {
		prev.close()
	}
}

// ResizeSession resizes a registered session by ID.
func (s *Server) ResizeSession(sessionID string, cols, rows int) error {
	s.mu.Lock()
	ms, ok := s.sessions[sessionID]
	s.mu.Unlock()
	if !ok {
		return fmt.Errorf("ws: session %q not found", sessionID)
	}
	return ms.sess.Resize(cols, rows)
}

// CloseSession closes and unregisters the session identified by sessionID.
func (s *Server) CloseSession(sessionID string) error {
	s.mu.Lock()
	ms, ok := s.sessions[sessionID]
	if ok {
		delete(s.sessions, sessionID)
	}
	s.mu.Unlock()

	if ok {
		ms.close()
	}
	return nil
}

// Close shuts down the WebSocket HTTP server and closes all active sessions.
func (s *Server) Close() error {
	var closeErr error
	s.closeOnce.Do(func() {
		s.mu.Lock()
		s.closed = true
		sessions := make([]*managedSession, 0, len(s.sessions))
		for id, ms := range s.sessions {
			sessions = append(sessions, ms)
			delete(s.sessions, id)
		}
		s.mu.Unlock()

		for _, ms := range sessions {
			ms.close()
		}
		closeErr = s.httpSrv.Close()
	})
	return closeErr
}

func (s *Server) handleWS(w http.ResponseWriter, r *http.Request) {
	token := r.URL.Query().Get("token")
	if subtle.ConstantTimeCompare([]byte(token), []byte(s.token)) != 1 {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	sessionID := r.URL.Query().Get("sessionId")
	if sessionID == "" {
		http.Error(w, "session not found", http.StatusNotFound)
		return
	}

	s.mu.Lock()
	ms, ok := s.sessions[sessionID]
	s.mu.Unlock()
	if !ok {
		http.Error(w, "session not found", http.StatusNotFound)
		return
	}

	conn, err := s.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}

	att := ms.attach(conn)
	defer ms.detach(att)

	writeDone := make(chan struct{})
	go s.writeLoop(ms, att, writeDone)

	for {
		msgType, payload, err := conn.ReadMessage()
		if err != nil {
			ms.detach(att)
			<-writeDone
			return
		}

		switch msgType {
		case websocket.BinaryMessage:
			if len(payload) > 0 {
				if _, writeErr := ms.sess.Write(payload); writeErr != nil {
					ms.detach(att)
					<-writeDone
					return
				}
			}
		case websocket.TextMessage:
			var msg clientControlMsg
			if jsonErr := json.Unmarshal(payload, &msg); jsonErr != nil {
				continue
			}
			switch msg.Type {
			case "resize":
				if msg.Cols > 0 && msg.Rows > 0 {
					_ = ms.sess.Resize(msg.Cols, msg.Rows)
				}
			case "ping":
				pong, _ := json.Marshal(serverControlMsg{Type: "pong"})
				ms.enqueueCtrl(pong)
			}
		}
	}
}

func (s *Server) writeLoop(ms *managedSession, att *wsAttachment, done chan<- struct{}) {
	defer close(done)

	connectedMsg, _ := json.Marshal(serverControlMsg{Type: "status", State: "connected"})
	if err := att.conn.WriteMessage(websocket.TextMessage, connectedMsg); err != nil {
		ms.detach(att)
		return
	}

	exitSent := false

	for {
		ms.mu.Lock()
		if ms.attached != att {
			ms.mu.Unlock()
			return
		}
		ctrlBatch := ms.outCtrl
		ms.outCtrl = nil
		dataBatch := ms.outData
		ms.outData = nil
		shouldExit := !exitSent && ms.readEOF && ms.exited && len(dataBatch) == 0
		exitCode := ms.exitCode
		ms.mu.Unlock()

		for _, ctrl := range ctrlBatch {
			if err := att.conn.WriteMessage(websocket.TextMessage, ctrl); err != nil {
				ms.detach(att)
				return
			}
		}

		for _, chunk := range dataBatch {
			if err := att.conn.WriteMessage(websocket.BinaryMessage, chunk); err != nil {
				ms.detach(att)
				return
			}
		}

		if shouldExit {
			code := exitCode
			exitMsg, _ := json.Marshal(serverControlMsg{Type: "exit", Code: &code})
			_ = att.conn.WriteMessage(websocket.TextMessage, exitMsg)
			exitSent = true
		}

		// Re-check before parking in case new data arrived during writes.
		ms.mu.Lock()
		hasMore := len(ms.outCtrl) > 0 || len(ms.outData) > 0 || (!exitSent && ms.readEOF && ms.exited)
		stillAttached := ms.attached == att
		ms.mu.Unlock()

		if !stillAttached {
			return
		}
		if hasMore {
			continue
		}

		select {
		case <-att.wakeCh:
		case <-att.detachCh:
			return
		}
	}
}
