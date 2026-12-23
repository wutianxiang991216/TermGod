package nettools

import (
	"context"
	"errors"
	"fmt"
	"net"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"termgod/internal/types"
)

const (
	maxPortScanCount       = 256
	portScanConcurrency    = 32
	defaultCommonPortsSpec = "21,22,23,25,53,80,443,1433,3306,3389,5432,6379,8080,9200,27017"
)

var wellKnownServices = map[int]string{
	20:    "FTP-Data",
	21:    "FTP",
	22:    "SSH",
	23:    "Telnet",
	25:    "SMTP",
	53:    "DNS",
	80:    "HTTP",
	110:   "POP3",
	143:   "IMAP",
	443:   "HTTPS",
	445:   "SMB",
	465:   "SMTPS",
	587:   "SMTP-Sub",
	993:   "IMAPS",
	995:   "POP3S",
	1433:  "MSSQL",
	1521:  "Oracle",
	2049:  "NFS",
	2181:  "ZooKeeper",
	2375:  "Docker",
	2376:  "Docker-TLS",
	3000:  "HTTP-Dev",
	3306:  "MySQL",
	3389:  "RDP",
	5000:  "Registry",
	5432:  "PostgreSQL",
	5672:  "AMQP",
	5900:  "VNC",
	6379:  "Redis",
	6443:  "K8s-API",
	8000:  "HTTP-Alt",
	8080:  "HTTP-Proxy",
	8443:  "HTTPS-Alt",
	9000:  "MinIO",
	9090:  "Prometheus",
	9092:  "Kafka",
	9200:  "Elasticsearch",
	11211: "Memcached",
	27017: "MongoDB",
}

// TCPPing measures TCP handshake reachability and RTT latency in milliseconds
// without requiring privileged ICMP sockets.
func TCPPing(ctx context.Context, host string, port, timeoutMs int) types.PingResult {
	if ctx == nil {
		ctx = context.Background()
	}
	host = strings.TrimSpace(host)
	ts := time.Now().UnixMilli()
	if host == "" {
		return types.PingResult{Host: host, Port: port, Error: "host is required", Timestamp: ts}
	}
	if port <= 0 || port > 65535 {
		return types.PingResult{Host: host, Port: port, Error: fmt.Sprintf("invalid port %d", port), Timestamp: ts}
	}
	if timeoutMs <= 0 {
		timeoutMs = 3000
	}

	addr := net.JoinHostPort(host, strconv.Itoa(port))
	dialer := net.Dialer{Timeout: time.Duration(timeoutMs) * time.Millisecond}

	start := time.Now()
	conn, err := dialer.DialContext(ctx, "tcp", addr)
	rttMs := float64(time.Since(start).Microseconds()) / 1000.0
	if err != nil {
		return types.PingResult{
			Host:      host,
			Port:      port,
			Reachable: false,
			RTTMs:     rttMs,
			Error:     err.Error(),
			Timestamp: ts,
		}
	}
	_ = conn.Close()
	return types.PingResult{
		Host:      host,
		Port:      port,
		Reachable: true,
		RTTMs:     rttMs,
		Timestamp: ts,
	}
}

// PortScan concurrently scans TCP ports described by portsSpec (e.g.
// "22,80,443,8000-8010", capped at 256 ports) on host.
func PortScan(ctx context.Context, host, portsSpec string, timeoutMs int) ([]types.PortScanResult, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	host = strings.TrimSpace(host)
	if host == "" {
		return nil, errors.New("nettools: host is required")
	}
	if timeoutMs <= 0 {
		timeoutMs = 1000
	}

	ports, err := parsePortsSpec(portsSpec)
	if err != nil {
		return nil, err
	}

	results := make([]types.PortScanResult, len(ports))
	sem := make(chan struct{}, portScanConcurrency)
	dialTimeout := time.Duration(timeoutMs) * time.Millisecond
	var wg sync.WaitGroup

	for idx, p := range ports {
		wg.Add(1)
		go func(i, port int) {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-ctx.Done():
				results[i] = types.PortScanResult{Port: port, Service: serviceForPort(port)}
				return
			}

			addr := net.JoinHostPort(host, strconv.Itoa(port))
			dialer := net.Dialer{Timeout: dialTimeout}
			start := time.Now()
			conn, dialErr := dialer.DialContext(ctx, "tcp", addr)
			rttMs := float64(time.Since(start).Microseconds()) / 1000.0
			open := dialErr == nil
			if conn != nil {
				_ = conn.Close()
			}
			results[i] = types.PortScanResult{
				Port:    port,
				Open:    open,
				Service: serviceForPort(port),
				RTTMs:   rttMs,
			}
		}(idx, p)
	}

	wg.Wait()
	sort.Slice(results, func(i, j int) bool {
		return results[i].Port < results[j].Port
	})
	return results, nil
}

func parsePortsSpec(spec string) ([]int, error) {
	trimmed := strings.TrimSpace(spec)
	if trimmed == "" {
		trimmed = defaultCommonPortsSpec
	}

	seen := make(map[int]bool)
	ports := make([]int, 0, 32)
	addPort := func(p int) bool {
		if seen[p] {
			return true
		}
		if len(ports) >= maxPortScanCount {
			return false
		}
		seen[p] = true
		ports = append(ports, p)
		return true
	}

	for _, part := range strings.Split(trimmed, ",") {
		token := strings.TrimSpace(part)
		if token == "" {
			continue
		}
		if startStr, endStr, isRange := strings.Cut(token, "-"); isRange {
			startPort, err1 := strconv.Atoi(strings.TrimSpace(startStr))
			endPort, err2 := strconv.Atoi(strings.TrimSpace(endStr))
			if err1 != nil || err2 != nil || startPort <= 0 || endPort > 65535 || startPort > endPort {
				return nil, fmt.Errorf("nettools: invalid port range %q", token)
			}
			for p := startPort; p <= endPort; p++ {
				if !addPort(p) {
					break
				}
			}
			continue
		}

		p, err := strconv.Atoi(token)
		if err != nil || p <= 0 || p > 65535 {
			return nil, fmt.Errorf("nettools: invalid port %q", token)
		}
		if !addPort(p) {
			break
		}
	}

	if len(ports) == 0 {
		return nil, errors.New("nettools: no valid ports specified")
	}
	return ports, nil
}

func serviceForPort(port int) string {
	if svc, ok := wellKnownServices[port]; ok {
		return svc
	}
	return ""
}

// DNSLookup concurrently resolves A, AAAA, CNAME, MX, TXT, and NS records for host.
func DNSLookup(ctx context.Context, host string) (types.DNSLookupResult, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	host = strings.TrimSpace(host)
	if host == "" {
		return types.DNSLookupResult{}, errors.New("nettools: host is required")
	}

	start := time.Now()
	res := types.DNSLookupResult{
		Host: host,
		A:    []string{},
		AAAA: []string{},
		MX:   []string{},
		TXT:  []string{},
		NS:   []string{},
	}

	var mu sync.Mutex
	var wg sync.WaitGroup
	r := net.DefaultResolver

	wg.Add(6)
	go func() {
		defer wg.Done()
		if ips, err := r.LookupIP(ctx, "ip4", host); err == nil {
			list := make([]string, 0, len(ips))
			for _, ip := range ips {
				list = append(list, ip.String())
			}
			sort.Strings(list)
			mu.Lock()
			res.A = list
			mu.Unlock()
		}
	}()
	go func() {
		defer wg.Done()
		if ips, err := r.LookupIP(ctx, "ip6", host); err == nil {
			list := make([]string, 0, len(ips))
			for _, ip := range ips {
				list = append(list, ip.String())
			}
			sort.Strings(list)
			mu.Lock()
			res.AAAA = list
			mu.Unlock()
		}
	}()
	go func() {
		defer wg.Done()
		if cname, err := r.LookupCNAME(ctx, host); err == nil {
			mu.Lock()
			res.CNAME = strings.TrimSuffix(cname, ".")
			mu.Unlock()
		}
	}()
	go func() {
		defer wg.Done()
		if mxs, err := r.LookupMX(ctx, host); err == nil {
			sort.Slice(mxs, func(i, j int) bool {
				return mxs[i].Pref < mxs[j].Pref
			})
			list := make([]string, 0, len(mxs))
			for _, mx := range mxs {
				list = append(list, fmt.Sprintf("%d %s", mx.Pref, strings.TrimSuffix(mx.Host, ".")))
			}
			mu.Lock()
			res.MX = list
			mu.Unlock()
		}
	}()
	go func() {
		defer wg.Done()
		if txts, err := r.LookupTXT(ctx, host); err == nil {
			mu.Lock()
			res.TXT = txts
			mu.Unlock()
		}
	}()
	go func() {
		defer wg.Done()
		if nss, err := r.LookupNS(ctx, host); err == nil {
			list := make([]string, 0, len(nss))
			for _, ns := range nss {
				list = append(list, strings.TrimSuffix(ns.Host, "."))
			}
			sort.Strings(list)
			mu.Lock()
			res.NS = list
			mu.Unlock()
		}
	}()

	wg.Wait()
	res.DurationMs = time.Since(start).Milliseconds()
	return res, nil
}

// LocalInterfaces enumerates local OS network adapters with MAC, IPv4, IPv6, and up state.
func LocalInterfaces() ([]types.LocalNetworkInterface, error) {
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil, fmt.Errorf("nettools: list interfaces: %w", err)
	}

	out := make([]types.LocalNetworkInterface, 0, len(ifaces))
	for _, iface := range ifaces {
		entry := types.LocalNetworkInterface{
			Name: iface.Name,
			MAC:  iface.HardwareAddr.String(),
			IPv4: []string{},
			IPv6: []string{},
			IsUp: iface.Flags&net.FlagUp != 0,
		}
		if addrs, addrErr := iface.Addrs(); addrErr == nil {
			for _, a := range addrs {
				var ip net.IP
				switch v := a.(type) {
				case *net.IPNet:
					ip = v.IP
				case *net.IPAddr:
					ip = v.IP
				}
				if ip == nil {
					continue
				}
				if ip4 := ip.To4(); ip4 != nil {
					entry.IPv4 = append(entry.IPv4, ip4.String())
				} else {
					entry.IPv6 = append(entry.IPv6, ip.String())
				}
			}
		}
		out = append(out, entry)
	}
	return out, nil
}
