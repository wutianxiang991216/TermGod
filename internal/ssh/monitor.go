package ssh

import (
	"bytes"
	"context"
	"fmt"
	"path"
	"strconv"
	"strings"
	"time"

	"termgod/internal/types"
)

const remoteMetricsScript = `echo "===TG_HOST==="
hostname 2>/dev/null
uname -sr 2>/dev/null
nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 1
echo "===TG_UPTIME==="
cat /proc/uptime 2>/dev/null
echo "===TG_LOAD==="
cat /proc/loadavg 2>/dev/null
echo "===TG_STAT==="
head -n 1 /proc/stat 2>/dev/null
echo "===TG_MEM==="
cat /proc/meminfo 2>/dev/null
echo "===TG_NET==="
cat /proc/net/dev 2>/dev/null
echo "===TG_DF==="
df -kP 2>/dev/null
echo "===TG_PS==="
ps -eo pid,pcpu,pmem,comm --sort=-pcpu 2>/dev/null | head -n 9`

type monitorSample struct {
	at       time.Time
	cpuTotal uint64
	cpuIdle  uint64
	netRx    uint64
	netTx    uint64
}

// CollectServerMetrics collects agentless real-time CPU, memory, network, disk,
// and top process metrics for either the local machine ("__local__" / "") or a
// saved SSH host ID.
func (m *Manager) CollectServerMetrics(ctx context.Context, hostID string) (types.ServerMetrics, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if hostID == "" || hostID == "__local__" {
		return m.collectLocalMetrics(ctx, "__local__")
	}

	if m.hostLookup == nil {
		return types.ServerMetrics{}, fmt.Errorf("ssh: host %q requested but host lookup is nil", hostID)
	}
	host, ok := m.hostLookup(hostID)
	if !ok {
		return types.ServerMetrics{}, fmt.Errorf("ssh: host %q not found", hostID)
	}
	if host.ID == "" {
		host.ID = hostID
	}

	runCtx := ctx
	var cancel context.CancelFunc
	if _, hasDeadline := ctx.Deadline(); !hasDeadline {
		runCtx, cancel = context.WithTimeout(ctx, 15*time.Second)
		defer cancel()
	}

	client, err := m.GetOrDialClient(runCtx, host)
	if err != nil {
		return types.ServerMetrics{}, fmt.Errorf("ssh: dial monitor host %q: %w", hostID, err)
	}

	sess, err := client.NewSession()
	if err != nil {
		return types.ServerMetrics{}, fmt.Errorf("ssh: open monitor session on %q: %w", hostID, err)
	}
	defer sess.Close()

	var stdout bytes.Buffer
	sess.Stdout = &stdout

	done := make(chan error, 1)
	go func() {
		done <- sess.Run(remoteMetricsScript)
	}()

	select {
	case runErr := <-done:
		if runErr != nil && stdout.Len() == 0 {
			return types.ServerMetrics{}, fmt.Errorf("ssh: collect metrics on %q: %w", hostID, runErr)
		}
	case <-runCtx.Done():
		_ = sess.Close()
		return types.ServerMetrics{}, fmt.Errorf("ssh: collect metrics on %q: %w", hostID, runCtx.Err())
	}

	now := time.Now()
	prev, hasPrev := m.getMonitorSample(hostID)
	var prevPtr *monitorSample
	if hasPrev {
		prevPtr = &prev
	}
	metrics, nextSample := parseRemoteMetricsOutput(hostID, stdout.String(), now, prevPtr)
	if metrics.Hostname == "" {
		if host.Label != "" {
			metrics.Hostname = host.Label
		} else {
			metrics.Hostname = host.Address
		}
	}
	m.setMonitorSample(hostID, nextSample)
	return metrics, nil
}

func (m *Manager) getMonitorSample(key string) (monitorSample, bool) {
	m.monitorMu.Lock()
	defer m.monitorMu.Unlock()
	if m.monitorSamples == nil {
		return monitorSample{}, false
	}
	s, ok := m.monitorSamples[key]
	return s, ok
}

func (m *Manager) setMonitorSample(key string, sample monitorSample) {
	m.monitorMu.Lock()
	defer m.monitorMu.Unlock()
	if m.monitorSamples == nil {
		m.monitorSamples = make(map[string]monitorSample)
	}
	m.monitorSamples[key] = sample
}

func parseRemoteMetricsOutput(hostID, raw string, now time.Time, prev *monitorSample) (types.ServerMetrics, monitorSample) {
	out := types.ServerMetrics{
		HostID:       hostID,
		Timestamp:    now.Unix(),
		CPUCores:     1,
		Disks:        []types.DiskUsage{},
		TopProcesses: []types.ProcessInfo{},
	}
	sample := monitorSample{at: now}

	sections := splitMetricSections(raw)

	if sec, ok := sections["TG_HOST"]; ok {
		lines := nonEmptyLines(sec)
		if len(lines) >= 1 {
			out.Hostname = lines[0]
		}
		if len(lines) >= 2 {
			out.OSInfo = lines[1]
		}
		if len(lines) >= 3 {
			if cores, err := strconv.Atoi(lines[2]); err == nil && cores > 0 {
				out.CPUCores = cores
			}
		}
	}

	if sec, ok := sections["TG_UPTIME"]; ok {
		fields := strings.Fields(sec)
		if len(fields) >= 1 {
			if upSec, err := strconv.ParseFloat(fields[0], 64); err == nil && upSec >= 0 {
				out.Uptime = formatUptimeSeconds(uint64(upSec))
			}
		}
	}

	if sec, ok := sections["TG_LOAD"]; ok {
		fields := strings.Fields(sec)
		for i := 0; i < 3 && i < len(fields); i++ {
			if v, err := strconv.ParseFloat(fields[i], 64); err == nil {
				out.LoadAvg[i] = v
			}
		}
	}

	if sec, ok := sections["TG_STAT"]; ok {
		if total, idle, okStat := parseProcStatLine(sec); okStat {
			sample.cpuTotal = total
			sample.cpuIdle = idle
			if prev != nil && prev.cpuTotal > 0 && total > prev.cpuTotal {
				deltaTotal := total - prev.cpuTotal
				var deltaIdle uint64
				if idle >= prev.cpuIdle {
					deltaIdle = idle - prev.cpuIdle
				}
				if deltaIdle > deltaTotal {
					deltaIdle = deltaTotal
				}
				out.CPUPct = clampPercent(float64(deltaTotal-deltaIdle) / float64(deltaTotal) * 100.0)
			}
		}
	}

	if sec, ok := sections["TG_MEM"]; ok {
		parseProcMeminfo(sec, &out)
	}

	if sec, ok := sections["TG_NET"]; ok {
		rx, tx := parseProcNetDev(sec)
		sample.netRx = rx
		sample.netTx = tx
		if prev != nil && !prev.at.IsZero() {
			elapsed := now.Sub(prev.at).Seconds()
			if elapsed > 0 {
				if rx >= prev.netRx {
					out.NetRxBytesPerS = float64(rx-prev.netRx) / elapsed
				}
				if tx >= prev.netTx {
					out.NetTxBytesPerS = float64(tx-prev.netTx) / elapsed
				}
			}
		}
	}

	if sec, ok := sections["TG_DF"]; ok {
		out.Disks = parseDFOutput(sec)
	}

	if sec, ok := sections["TG_PS"]; ok {
		out.TopProcesses = parsePSOutput(sec)
	}

	return out, sample
}

func splitMetricSections(raw string) map[string]string {
	sections := make(map[string]string)
	var currentKey string
	var buf strings.Builder

	flush := func() {
		if currentKey != "" {
			sections[currentKey] = buf.String()
		}
		buf.Reset()
	}

	for _, line := range strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "===") && strings.HasSuffix(trimmed, "===") && len(trimmed) > 6 {
			flush()
			currentKey = strings.Trim(trimmed, "=")
			continue
		}
		if currentKey != "" {
			buf.WriteString(line)
			buf.WriteByte('\n')
		}
	}
	flush()
	return sections
}

func nonEmptyLines(s string) []string {
	var lines []string
	for _, line := range strings.Split(s, "\n") {
		if t := strings.TrimSpace(line); t != "" {
			lines = append(lines, t)
		}
	}
	return lines
}

func parseProcStatLine(sec string) (total, idle uint64, ok bool) {
	for _, line := range strings.Split(sec, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 5 || fields[0] != "cpu" {
			continue
		}
		var vals []uint64
		for _, f := range fields[1:] {
			v, err := strconv.ParseUint(f, 10, 64)
			if err != nil {
				break
			}
			vals = append(vals, v)
			total += v
		}
		if len(vals) < 4 {
			return 0, 0, false
		}
		idle = vals[3]
		if len(vals) >= 5 {
			idle += vals[4] // idle + iowait
		}
		return total, idle, true
	}
	return 0, 0, false
}

func parseProcMeminfo(sec string, out *types.ServerMetrics) {
	values := make(map[string]uint64)
	for _, line := range strings.Split(sec, "\n") {
		k, rest, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		fields := strings.Fields(rest)
		if len(fields) == 0 {
			continue
		}
		v, err := strconv.ParseUint(fields[0], 10, 64)
		if err != nil {
			continue
		}
		values[strings.TrimSpace(k)] = v * 1024
	}

	memTotal := values["MemTotal"]
	out.MemTotalBytes = memTotal

	avail, hasAvail := values["MemAvailable"]
	if !hasAvail {
		avail = values["MemFree"] + values["Buffers"] + values["Cached"]
	}
	if memTotal > avail {
		out.MemUsedBytes = memTotal - avail
	}
	if memTotal > 0 {
		out.MemUsedPct = clampPercent(float64(out.MemUsedBytes) / float64(memTotal) * 100.0)
	}

	swapTotal := values["SwapTotal"]
	swapFree := values["SwapFree"]
	out.SwapTotalBytes = swapTotal
	if swapTotal > swapFree {
		out.SwapUsedBytes = swapTotal - swapFree
	}
}

func parseProcNetDev(sec string) (rxTotal, txTotal uint64) {
	for _, line := range strings.Split(sec, "\n") {
		iface, rest, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		name := strings.TrimSpace(iface)
		if name == "" || name == "lo" {
			continue
		}
		fields := strings.Fields(rest)
		if len(fields) < 9 {
			continue
		}
		rx, err1 := strconv.ParseUint(fields[0], 10, 64)
		tx, err2 := strconv.ParseUint(fields[8], 10, 64)
		if err1 == nil && err2 == nil {
			rxTotal += rx
			txTotal += tx
		}
	}
	return rxTotal, txTotal
}

func parseDFOutput(sec string) []types.DiskUsage {
	disks := []types.DiskUsage{}
	seenMounts := make(map[string]bool)

	for _, line := range strings.Split(sec, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 6 {
			continue
		}
		if strings.EqualFold(fields[0], "Filesystem") {
			continue
		}
		fs := fields[0]
		if isPseudoFS(fs) {
			continue
		}
		totalKB, err1 := strconv.ParseUint(fields[1], 10, 64)
		usedKB, err2 := strconv.ParseUint(fields[2], 10, 64)
		if err1 != nil || err2 != nil || totalKB == 0 {
			continue
		}
		mount := strings.Join(fields[5:], " ")
		if seenMounts[mount] {
			continue
		}
		seenMounts[mount] = true

		totalBytes := totalKB * 1024
		usedBytes := usedKB * 1024
		usedPct := clampPercent(float64(usedBytes) / float64(totalBytes) * 100.0)
		disks = append(disks, types.DiskUsage{
			Mount:      mount,
			Filesystem: fs,
			TotalBytes: totalBytes,
			UsedBytes:  usedBytes,
			UsedPct:    usedPct,
		})
	}
	return disks
}

func isPseudoFS(fs string) bool {
	switch fs {
	case "tmpfs", "devtmpfs", "udev", "overlay", "squashfs", "none", "shm", "cgmfs":
		return true
	}
	return strings.HasPrefix(fs, "udev") || strings.HasPrefix(fs, "devfs")
}

func parsePSOutput(sec string) []types.ProcessInfo {
	procs := []types.ProcessInfo{}
	for _, line := range strings.Split(sec, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 4 {
			continue
		}
		if strings.EqualFold(fields[0], "PID") {
			continue
		}
		pid, err := strconv.Atoi(fields[0])
		if err != nil {
			continue
		}
		cpuPct, _ := strconv.ParseFloat(fields[1], 64)
		memPct, _ := strconv.ParseFloat(fields[2], 64)
		cmd := strings.Join(fields[3:], " ")
		procs = append(procs, types.ProcessInfo{
			PID:     pid,
			Name:    path.Base(cmd),
			CPUPct:  cpuPct,
			MemPct:  memPct,
			Command: cmd,
		})
		if len(procs) >= 8 {
			break
		}
	}
	return procs
}

func formatUptimeSeconds(sec uint64) string {
	days := sec / 86400
	hours := (sec % 86400) / 3600
	mins := (sec % 3600) / 60
	switch {
	case days > 0:
		return fmt.Sprintf("%dd %dh %dm", days, hours, mins)
	case hours > 0:
		return fmt.Sprintf("%dh %dm", hours, mins)
	default:
		return fmt.Sprintf("%dm", mins)
	}
}

func clampPercent(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 100 {
		return 100
	}
	return v
}

func parseDarwinVMStat(raw string, pageSize, memTotal uint64) (memUsed uint64, memPct float64) {
	if pageSize == 0 {
		pageSize = 4096
	}
	var active, wired, compressed uint64

	for _, line := range strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n") {
		if idx := strings.Index(line, "page size of "); idx >= 0 {
			rest := line[idx+len("page size of "):]
			fields := strings.Fields(rest)
			if len(fields) > 0 {
				if parsedPS, err := strconv.ParseUint(fields[0], 10, 64); err == nil && parsedPS > 0 {
					pageSize = parsedPS
				}
			}
		}

		k, v, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		key := strings.Trim(strings.TrimSpace(k), `"`)
		valStr := strings.TrimSuffix(strings.TrimSpace(v), ".")
		val, err := strconv.ParseUint(valStr, 10, 64)
		if err != nil {
			continue
		}

		switch key {
		case "Pages active":
			active = val
		case "Pages wired down":
			wired = val
		case "Pages occupied by compressor":
			compressed = val
		}
	}

	memUsed = (active + wired + compressed) * pageSize
	if memTotal > 0 {
		if memUsed > memTotal {
			memUsed = memTotal
		}
		memPct = clampPercent(float64(memUsed) / float64(memTotal) * 100.0)
	}
	return memUsed, memPct
}

func parseDarwinLoadAvg(raw string) [3]float64 {
	var load [3]float64
	cleaned := strings.NewReplacer("{", " ", "}", " ").Replace(raw)
	fields := strings.Fields(cleaned)
	for i := 0; i < 3 && i < len(fields); i++ {
		if v, err := strconv.ParseFloat(fields[i], 64); err == nil {
			load[i] = v
		}
	}
	return load
}

func parseDarwinPSOutput(raw string, cpuCores int) ([]types.ProcessInfo, float64) {
	if cpuCores <= 0 {
		cpuCores = 1
	}
	procs := []types.ProcessInfo{}
	var sumCPU float64

	for _, line := range strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n") {
		fields := strings.Fields(line)
		if len(fields) < 4 || strings.EqualFold(fields[0], "PID") {
			continue
		}
		pid, err := strconv.Atoi(fields[0])
		if err != nil {
			continue
		}
		cpuVal, _ := strconv.ParseFloat(fields[1], 64)
		memVal, _ := strconv.ParseFloat(fields[2], 64)
		sumCPU += cpuVal

		if len(procs) < 8 {
			cmd := strings.Join(fields[3:], " ")
			procs = append(procs, types.ProcessInfo{
				PID:     pid,
				Name:    path.Base(cmd),
				CPUPct:  cpuVal,
				MemPct:  memVal,
				Command: cmd,
			})
		}
	}

	cpuPct := clampPercent(sumCPU / float64(cpuCores))
	return procs, cpuPct
}
