package ssh

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	gossh "golang.org/x/crypto/ssh"

	"termgod/internal/types"
)

const (
	defaultBatchTimeoutSec = 30
	maxBatchConcurrency    = 10
)

// BatchExec concurrently executes command across all specified hostIDs
// (bounded to max 10 concurrent sessions) and returns results in the same order
// as hostIDs.
func (m *Manager) BatchExec(ctx context.Context, hostIDs []string, command string, timeoutSec int) []types.BatchExecResult {
	if len(hostIDs) == 0 {
		return []types.BatchExecResult{}
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if timeoutSec <= 0 {
		timeoutSec = defaultBatchTimeoutSec
	}

	results := make([]types.BatchExecResult, len(hostIDs))
	sem := make(chan struct{}, maxBatchConcurrency)
	var wg sync.WaitGroup

	for idx, hostID := range hostIDs {
		wg.Add(1)
		go func(i int, id string) {
			defer wg.Done()

			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-ctx.Done():
				results[i] = types.BatchExecResult{
					HostID:   id,
					ExitCode: -1,
					Error:    ctx.Err().Error(),
				}
				return
			}

			results[i] = m.execSingleHost(ctx, id, command, time.Duration(timeoutSec)*time.Second)
		}(idx, hostID)
	}

	wg.Wait()
	return results
}

func (m *Manager) execSingleHost(ctx context.Context, hostID, command string, timeout time.Duration) types.BatchExecResult {
	start := time.Now()
	res := types.BatchExecResult{
		HostID:   hostID,
		ExitCode: -1,
	}

	if m.hostLookup == nil {
		res.Error = fmt.Sprintf("host %q requested but host lookup is nil", hostID)
		res.DurationMs = time.Since(start).Milliseconds()
		return res
	}

	host, ok := m.hostLookup(hostID)
	if !ok {
		res.Error = fmt.Sprintf("host %q not found", hostID)
		res.DurationMs = time.Since(start).Milliseconds()
		return res
	}
	if host.ID == "" {
		host.ID = hostID
	}
	res.HostLabel = host.Label
	if res.HostLabel == "" {
		res.HostLabel = host.Address
	}
	res.Address = host.Address

	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	client, err := m.GetOrDialClient(runCtx, host)
	if err != nil {
		res.Error = err.Error()
		res.DurationMs = time.Since(start).Milliseconds()
		return res
	}

	sess, err := client.NewSession()
	if err != nil {
		res.Error = err.Error()
		res.DurationMs = time.Since(start).Milliseconds()
		return res
	}
	defer sess.Close()

	var stdoutBuf, stderrBuf bytes.Buffer
	sess.Stdout = &stdoutBuf
	sess.Stderr = &stderrBuf

	done := make(chan error, 1)
	go func() {
		done <- sess.Run(command)
	}()

	select {
	case runErr := <-done:
		res.Stdout = stdoutBuf.String()
		res.Stderr = stderrBuf.String()
		res.DurationMs = time.Since(start).Milliseconds()
		if runErr == nil {
			res.ExitCode = 0
			return res
		}
		var exitErr *gossh.ExitError
		if errors.As(runErr, &exitErr) {
			res.ExitCode = exitErr.ExitStatus()
			return res
		}
		res.Error = runErr.Error()
		return res

	case <-runCtx.Done():
		_ = sess.Close()
		<-done
		res.Stdout = stdoutBuf.String()
		res.Stderr = stderrBuf.String()
		res.DurationMs = time.Since(start).Milliseconds()
		res.Error = runCtx.Err().Error()
		return res
	}
}
