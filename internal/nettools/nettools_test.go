package nettools

import (
	"context"
	"net"
	"strconv"
	"testing"
	"time"
)

func TestTCPPingAndPortScan(t *testing.T) {
	ln1, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen 1: %v", err)
	}
	defer ln1.Close()

	ln2, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen 2: %v", err)
	}
	defer ln2.Close()

	// Allocate and immediately close a port to verify unreachable probe.
	lnClosed, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen closed: %v", err)
	}
	closedPort := lnClosed.Addr().(*net.TCPAddr).Port
	_ = lnClosed.Close()

	p1 := ln1.Addr().(*net.TCPAddr).Port
	p2 := ln2.Addr().(*net.TCPAddr).Port

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Reachable ping
	resOK := TCPPing(ctx, "127.0.0.1", p1, 1500)
	if !resOK.Reachable || resOK.Error != "" || resOK.RTTMs < 0 {
		t.Fatalf("expected reachable TCPPing, got %+v", resOK)
	}

	// Unreachable ping
	resClosed := TCPPing(ctx, "127.0.0.1", closedPort, 500)
	if resClosed.Reachable || resClosed.Error == "" {
		t.Fatalf("expected closed port TCPPing failure, got %+v", resClosed)
	}

	// PortScan with list + range + 256 cap
	spec := strconv.Itoa(p1) + "," + strconv.Itoa(p2) + "," + strconv.Itoa(closedPort)
	scanRes, err := PortScan(ctx, "127.0.0.1", spec, 500)
	if err != nil {
		t.Fatalf("PortScan failed: %v", err)
	}
	if len(scanRes) != 3 {
		t.Fatalf("expected 3 scan results, got %d", len(scanRes))
	}
	openCount := 0
	for _, r := range scanRes {
		if r.Port == p1 || r.Port == p2 {
			if !r.Open {
				t.Fatalf("expected port %d open: %+v", r.Port, r)
			}
			openCount++
		} else if r.Port == closedPort && r.Open {
			t.Fatalf("expected port %d closed: %+v", r.Port, r)
		}
	}
	if openCount != 2 {
		t.Fatalf("expected 2 open ports, got %d", openCount)
	}

	// Verify 256-port cap
	ports, err := parsePortsSpec("1-300")
	if err != nil || len(ports) != 256 {
		t.Fatalf("expected 256 capped ports, got len=%d err=%v", len(ports), err)
	}

	// Verify well-known service mapping
	if svc := serviceForPort(22); svc != "SSH" {
		t.Fatalf("expected SSH for port 22, got %q", svc)
	}
}

func TestDNSLookupAndLocalInterfaces(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	dnsRes, err := DNSLookup(ctx, "localhost")
	if err != nil {
		t.Fatalf("DNSLookup(localhost) failed: %v", err)
	}
	if dnsRes.Host != "localhost" || (len(dnsRes.A) == 0 && len(dnsRes.AAAA) == 0) {
		t.Fatalf("expected A or AAAA records for localhost, got %+v", dnsRes)
	}

	ifaces, err := LocalInterfaces()
	if err != nil {
		t.Fatalf("LocalInterfaces failed: %v", err)
	}
	if len(ifaces) == 0 {
		t.Fatal("expected at least one local network interface")
	}
	foundLoopbackOrAddr := false
	for _, iface := range ifaces {
		if len(iface.IPv4) > 0 || len(iface.IPv6) > 0 {
			foundLoopbackOrAddr = true
			break
		}
	}
	if !foundLoopbackOrAddr {
		t.Fatalf("expected at least one interface with an IP address, got %+v", ifaces)
	}
}
