//go:build !windows

package ssh

import (
	"context"
	"fmt"
	"os"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"

	"termgod/internal/types"
)

func (m *Manager) collectLocalMetrics(_ context.Context, hostID string) (types.ServerMetrics, error) {
	now := time.Now()
	hostname, _ := os.Hostname()

	if runtime.GOOS == "linux" {
		var sb strings.Builder
		sb.WriteString("===TG_HOST===\n")
		sb.WriteString(hostname + "\n")
		sb.WriteString(readLinuxOSRelease() + "\n")
		sb.WriteString(strconv.Itoa(runtime.NumCPU()) + "\n")

		if b, err := os.ReadFile("/proc/uptime"); err == nil {
			sb.WriteString("===TG_UPTIME===\n")
			sb.Write(b)
			sb.WriteByte('\n')
		}
		if b, err := os.ReadFile("/proc/loadavg"); err == nil {
			sb.WriteString("===TG_LOAD===\n")
			sb.Write(b)
			sb.WriteByte('\n')
		}
		if b, err := os.ReadFile("/proc/stat"); err == nil {
			sb.WriteString("===TG_STAT===\n")
			if idx := strings.IndexByte(string(b), '\n'); idx >= 0 {
				sb.Write(b[:idx+1])
			} else {
				sb.Write(b)
				sb.WriteByte('\n')
			}
		}
		if b, err := os.ReadFile("/proc/meminfo"); err == nil {
			sb.WriteString("===TG_MEM===\n")
			sb.Write(b)
			sb.WriteByte('\n')
		}
		if b, err := os.ReadFile("/proc/net/dev"); err == nil {
			sb.WriteString("===TG_NET===\n")
			sb.Write(b)
			sb.WriteByte('\n')
		}

		prev, hasPrev := m.getMonitorSample(hostID)
		var prevPtr *monitorSample
		if hasPrev {
			prevPtr = &prev
		}
		metrics, nextSample := parseRemoteMetricsOutput(hostID, sb.String(), now, prevPtr)
		metrics.Disks = collectRootDiskStatfs()
		m.setMonitorSample(hostID, nextSample)
		return metrics, nil
	}

	// Graceful fallback on macOS / BSD
	return types.ServerMetrics{
		HostID:       hostID,
		Timestamp:    now.Unix(),
		Hostname:     hostname,
		OSInfo:       fmt.Sprintf("%s (%s)", runtime.GOOS, runtime.GOARCH),
		Uptime:       "0m",
		CPUCores:     runtime.NumCPU(),
		Disks:        collectRootDiskStatfs(),
		TopProcesses: []types.ProcessInfo{},
	}, nil
}

func readLinuxOSRelease() string {
	data, err := os.ReadFile("/etc/os-release")
	if err != nil {
		return "Linux " + runtime.GOARCH
	}
	for _, line := range strings.Split(string(data), "\n") {
		if strings.HasPrefix(line, "PRETTY_NAME=") {
			v := strings.TrimPrefix(line, "PRETTY_NAME=")
			return strings.Trim(v, "\"'\r")
		}
	}
	return "Linux " + runtime.GOARCH
}

func collectRootDiskStatfs() []types.DiskUsage {
	var st syscall.Statfs_t
	if err := syscall.Statfs("/", &st); err != nil || st.Blocks == 0 {
		return []types.DiskUsage{}
	}
	bsize := uint64(st.Bsize)
	total := st.Blocks * bsize
	free := st.Bfree * bsize
	var used uint64
	if total > free {
		used = total - free
	}
	return []types.DiskUsage{
		{
			Mount:      "/",
			Filesystem: "local",
			TotalBytes: total,
			UsedBytes:  used,
			UsedPct:    clampPercent(float64(used) / float64(total) * 100.0),
		},
	}
}
