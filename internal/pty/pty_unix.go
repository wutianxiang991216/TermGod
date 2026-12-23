//go:build !windows

package pty

import (
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	creackpty "github.com/creack/pty"
)

type unixSession struct {
	cmd       *exec.Cmd
	ptmx      *os.File
	mu        sync.Mutex // guards Resize and Close
	closed    atomic.Bool
	closeOnce sync.Once
	closeErr  error

	waitDone chan struct{}
	exitCode int
	waitErr  error
}

// OpenLocal launches an interactive local shell attached to a Unix PTY
// and returns the Session and resolved shell name.
func OpenLocal(shell string, cols, rows int) (Session, string, error) {
	shellPath, shellLabel, err := resolveUnixShell(shell)
	if err != nil {
		return nil, "", err
	}

	cols, rows = normalizeDimensions(cols, rows)
	cmd := exec.Command(shellPath)
	cmd.Dir = resolveWorkDir()
	cmd.Env = mergeTerminalEnv(os.Environ(), map[string]string{
		"TERM":      "xterm-256color",
		"COLORTERM": "truecolor",
	})

	ptmx, err := creackpty.StartWithSize(cmd, &creackpty.Winsize{
		Cols: uint16(cols),
		Rows: uint16(rows),
	})
	if err != nil {
		return nil, "", fmt.Errorf("start unix pty (%s): %w", shellLabel, err)
	}

	s := &unixSession{
		cmd:      cmd,
		ptmx:     ptmx,
		waitDone: make(chan struct{}),
	}
	go s.watchProcess()
	return s, shellLabel, nil
}

func (s *unixSession) watchProcess() {
	defer close(s.waitDone)

	err := s.cmd.Wait()
	if err == nil {
		s.exitCode = 0
		return
	}
	var exitErr *exec.ExitError
	if errors.As(err, &exitErr) {
		s.exitCode = exitErr.ExitCode()
		return
	}
	s.exitCode = -1
	s.waitErr = err
}

func (s *unixSession) Read(p []byte) (int, error) {
	n, err := s.ptmx.Read(p)
	if err != nil {
		var pathErr *os.PathError
		if s.closed.Load() || errors.Is(err, syscall.EIO) || (errors.As(err, &pathErr) && errors.Is(pathErr.Err, os.ErrClosed)) {
			if n > 0 {
				return n, nil
			}
			return 0, io.EOF
		}
	}
	return n, err
}

func (s *unixSession) Write(p []byte) (int, error) {
	if s.closed.Load() {
		return 0, os.ErrClosed
	}
	return s.ptmx.Write(p)
}

func (s *unixSession) Resize(cols, rows int) error {
	cols, rows = normalizeDimensions(cols, rows)
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.closed.Load() {
		return os.ErrClosed
	}
	return creackpty.Setsize(s.ptmx, &creackpty.Winsize{
		Cols: uint16(cols),
		Rows: uint16(rows),
	})
}

func (s *unixSession) Close() error {
	s.closeOnce.Do(func() {
		s.closed.Store(true)
		s.mu.Lock()
		s.closeErr = s.ptmx.Close()
		s.mu.Unlock()

		// Ensure lingering shells that ignore SIGHUP are terminated promptly.
		if s.cmd.Process != nil {
			_ = s.cmd.Process.Signal(syscall.SIGHUP)
			go func() {
				timer := time.NewTimer(500 * time.Millisecond)
				defer timer.Stop()
				select {
				case <-s.waitDone:
				case <-timer.C:
					_ = s.cmd.Process.Kill()
				}
			}()
		}
	})
	return s.closeErr
}

func (s *unixSession) Wait() (int, error) {
	<-s.waitDone
	return s.exitCode, s.waitErr
}

func resolveUnixShell(shell string) (string, string, error) {
	trimmed := strings.TrimSpace(shell)
	if trimmed != "" {
		if resolved, err := exec.LookPath(trimmed); err == nil {
			return resolved, filepath.Base(resolved), nil
		}
		if _, err := os.Stat(trimmed); err == nil {
			return trimmed, filepath.Base(trimmed), nil
		}
		return "", "", fmt.Errorf("shell %q not found", shell)
	}

	candidates := []string{os.Getenv("SHELL"), "/bin/zsh", "/bin/bash", "/bin/sh"}
	for _, candidate := range candidates {
		candidate = strings.TrimSpace(candidate)
		if candidate == "" {
			continue
		}
		if resolved, err := exec.LookPath(candidate); err == nil {
			return resolved, filepath.Base(resolved), nil
		}
		if _, err := os.Stat(candidate); err == nil {
			return candidate, filepath.Base(candidate), nil
		}
	}
	return "", "", errors.New("no supported Unix shell found")
}
