package pty

import (
	"bytes"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestOpenLocalInteractiveAndExit(t *testing.T) {
	shell := ""
	if runtime.GOOS == "windows" {
		shell = "cmd.exe"
	}

	sess, resolved, err := OpenLocal(shell, 100, 30)
	if err != nil {
		t.Fatalf("OpenLocal(%q) failed: %v", shell, err)
	}
	defer sess.Close()

	if resolved == "" {
		t.Fatalf("expected non-empty resolved shell name")
	}

	if err := sess.Resize(120, 40); err != nil {
		t.Fatalf("Resize failed: %v", err)
	}

	var (
		mu  sync.Mutex
		buf bytes.Buffer
	)
	readDone := make(chan struct{})
	go func() {
		defer close(readDone)
		tmp := make([]byte, 4096)
		for {
			n, rerr := sess.Read(tmp)
			if n > 0 {
				mu.Lock()
				buf.Write(tmp[:n])
				mu.Unlock()
			}
			if rerr != nil {
				return
			}
		}
	}()

	cmd := "echo TERMGOD_PTY_MARKER\r\n"
	if _, err := sess.Write([]byte(cmd)); err != nil {
		t.Fatalf("Write command failed: %v", err)
	}

	deadline := time.Now().Add(10 * time.Second)
	found := false
	for time.Now().Before(deadline) {
		mu.Lock()
		out := buf.String()
		mu.Unlock()
		if strings.Contains(out, "TERMGOD_PTY_MARKER") {
			found = true
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if !found {
		mu.Lock()
		out := buf.String()
		mu.Unlock()
		t.Fatalf("timed out waiting for marker in PTY output; got: %q", out)
	}

	if _, err := sess.Write([]byte("exit 0\r\n")); err != nil {
		t.Fatalf("Write exit failed: %v", err)
	}

	waitDone := make(chan struct{})
	var exitCode int
	var waitErr error
	go func() {
		defer close(waitDone)
		exitCode, waitErr = sess.Wait()
	}()

	select {
	case <-waitDone:
	case <-time.After(10 * time.Second):
		t.Fatalf("Wait timed out after sending exit")
	}
	if waitErr != nil || exitCode != 0 {
		t.Fatalf("Wait = (%d, %v), want (0, nil)", exitCode, waitErr)
	}

	// Verify Read terminates cleanly with EOF once the child process exits, even
	// before Close() is explicitly invoked.
	select {
	case <-readDone:
	case <-time.After(3 * time.Second):
		t.Fatalf("Read goroutine did not exit after child process terminated")
	}
}

func TestOpenLocalDefaultShell(t *testing.T) {
	sess, resolved, err := OpenLocal("", 80, 24)
	if err != nil {
		t.Fatalf("OpenLocal(\"\") failed: %v", err)
	}
	if resolved == "" {
		t.Fatalf("expected non-empty default shell name")
	}
	if err := sess.Close(); err != nil {
		t.Fatalf("Close failed: %v", err)
	}
	// Idempotent Close.
	_ = sess.Close()

	waitDone := make(chan struct{})
	go func() {
		_, _ = sess.Wait()
		close(waitDone)
	}()
	select {
	case <-waitDone:
	case <-time.After(5 * time.Second):
		t.Fatalf("Wait timed out after immediate Close() on default shell")
	}
}

func TestConcurrentResizeWriteCloseWait(t *testing.T) {
	shell := ""
	if runtime.GOOS == "windows" {
		shell = "cmd.exe"
	}

	sess, _, err := OpenLocal(shell, 80, 24)
	if err != nil {
		t.Fatalf("OpenLocal failed: %v", err)
	}

	var wg sync.WaitGroup
	wg.Add(4)

	go func() {
		defer wg.Done()
		buf := make([]byte, 1024)
		for {
			if _, rerr := sess.Read(buf); rerr != nil {
				return
			}
		}
	}()

	go func() {
		defer wg.Done()
		for i := 0; i < 15; i++ {
			_ = sess.Resize(80+i, 24+(i%5))
			time.Sleep(5 * time.Millisecond)
		}
	}()

	go func() {
		defer wg.Done()
		for i := 0; i < 5; i++ {
			_, _ = sess.Write([]byte("echo hi\r\n"))
			time.Sleep(10 * time.Millisecond)
		}
	}()

	go func() {
		defer wg.Done()
		_, _ = sess.Wait()
	}()

	time.Sleep(120 * time.Millisecond)
	if err := sess.Close(); err != nil {
		t.Fatalf("Close failed: %v", err)
	}
	// Second concurrent Close should be safe.
	_ = sess.Close()

	done := make(chan struct{})
	go func() {
		wg.Wait()
		close(done)
	}()

	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatalf("concurrent PTY operations did not finish cleanly after Close()")
	}
}
