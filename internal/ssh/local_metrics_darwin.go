//go:build darwin

package ssh

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"

	"golang.org/x/sys/unix"

	"termgod/internal/types"
)

func (m *Manager) collectLocalMetrics(ctx context.Context, hostID string) (types.ServerMetrics, error) {
	now := time.Now()
	hostname, _ := os.Hostname()
	cores := runtime.NumCPU()
	if cores <= 0 {
		cores = 1
	}

	osInfo := fmt.Sprintf("macOS (%s)", runtime.GOARCH)
	if ver := runQuickDarwinCmd(ctx, "sw_vers", "-productVersion"); ver != "" {
		osInfo = fmt.Sprintf("macOS %s (%s)", ver, runtime.GOARCH)
	}

	uptime := "0m"
	if tv, err := unix.SysctlTimeval("kern.boottime"); err == nil && tv != nil && tv.Sec > 0 && now.Unix() >= tv.Sec {
		uptime = formatUptimeSeconds(uint64(now.Unix() - tv.Sec))
	}

	memTotal, _ := unix.SysctlUint64("hw.memsize")
	var memUsed uint64
	var memPct float64
	if vmOut := runQuickDarwinCmd(ctx, "vm_stat"); vmOut != "" {
		pageSize := uint64(os.Getpagesize())
		memUsed, memPct = parseDarwinVMStat(vmOut, pageSize, memTotal)
	}

	var loadAvg [3]float64
	if loadOut := runQuickDarwinCmd(ctx, "sysctl", "-n", "vm.loadavg"); loadOut != "" {
		loadAvg = parseDarwinLoadAvg(loadOut)
	}

	topProcs := []types.ProcessInfo{}
	var cpuPct float64
	if psOut := runQuickDarwinCmd(ctx, "ps", "-Ao", "pid,pcpu,pmem,comm", "-r"); psOut != "" {
		topProcs, cpuPct = parseDarwinPSOutput(psOut, cores)
	}

	return types.ServerMetrics{
		HostID:        hostID,
		Timestamp:     now.Unix(),
		Hostname:      hostname,
		OSInfo:        osInfo,
		Uptime:        uptime,
		CPUPct:        cpuPct,
		CPUCores:      cores,
		LoadAvg:       loadAvg,
		MemTotalBytes: memTotal,
		MemUsedBytes:  memUsed,
		MemUsedPct:    memPct,
		Disks:         collectRootDiskStatfs(),
		TopProcesses:  topProcs,
	}, nil
}

func runQuickDarwinCmd(ctx context.Context, name string, args ...string) string {
	cmdCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	out, err := exec.CommandContext(cmdCtx, name, args...).Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(out))
}
