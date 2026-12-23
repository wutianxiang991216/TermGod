package ssh

import (
	"context"
	"encoding/binary"
	"errors"
	"io"
	"math"
	"net"
	"strconv"
	"strings"
	"testing"
	"time"

	gossh "golang.org/x/crypto/ssh"

	"termgod/internal/types"
)

func TestParseLinuxProcMetricsAndDeltas(t *testing.T) {
	sample1 := `===TG_HOST===
prod-api-01
Ubuntu 24.04 LTS
8
===TG_UPTIME===
274320.55 12345.00
===TG_LOAD===
0.42 0.38 0.31 2/418 9912
===TG_STAT===
cpu  1000 100 300 8500 100 0 0 0 0 0
===TG_MEM===
MemTotal:       16384000 kB
MemFree:         2048000 kB
MemAvailable:   10240000 kB
SwapTotal:       2097152 kB
SwapFree:        1572864 kB
===TG_NET===
Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 1000000   1000    0    0    0     0          0         0  1000000   1000    0    0    0     0       0          0
  eth0: 5000000   4000    0    0    0     0          0         0  2000000   3000    0    0    0     0       0          0
===TG_DF===
Filesystem     1024-blocks     Used Available Capacity Mounted on
/dev/sda1        104857600 41943040  62914560      40% /
tmpfs              8192000     1024   8190976       1% /run
/dev/sdb1        209715200 10485760 199229440       5% /data
===TG_PS===
  PID %CPU %MEM COMMAND
 1234 18.5  4.2 /usr/bin/node
  888  3.1  1.5 postgres
`

	// Second snapshot 2 seconds later:
	// CPU total: 10000 -> 10400 (+400), idle+iowait: 8600 -> 8900 (+300) => 25.0% CPU
	// Net eth0 rx: 5000000 -> 5200000 (+200KB in 2s = 100KB/s), tx: 2000000 -> 2100000 (+100KB in 2s = 50KB/s)
	sample2 := strings.ReplaceAll(sample1,
		"cpu  1000 100 300 8500 100 0 0 0 0 0",
		"cpu  1200 100 200 8800 100 0 0 0 0 0",
	)
	sample2 = strings.ReplaceAll(sample2,
		"eth0: 5000000   4000    0    0    0     0          0         0  2000000",
		"eth0: 5200000   4200    0    0    0     0          0         0  2100000",
	)

	t0 := time.Unix(1700000000, 0)
	m1, s1 := parseRemoteMetricsOutput("h1", sample1, t0, nil)
	if m1.Hostname != "prod-api-01" || m1.OSInfo != "Ubuntu 24.04 LTS" || m1.CPUCores != 8 {
		t.Fatalf("unexpected host info: %+v", m1)
	}
	if m1.Uptime != "3d 4h 12m" {
		t.Fatalf("expected uptime 3d 4h 12m, got %q", m1.Uptime)
	}
	if m1.LoadAvg != [3]float64{0.42, 0.38, 0.31} {
		t.Fatalf("unexpected loadavg: %+v", m1.LoadAvg)
	}
	if m1.MemTotalBytes != 16384000*1024 || m1.MemUsedBytes != (16384000-10240000)*1024 {
		t.Fatalf("unexpected memory calculation: total=%d used=%d", m1.MemTotalBytes, m1.MemUsedBytes)
	}
	if m1.SwapTotalBytes != 2097152*1024 || m1.SwapUsedBytes != (2097152-1572864)*1024 {
		t.Fatalf("unexpected swap calculation: total=%d used=%d", m1.SwapTotalBytes, m1.SwapUsedBytes)
	}
	if len(m1.Disks) != 2 || m1.Disks[0].Mount != "/" || m1.Disks[1].Mount != "/data" {
		t.Fatalf("expected 2 non-tmpfs disks, got %+v", m1.Disks)
	}
	if len(m1.TopProcesses) != 2 || m1.TopProcesses[0].PID != 1234 || m1.TopProcesses[0].Name != "node" {
		t.Fatalf("unexpected top processes: %+v", m1.TopProcesses)
	}

	t1 := t0.Add(2 * time.Second)
	m2, _ := parseRemoteMetricsOutput("h1", sample2, t1, &s1)
	if math.Abs(m2.CPUPct-25.0) > 0.01 {
		t.Fatalf("expected delta CPUPct ~25.0, got %.3f", m2.CPUPct)
	}
	if math.Abs(m2.NetRxBytesPerS-100000.0) > 0.1 || math.Abs(m2.NetTxBytesPerS-50000.0) > 0.1 {
		t.Fatalf("expected net rx=100000 tx=50000 B/s, got rx=%.2f tx=%.2f", m2.NetRxBytesPerS, m2.NetTxBytesPerS)
	}
}

func TestCollectLocalMetrics(t *testing.T) {
	mgr := NewManager(nil, nil, nil, nil)
	defer mgr.CloseAll()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	m, err := mgr.CollectServerMetrics(ctx, "__local__")
	if err != nil {
		t.Fatalf("CollectServerMetrics(__local__) failed: %v", err)
	}
	if m.Hostname == "" {
		t.Fatal("expected non-empty local hostname")
	}
	if m.CPUCores <= 0 {
		t.Fatalf("expected CPUCores > 0, got %d", m.CPUCores)
	}
	if m.MemTotalBytes == 0 {
		t.Fatalf("expected MemTotalBytes > 0, got %d", m.MemTotalBytes)
	}
	if len(m.Disks) == 0 {
		t.Fatal("expected at least one local disk entry")
	}
	if m.CPUPct < 0 || m.CPUPct > 100 {
		t.Fatalf("expected valid CPUPct in [0,100], got %.2f", m.CPUPct)
	}

	// Second call computes delta cleanly without delay
	m2, err := mgr.CollectServerMetrics(ctx, "__local__")
	if err != nil {
		t.Fatalf("second CollectServerMetrics(__local__) failed: %v", err)
	}
	if m2.CPUPct < 0 || m2.CPUPct > 100 {
		t.Fatalf("expected valid second CPUPct in [0,100], got %.2f", m2.CPUPct)
	}
}

type execHandler func(cmd string, ch gossh.Channel) uint32

func startExecSSHServer(t *testing.T, handler execHandler) (types.Host, string) {
	t.Helper()
	hostKey, _ := generateEd25519Signer(t)
	fp := gossh.FingerprintSHA256(hostKey.PublicKey())

	cfg := &gossh.ServerConfig{
		PasswordCallback: func(_ gossh.ConnMetadata, pass []byte) (*gossh.Permissions, error) {
			if string(pass) == "pw" {
				return nil, nil
			}
			return nil, errors.New("bad password")
		},
	}
	cfg.AddHostKey(hostKey)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen exec ssh: %v", err)
	}
	t.Cleanup(func() { _ = ln.Close() })

	go func() {
		for {
			nc, err := ln.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				sc, chans, reqs, err := gossh.NewServerConn(c, cfg)
				if err != nil {
					_ = c.Close()
					return
				}
				defer sc.Close()
				go gossh.DiscardRequests(reqs)
				for newChan := range chans {
					if newChan.ChannelType() != "session" {
						_ = newChan.Reject(gossh.UnknownChannelType, "unknown")
						continue
					}
					ch, reqCh, err := newChan.Accept()
					if err != nil {
						continue
					}
					go func(channel gossh.Channel, requests <-chan *gossh.Request) {
						defer channel.Close()
						for req := range requests {
							if req.Type == "exec" && len(req.Payload) >= 4 {
								cmdLen := int(binary.BigEndian.Uint32(req.Payload[:4]))
								cmd := string(req.Payload[4 : 4+cmdLen])
								if req.WantReply {
									_ = req.Reply(true, nil)
								}
								code := handler(cmd, channel)
								var st [4]byte
								binary.BigEndian.PutUint32(st[:], code)
								_, _ = channel.SendRequest("exit-status", false, st[:])
								return
							}
							if req.WantReply {
								_ = req.Reply(false, nil)
							}
						}
					}(ch, reqCh)
				}
			}(nc)
		}
	}()

	tcpAddr := ln.Addr().(*net.TCPAddr)
	host := types.Host{
		Address:  "127.0.0.1",
		Port:     tcpAddr.Port,
		Username: "ops",
		AuthType: "password",
		Password: "pw",
	}
	return host, fp
}

func TestBatchExecAndRemoteMetricsOverSSH(t *testing.T) {
	h1, fp1 := startExecSSHServer(t, func(cmd string, ch gossh.Channel) uint32 {
		if strings.Contains(cmd, "===TG_HOST===") {
			_, _ = io.WriteString(ch, "===TG_HOST===\nhost-one\nLinux 6.8\n4\n===TG_MEM===\nMemTotal: 1000 kB\nMemAvailable: 500 kB\n")
			return 0
		}
		if strings.Contains(cmd, "slow") {
			time.Sleep(3 * time.Second)
			return 0
		}
		_, _ = io.WriteString(ch, "out-1:"+cmd)
		_, _ = io.WriteString(ch.Stderr(), "warn-1")
		return 0
	})
	h1.ID = "h1"
	h1.Label = "Host One"

	h2, fp2 := startExecSSHServer(t, func(cmd string, ch gossh.Channel) uint32 {
		_, _ = io.WriteString(ch, "out-2")
		_, _ = io.WriteString(ch.Stderr(), "err-2")
		return 17
	})
	h2.ID = "h2"
	h2.Label = "Host Two"

	kh := newTestKnownHostStore()
	_, _ = kh.SaveKnownHost(types.KnownHost{HostPort: net.JoinHostPort(h1.Address, strconv.Itoa(h1.Port)), Fingerprint: fp1})
	_, _ = kh.SaveKnownHost(types.KnownHost{HostPort: net.JoinHostPort(h2.Address, strconv.Itoa(h2.Port)), Fingerprint: fp2})

	hosts := map[string]types.Host{"h1": h1, "h2": h2}
	mgr := NewManager(func(id string) (types.Host, bool) {
		h, ok := hosts[id]
		return h, ok
	}, nil, kh, nil)
	defer mgr.CloseAll()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// Remote metrics over SSH
	rm, err := mgr.CollectServerMetrics(ctx, "h1")
	if err != nil {
		t.Fatalf("CollectServerMetrics remote failed: %v", err)
	}
	if rm.Hostname != "host-one" || rm.CPUCores != 4 || rm.MemTotalBytes != 1000*1024 {
		t.Fatalf("unexpected remote metrics: %+v", rm)
	}

	// Concurrent BatchExec capturing stdout, stderr, non-zero exit code, and missing host
	res := mgr.BatchExec(ctx, []string{"h1", "h2", "missing"}, "uname -a", 5)
	if len(res) != 3 {
		t.Fatalf("expected 3 results, got %d", len(res))
	}
	if res[0].HostID != "h1" || res[0].Stdout != "out-1:uname -a" || res[0].Stderr != "warn-1" || res[0].ExitCode != 0 || res[0].Error != "" {
		t.Fatalf("unexpected result[0]: %+v", res[0])
	}
	if res[1].HostID != "h2" || res[1].Stdout != "out-2" || res[1].Stderr != "err-2" || res[1].ExitCode != 17 || res[1].Error != "" {
		t.Fatalf("unexpected result[1]: %+v", res[1])
	}
	if res[2].HostID != "missing" || res[2].Error == "" || res[2].ExitCode != -1 {
		t.Fatalf("expected missing host error result, got %+v", res[2])
	}

	// Timeout enforcement
	timeoutRes := mgr.BatchExec(ctx, []string{"h1"}, "slow", 1)
	if len(timeoutRes) != 1 || timeoutRes[0].Error == "" || timeoutRes[0].ExitCode != -1 {
		t.Fatalf("expected timeout error result, got %+v", timeoutRes)
	}
}

func TestParseDarwinLocalMetricHelpers(t *testing.T) {
	vmSample := `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               10000.
Pages active:                             200000.
Pages inactive:                           100000.
Pages wired down:                         50000.
Pages occupied by compressor:             25000.
`
	const memTotal uint64 = 16 * 1024 * 1024 * 1024 // 16 GiB
	used, pct := parseDarwinVMStat(vmSample, 4096, memTotal)
	wantUsed := uint64(200000+50000+25000) * 16384
	if used != wantUsed {
		t.Fatalf("expected macOS vm_stat used=%d, got %d", wantUsed, used)
	}
	wantPct := float64(wantUsed) / float64(memTotal) * 100.0
	if math.Abs(pct-wantPct) > 0.01 {
		t.Fatalf("expected macOS memPct ~%.3f, got %.3f", wantPct, pct)
	}

	load := parseDarwinLoadAvg("{ 1.23 0.98 0.85 }")
	if load != [3]float64{1.23, 0.98, 0.85} {
		t.Fatalf("unexpected macOS loadavg: %+v", load)
	}

	psSample := `  PID  %CPU %MEM COMM
 4321  80.0  3.5 /Applications/TermGod.app/Contents/MacOS/TermGod
  999  20.0  1.0 /usr/libexec/logd
`
	procs, cpuPct := parseDarwinPSOutput(psSample, 4)
	if len(procs) != 2 || procs[0].PID != 4321 || procs[0].Name != "TermGod" {
		t.Fatalf("unexpected macOS ps procs: %+v", procs)
	}
	if math.Abs(cpuPct-25.0) > 0.01 {
		t.Fatalf("expected macOS cpuPct 25.0, got %.3f", cpuPct)
	}
}
