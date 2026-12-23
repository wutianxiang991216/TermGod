package telnet

import (
	"bytes"
	"context"
	"io"
	"net"
	"testing"
	"time"
)

func TestTelnetIACNAWSResizeAndEscaping(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen telnet mock: %v", err)
	}
	defer ln.Close()

	nawsCh := make(chan [2]int, 4)
	willNAWS := make(chan struct{}, 1)
	wontUnknown := make(chan byte, 1)
	dontUnknown := make(chan byte, 1)

	go func() {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer conn.Close()

		// Send initial IAC negotiations: DO NAWS, DO 99 (unknown), WILL 88 (unknown), plus banner + escaped 0xFF
		_, _ = conn.Write([]byte{
			iac, do, optNAWS,
			iac, do, 99,
			iac, will, 88,
		})
		_, _ = conn.Write([]byte("HELLO_"))
		_, _ = conn.Write([]byte{iac, iac}) // escaped literal 0xFF
		_, _ = conn.Write([]byte("_WORLD\r\n"))

		buf := make([]byte, 4096)
		var acc []byte
		for {
			n, rErr := conn.Read(buf)
			if n > 0 {
				acc = append(acc, buf[:n]...)
				for len(acc) > 0 {
					if acc[0] != iac {
						_, _ = conn.Write(acc[:1])
						acc = acc[1:]
						continue
					}
					if len(acc) < 2 {
						break
					}
					if acc[1] == iac {
						_, _ = conn.Write([]byte("GOT_FF"))
						acc = acc[2:]
						continue
					}
					if len(acc) < 3 {
						break
					}
					if acc[1] == will && acc[2] == optNAWS {
						select {
						case willNAWS <- struct{}{}:
						default:
						}
						acc = acc[3:]
						continue
					}
					if acc[1] == wont {
						select {
						case wontUnknown <- acc[2]:
						default:
						}
						acc = acc[3:]
						continue
					}
					if acc[1] == dont {
						select {
						case dontUnknown <- acc[2]:
						default:
						}
						acc = acc[3:]
						continue
					}
					if acc[1] == sb && acc[2] == optNAWS {
						seIdx := bytes.Index(acc[3:], []byte{iac, se})
						if seIdx < 0 {
							break
						}
						payload := acc[3 : 3+seIdx]
						// Unescape any 0xFF 0xFF
						var unesc []byte
						for i := 0; i < len(payload); i++ {
							unesc = append(unesc, payload[i])
							if payload[i] == iac && i+1 < len(payload) && payload[i+1] == iac {
								i++
							}
						}
						if len(unesc) == 4 {
							cols := int(unesc[0])<<8 | int(unesc[1])
							rows := int(unesc[2])<<8 | int(unesc[3])
							nawsCh <- [2]int{cols, rows}
						}
						acc = acc[3+seIdx+2:]
						continue
					}
					acc = acc[3:]
				}
			}
			if rErr != nil {
				return
			}
		}
	}()

	addr := ln.Addr().(*net.TCPAddr)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	sess, err := Open(ctx, "127.0.0.1", addr.Port, 100, 32)
	if err != nil {
		t.Fatalf("Open telnet failed: %v", err)
	}
	defer sess.Close()

	// Read banner (with IAC stripped and 0xFF 0xFF unescaped to single 0xFF)
	wantBanner := append(append([]byte("HELLO_"), 0xFF), []byte("_WORLD\r\n")...)
	gotBanner := make([]byte, len(wantBanner))
	if _, err := io.ReadFull(sess, gotBanner); err != nil {
		t.Fatalf("ReadFull banner failed: %v", err)
	}
	if !bytes.Equal(gotBanner, wantBanner) {
		t.Fatalf("banner mismatch: got %v want %v", gotBanner, wantBanner)
	}

	// Verify WILL NAWS, WONT 99, DONT 88, and initial NAWS (100x32)
	select {
	case <-willNAWS:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for WILL NAWS")
	}
	if opt := <-wontUnknown; opt != 99 {
		t.Fatalf("expected WONT 99, got %d", opt)
	}
	if opt := <-dontUnknown; opt != 88 {
		t.Fatalf("expected DONT 88, got %d", opt)
	}
	if dims := <-nawsCh; dims != [2]int{100, 32} {
		t.Fatalf("expected initial NAWS [100 32], got %v", dims)
	}

	// Verify Resize sends updated NAWS frame
	if err := sess.Resize(132, 45); err != nil {
		t.Fatalf("Resize failed: %v", err)
	}
	if dims := <-nawsCh; dims != [2]int{132, 45} {
		t.Fatalf("expected resized NAWS [132 45], got %v", dims)
	}

	// Verify Write escapes 0xFF and echoes plain text
	n, err := sess.Write([]byte{'a', 0xFF, 'b'})
	if err != nil || n != 3 {
		t.Fatalf("Write failed: n=%d err=%v", n, err)
	}

	echoBuf := make([]byte, 8)
	if _, err := io.ReadFull(sess, echoBuf); err != nil {
		t.Fatalf("ReadFull echo failed: %v", err)
	}
	if string(echoBuf) != "aGOT_FFb" {
		t.Fatalf("expected echoed %q, got %q", "aGOT_FFb", string(echoBuf))
	}

	_ = sess.Close()
	code, wErr := sess.Wait()
	if code != 0 || wErr != nil {
		t.Fatalf("expected clean Wait()=(0,nil), got (%d, %v)", code, wErr)
	}
}
