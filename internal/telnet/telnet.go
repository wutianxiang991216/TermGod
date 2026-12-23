package telnet

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"strconv"
	"sync"
	"sync/atomic"
	"time"
)

const (
	iac  byte = 255 // 0xFF
	dont byte = 254 // 0xFE
	do   byte = 253 // 0xFD
	wont byte = 252 // 0xFC
	will byte = 251 // 0xFB
	sb   byte = 250 // 0xFA
	se   byte = 240 // 0xF0

	optEcho       byte = 1
	optSuppressGA byte = 3
	optNAWS       byte = 31
)

type parseState int

const (
	stateData parseState = iota
	stateIAC
	stateOption
	stateSB
	stateSBIAC
)

// Session is a pure-Go Telnet stream implementing ws.StreamSession.
type Session struct {
	conn net.Conn

	writeMu sync.Mutex
	cols    int
	rows    int

	readMu     sync.Mutex
	state      parseState
	pendingCmd byte
	sbBuf      []byte
	pendingOut []byte
	sentWill   map[byte]bool
	sentDo     map[byte]bool

	closeOnce sync.Once
	closed    atomic.Bool
	done      chan struct{}
	waitErr   error
}

// Open dials a Telnet TCP endpoint (default port 23) and returns an interactive Session.
func Open(ctx context.Context, address string, port, cols, rows int) (*Session, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if port <= 0 {
		port = 23
	}
	if cols <= 0 {
		cols = 80
	}
	if rows <= 0 {
		rows = 24
	}

	dialCtx := ctx
	var cancel context.CancelFunc
	if _, hasDeadline := ctx.Deadline(); !hasDeadline {
		dialCtx, cancel = context.WithTimeout(ctx, 15*time.Second)
		defer cancel()
	}

	var d net.Dialer
	conn, err := d.DialContext(dialCtx, "tcp", net.JoinHostPort(address, strconv.Itoa(port)))
	if err != nil {
		return nil, fmt.Errorf("telnet: dial %s:%d: %w", address, port, err)
	}

	return &Session{
		conn:     conn,
		cols:     cols,
		rows:     rows,
		sentWill: make(map[byte]bool),
		sentDo:   make(map[byte]bool),
		done:     make(chan struct{}),
	}, nil
}

// Read reads clean terminal output with Telnet IAC negotiation stripped.
func (s *Session) Read(p []byte) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}

	s.readMu.Lock()
	defer s.readMu.Unlock()

	for {
		if len(s.pendingOut) > 0 {
			n := copy(p, s.pendingOut)
			s.pendingOut = s.pendingOut[n:]
			return n, nil
		}

		raw := make([]byte, 4096)
		n, err := s.conn.Read(raw)
		if n > 0 {
			clean := s.processIncoming(raw[:n])
			if len(clean) > 0 {
				copied := copy(p, clean)
				if copied < len(clean) {
					s.pendingOut = append(s.pendingOut, clean[copied:]...)
				}
				return copied, nil
			}
		}

		if err != nil {
			s.markDone(err)
			return 0, err
		}
	}
}

func (s *Session) processIncoming(raw []byte) []byte {
	out := make([]byte, 0, len(raw))
	for _, b := range raw {
		switch s.state {
		case stateData:
			if b == iac {
				s.state = stateIAC
			} else {
				out = append(out, b)
			}

		case stateIAC:
			switch b {
			case iac:
				out = append(out, iac)
				s.state = stateData
			case do, dont, will, wont:
				s.pendingCmd = b
				s.state = stateOption
			case sb:
				s.sbBuf = s.sbBuf[:0]
				s.state = stateSB
			default:
				// Ignore other 2-byte IAC commands (NOP, GA, AYT, etc.).
				s.state = stateData
			}

		case stateOption:
			s.handleOption(s.pendingCmd, b)
			s.state = stateData

		case stateSB:
			if b == iac {
				s.state = stateSBIAC
			} else if len(s.sbBuf) < 1024 {
				s.sbBuf = append(s.sbBuf, b)
			}

		case stateSBIAC:
			switch b {
			case se:
				s.state = stateData
			case iac:
				if len(s.sbBuf) < 1024 {
					s.sbBuf = append(s.sbBuf, iac)
				}
				s.state = stateSB
			default:
				s.state = stateData
			}
		}
	}
	return out
}

func (s *Session) handleOption(cmd, opt byte) {
	switch cmd {
	case do:
		switch opt {
		case optNAWS:
			s.writeMu.Lock()
			already := s.sentWill[opt]
			if !already {
				s.sentWill[opt] = true
				_, _ = s.conn.Write([]byte{iac, will, optNAWS})
			}
			cols, rows := s.cols, s.rows
			_ = s.sendNAWSLocked(cols, rows)
			s.writeMu.Unlock()
		case optSuppressGA:
			s.writeMu.Lock()
			if !s.sentWill[opt] {
				s.sentWill[opt] = true
				_, _ = s.conn.Write([]byte{iac, will, opt})
			}
			s.writeMu.Unlock()
		default:
			s.writeMu.Lock()
			_, _ = s.conn.Write([]byte{iac, wont, opt})
			s.writeMu.Unlock()
		}

	case will:
		switch opt {
		case optEcho, optSuppressGA:
			s.writeMu.Lock()
			if !s.sentDo[opt] {
				s.sentDo[opt] = true
				_, _ = s.conn.Write([]byte{iac, do, opt})
			}
			s.writeMu.Unlock()
		default:
			s.writeMu.Lock()
			_, _ = s.conn.Write([]byte{iac, dont, opt})
			s.writeMu.Unlock()
		}
	}
}

// Write escapes literal 0xFF bytes as 0xFF 0xFF and writes raw terminal stdin.
func (s *Session) Write(p []byte) (int, error) {
	if s.closed.Load() {
		return 0, errors.New("telnet: session closed")
	}
	if len(p) == 0 {
		return 0, nil
	}

	payload := escapeIAC(p)
	s.writeMu.Lock()
	err := writeAll(s.conn, payload)
	s.writeMu.Unlock()
	if err != nil {
		return 0, err
	}
	return len(p), nil
}

// Resize updates stored terminal dimensions and sends a Telnet NAWS subnegotiation frame.
func (s *Session) Resize(cols, rows int) error {
	if s.closed.Load() {
		return errors.New("telnet: session closed")
	}
	if cols <= 0 || rows <= 0 {
		return fmt.Errorf("telnet: invalid terminal size %dx%d", cols, rows)
	}
	if cols > 65535 {
		cols = 65535
	}
	if rows > 65535 {
		rows = 65535
	}

	s.writeMu.Lock()
	s.cols = cols
	s.rows = rows
	err := s.sendNAWSLocked(cols, rows)
	s.writeMu.Unlock()
	return err
}

func (s *Session) sendNAWSLocked(cols, rows int) error {
	dims := []byte{
		byte(cols >> 8), byte(cols),
		byte(rows >> 8), byte(rows),
	}
	escaped := escapeIAC(dims)
	frame := make([]byte, 0, 5+len(escaped))
	frame = append(frame, iac, sb, optNAWS)
	frame = append(frame, escaped...)
	frame = append(frame, iac, se)
	return writeAll(s.conn, frame)
}

// Wait blocks until the Telnet connection terminates.
func (s *Session) Wait() (int, error) {
	<-s.done
	if s.waitErr != nil && !errors.Is(s.waitErr, io.EOF) && !errors.Is(s.waitErr, net.ErrClosed) {
		return 0, s.waitErr
	}
	return 0, nil
}

// Close closes the underlying TCP connection.
func (s *Session) Close() error {
	var err error
	s.closeOnce.Do(func() {
		s.closed.Store(true)
		err = s.conn.Close()
		select {
		case <-s.done:
		default:
			close(s.done)
		}
	})
	return err
}

func (s *Session) markDone(err error) {
	s.closeOnce.Do(func() {
		s.closed.Store(true)
		s.waitErr = err
		_ = s.conn.Close()
		close(s.done)
	})
}

func escapeIAC(data []byte) []byte {
	hasIAC := false
	for _, b := range data {
		if b == iac {
			hasIAC = true
			break
		}
	}
	if !hasIAC {
		return data
	}
	out := make([]byte, 0, len(data)+4)
	for _, b := range data {
		out = append(out, b)
		if b == iac {
			out = append(out, iac)
		}
	}
	return out
}

func writeAll(w io.Writer, data []byte) error {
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
