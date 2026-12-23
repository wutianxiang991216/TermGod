package ws

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

type mockStreamSession struct {
	pr *io.PipeReader
	pw *io.PipeWriter

	mu      sync.Mutex
	writes  bytes.Buffer
	resizes [][2]int
	closed  bool

	waitOnce sync.Once
	doneCh   chan struct{}
	exitCode int
}

func newMockStreamSession() *mockStreamSession {
	pr, pw := io.Pipe()
	return &mockStreamSession{
		pr:     pr,
		pw:     pw,
		doneCh: make(chan struct{}),
	}
}

func (m *mockStreamSession) Read(p []byte) (int, error) {
	return m.pr.Read(p)
}

func (m *mockStreamSession) Write(p []byte) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return 0, errors.New("closed")
	}
	return m.writes.Write(p)
}

func (m *mockStreamSession) Resize(cols, rows int) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.resizes = append(m.resizes, [2]int{cols, rows})
	return nil
}

func (m *mockStreamSession) Close() error {
	m.mu.Lock()
	m.closed = true
	m.mu.Unlock()
	_ = m.pw.Close()
	_ = m.pr.Close()
	m.TriggerExit(0)
	return nil
}

func (m *mockStreamSession) Wait() (int, error) {
	<-m.doneCh
	return m.exitCode, nil
}

func (m *mockStreamSession) EmitOutput(data []byte) {
	_, _ = m.pw.Write(data)
}

func (m *mockStreamSession) TriggerExit(code int) {
	m.waitOnce.Do(func() {
		m.exitCode = code
		_ = m.pw.Close()
		close(m.doneCh)
	})
}

func TestEndpointAndAuth(t *testing.T) {
	srv, err := NewServer()
	if err != nil {
		t.Fatalf("NewServer failed: %v", err)
	}
	defer srv.Close()

	ep := srv.Endpoint()
	if !strings.HasPrefix(ep.WsURL, "ws://127.0.0.1:") || !strings.HasSuffix(ep.WsURL, "/ws") {
		t.Fatalf("unexpected WsURL: %q", ep.WsURL)
	}
	if len(ep.Token) != 64 {
		t.Fatalf("expected 64-char hex token (32 bytes), got len=%d (%q)", len(ep.Token), ep.Token)
	}
	if ep.Platform != runtime.GOOS {
		t.Fatalf("expected platform %q, got %q", runtime.GOOS, ep.Platform)
	}

	// Missing/invalid token -> 401
	_, resp, err := websocket.DefaultDialer.Dial(ep.WsURL+"?token=wrong&sessionId=s1", nil)
	if err == nil || resp == nil || resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 on wrong token, got err=%v resp=%+v", err, resp)
	}

	// Valid token + unknown sessionId -> 404
	_, resp, err = websocket.DefaultDialer.Dial(ep.WsURL+"?token="+ep.Token+"&sessionId=unknown", nil)
	if err == nil || resp == nil || resp.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 on unknown sessionId, got err=%v resp=%+v", err, resp)
	}
}

func TestPreAttachBufferAndProtocol(t *testing.T) {
	srv, err := NewServer()
	if err != nil {
		t.Fatalf("NewServer failed: %v", err)
	}
	defer srv.Close()
	ep := srv.Endpoint()

	// 1. Pre-attach buffer overflow (>64KB retains newest 64KB)
	sessOverflow := newMockStreamSession()
	srv.RegisterSession("overflow", sessOverflow)

	oldChunk := bytes.Repeat([]byte("A"), 16*1024)
	newChunk := bytes.Repeat([]byte("B"), 64*1024)
	sessOverflow.EmitOutput(oldChunk)
	sessOverflow.EmitOutput(newChunk)
	time.Sleep(50 * time.Millisecond)

	wsOver, _, err := websocket.DefaultDialer.Dial(ep.WsURL+"?token="+ep.Token+"&sessionId=overflow", nil)
	if err != nil {
		t.Fatalf("dial overflow ws failed: %v", err)
	}
	defer wsOver.Close()

	msgType, payload, err := wsOver.ReadMessage()
	if err != nil || msgType != websocket.TextMessage {
		t.Fatalf("expected connected JSON frame, got type=%d err=%v", msgType, err)
	}
	var st serverControlMsg
	if err := json.Unmarshal(payload, &st); err != nil || st.Type != "status" || st.State != "connected" {
		t.Fatalf("unexpected status frame: %s", string(payload))
	}

	var received bytes.Buffer
	_ = wsOver.SetReadDeadline(time.Now().Add(2 * time.Second))
	for received.Len() < len(newChunk) {
		mt, p, rErr := wsOver.ReadMessage()
		if rErr != nil {
			t.Fatalf("read pre-attach buffer failed after %d bytes: %v", received.Len(), rErr)
		}
		if mt != websocket.BinaryMessage {
			t.Fatalf("expected binary frame, got %d", mt)
		}
		received.Write(p)
	}
	if !bytes.Equal(received.Bytes(), newChunk) {
		t.Fatalf("expected newest 64KB preserved cleanly (got %d bytes, first=%q)", received.Len(), received.Bytes()[:8])
	}

	// 2. Full binary I/O + resize + ping + exit code ordering
	sess := newMockStreamSession()
	srv.RegisterSession("s1", sess)
	sess.EmitOutput([]byte("EARLY_BANNER\r\n"))
	time.Sleep(30 * time.Millisecond)

	conn, _, err := websocket.DefaultDialer.Dial(ep.WsURL+"?token="+ep.Token+"&sessionId=s1", nil)
	if err != nil {
		t.Fatalf("dial s1 ws failed: %v", err)
	}
	defer conn.Close()

	// Connected frame
	mt, p, err := conn.ReadMessage()
	if err != nil || mt != websocket.TextMessage || !strings.Contains(string(p), `"connected"`) {
		t.Fatalf("expected connected frame, got mt=%d p=%s err=%v", mt, string(p), err)
	}

	// Buffered banner frame
	mt, p, err = conn.ReadMessage()
	if err != nil || mt != websocket.BinaryMessage || string(p) != "EARLY_BANNER\r\n" {
		t.Fatalf("expected EARLY_BANNER binary frame, got mt=%d p=%q err=%v", mt, string(p), err)
	}

	// Binary stdin
	if err := conn.WriteMessage(websocket.BinaryMessage, []byte("ls -la\n")); err != nil {
		t.Fatalf("write binary stdin: %v", err)
	}

	// Resize JSON
	if err := conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"resize","cols":120,"rows":34}`)); err != nil {
		t.Fatalf("write resize: %v", err)
	}

	// Ping -> Pong
	if err := conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"ping"}`)); err != nil {
		t.Fatalf("write ping: %v", err)
	}

	_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	mt, p, err = conn.ReadMessage()
	if err != nil || mt != websocket.TextMessage {
		t.Fatalf("expected pong text frame, got mt=%d err=%v", mt, err)
	}
	var pong serverControlMsg
	if err := json.Unmarshal(p, &pong); err != nil || pong.Type != "pong" {
		t.Fatalf("expected pong frame, got %s", string(p))
	}

	// Verify stdin & resize arrived on mock session
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		sess.mu.Lock()
		gotStdin := sess.writes.String()
		gotResizes := len(sess.resizes)
		sess.mu.Unlock()
		if gotStdin == "ls -la\n" && gotResizes == 1 {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	sess.mu.Lock()
	if sess.writes.String() != "ls -la\n" {
		t.Fatalf("expected stdin %q, got %q", "ls -la\n", sess.writes.String())
	}
	if len(sess.resizes) != 1 || sess.resizes[0] != [2]int{120, 34} {
		t.Fatalf("expected resize [120 34], got %+v", sess.resizes)
	}
	sess.mu.Unlock()

	// Tail output + exit code 42 -> output arrives before exit frame
	sess.EmitOutput([]byte("FINAL_OUTPUT\r\n"))
	sess.TriggerExit(42)

	var seenFinal bool
	var seenExit bool
	for !seenExit {
		mt, p, err = conn.ReadMessage()
		if err != nil {
			t.Fatalf("read tail/exit failed: %v", err)
		}
		if mt == websocket.BinaryMessage && string(p) == "FINAL_OUTPUT\r\n" {
			seenFinal = true
		} else if mt == websocket.TextMessage {
			var ex serverControlMsg
			if jsonErr := json.Unmarshal(p, &ex); jsonErr == nil && ex.Type == "exit" {
				if !seenFinal {
					t.Fatal("received exit frame before final binary output")
				}
				if ex.Code == nil || *ex.Code != 42 {
					t.Fatalf("expected exit code 42, got %+v", ex.Code)
				}
				seenExit = true
			}
		}
	}

	// CloseSession unregisters session (returns 404 thereafter)
	if err := srv.CloseSession("s1"); err != nil {
		t.Fatalf("CloseSession failed: %v", err)
	}
	_, resp, err := websocket.DefaultDialer.Dial(ep.WsURL+"?token="+ep.Token+"&sessionId=s1", nil)
	if err == nil || resp == nil || resp.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 after CloseSession, got err=%v resp=%+v", err, resp)
	}
}
