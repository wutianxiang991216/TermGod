//go:build windows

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
	"time"

	"github.com/UserExistsError/conpty"
	"golang.org/x/sys/windows"
)

type windowsSession struct {
	cpty         *conpty.ConPty
	mu           sync.Mutex // guards Resize and Close against concurrent PseudoConsole calls
	writeMu      sync.Mutex // serializes concurrent writes to cmdIn
	handleMu     sync.Mutex // guards procHandle lifetime between watchProcess and Close
	procHandle   windows.Handle
	handleClosed bool
	closed       atomic.Bool
	closeOnce    sync.Once
	closeNotify  chan struct{}
	closeErr     error

	waitDone chan struct{}
	exitCode int
	waitErr  error
}

// OpenLocal launches an interactive local shell attached to a Windows ConPTY
// pseudo-terminal and returns the Session and resolved shell name.
func OpenLocal(shell string, cols, rows int) (Session, string, error) {
	if !conpty.IsConPtyAvailable() {
		return nil, "", conpty.ErrConPtyUnsupported
	}

	cmdLine, shellLabel, err := resolveWindowsShell(shell)
	if err != nil {
		return nil, "", err
	}

	cols, rows = normalizeDimensions(cols, rows)
	env := mergeTerminalEnv(os.Environ(), map[string]string{
		"TERM":      "xterm-256color",
		"COLORTERM": "truecolor",
	})

	cp, err := conpty.Start(
		cmdLine,
		conpty.ConPtyDimensions(cols, rows),
		conpty.ConPtyWorkDir(resolveWorkDir()),
		conpty.ConPtyEnv(env),
	)
	if err != nil {
		return nil, "", fmt.Errorf("start conpty (%s): %w", shellLabel, err)
	}

	// Open an independent process handle for Wait() and fallback TerminateProcess
	// so Close() closing ConPty's internal process handle never races with WaitForSingleObject.
	procHandle, err := windows.OpenProcess(
		windows.SYNCHRONIZE|windows.PROCESS_QUERY_LIMITED_INFORMATION|windows.PROCESS_TERMINATE,
		false,
		uint32(cp.Pid()),
	)
	if err != nil {
		_ = cp.Close()
		return nil, "", fmt.Errorf("open conpty process handle: %w", err)
	}

	s := &windowsSession{
		cpty:        cp,
		procHandle:  procHandle,
		closeNotify: make(chan struct{}),
		waitDone:    make(chan struct{}),
	}
	go s.watchProcess()
	return s, shellLabel, nil
}

func (s *windowsSession) watchProcess() {
	defer func() {
		s.handleMu.Lock()
		if !s.handleClosed && s.procHandle != 0 {
			_ = windows.CloseHandle(s.procHandle)
			s.handleClosed = true
			s.procHandle = 0
		}
		s.handleMu.Unlock()
	}()

	event, waitErr := windows.WaitForSingleObject(s.procHandle, windows.INFINITE)
	if waitErr != nil || event == windows.WAIT_FAILED {
		s.waitErr = fmt.Errorf("wait process: %w", waitErr)
		s.exitCode = -1
	} else {
		var code uint32
		if err := windows.GetExitCodeProcess(s.procHandle, &code); err != nil {
			s.waitErr = fmt.Errorf("get exit code: %w", err)
			s.exitCode = -1
		} else {
			s.exitCode = int(code)
		}
	}
	close(s.waitDone)

	// ConPTY keeps the output pipe open after the child process exits until
	// ClosePseudoConsole is called. Give Read() a brief drain window, then
	// close ConPTY so Read() terminates with io.EOF and no conhost leaks.
	if !s.closed.Load() {
		timer := time.NewTimer(75 * time.Millisecond)
		defer timer.Stop()
		select {
		case <-s.closeNotify:
		case <-timer.C:
			_ = s.Close()
		}
	}
}

func (s *windowsSession) Read(p []byte) (int, error) {
	if s.closed.Load() {
		return 0, io.EOF
	}
	n, err := s.cpty.Read(p)
	if err != nil && (s.closed.Load() || errors.Is(err, windows.ERROR_BROKEN_PIPE) || errors.Is(err, windows.ERROR_INVALID_HANDLE)) {
		if n > 0 {
			return n, nil
		}
		return 0, io.EOF
	}
	return n, err
}

func (s *windowsSession) Write(p []byte) (int, error) {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	if s.closed.Load() {
		return 0, os.ErrClosed
	}
	return s.cpty.Write(p)
}

func (s *windowsSession) Resize(cols, rows int) error {
	cols, rows = normalizeDimensions(cols, rows)
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.closed.Load() {
		return os.ErrClosed
	}
	return s.cpty.Resize(cols, rows)
}

func (s *windowsSession) Close() error {
	s.closeOnce.Do(func() {
		s.closed.Store(true)
		close(s.closeNotify)
		s.mu.Lock()
		s.closeErr = s.cpty.Close()
		s.mu.Unlock()

		// If the child shell was still cold-starting and missed CTRL_CLOSE_EVENT
		// from ClosePseudoConsole, force-terminate it so Wait() never hangs.
		timer := time.NewTimer(250 * time.Millisecond)
		defer timer.Stop()
		select {
		case <-s.waitDone:
		case <-timer.C:
			s.handleMu.Lock()
			if !s.handleClosed && s.procHandle != 0 {
				_ = windows.TerminateProcess(s.procHandle, 1)
			}
			s.handleMu.Unlock()
			select {
			case <-s.waitDone:
			case <-time.After(1 * time.Second):
			}
		}
	})
	return s.closeErr
}

func (s *windowsSession) Wait() (int, error) {
	<-s.waitDone
	return s.exitCode, s.waitErr
}

func resolveWindowsShell(shell string) (cmdLine string, label string, err error) {
	trimmed := strings.TrimSpace(shell)
	if trimmed != "" {
		if resolved, lookErr := exec.LookPath(trimmed); lookErr == nil {
			return quoteWindowsArgIfNeeded(resolved), filepath.Base(resolved), nil
		}
		// Allow explicit command lines (e.g. "cmd.exe /c ...") passed by callers/tests.
		fields := strings.Fields(trimmed)
		return trimmed, filepath.Base(fields[0]), nil
	}

	for _, candidate := range []string{"pwsh.exe", "powershell.exe", "cmd.exe"} {
		if resolved, lookErr := exec.LookPath(candidate); lookErr == nil {
			return quoteWindowsArgIfNeeded(resolved), candidate, nil
		}
	}
	return "", "", errors.New("no supported Windows shell found (tried pwsh.exe, powershell.exe, cmd.exe)")
}

func quoteWindowsArgIfNeeded(path string) string {
	if strings.ContainsAny(path, " \t") && !strings.HasPrefix(path, `"`) {
		return `"` + path + `"`
	}
	return path
}
