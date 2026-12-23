package sftp

import (
	"bytes"
	"context"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"os"
	"path"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"termgod/internal/ssh"
	"termgod/internal/types"
)

func makeTinyPNG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 2, 2))
	img.Set(0, 0, color.RGBA{R: 10, G: 132, B: 255, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	return buf.Bytes()
}

func TestPreviewLocalFormatsAndWriteLocalTextFile(t *testing.T) {
	dir := t.TempDir()
	mgr := NewManager(nil, nil, nil)

	// 1. Directory rejection
	if _, err := mgr.PreviewLocalFile(dir); err == nil {
		t.Fatal("expected error previewing a directory")
	}

	// 2. Code file (.go)
	goPath := filepath.Join(dir, "main.go")
	goSrc := "package main\n\nfunc main() {\n\tprintln(\"hi\")\n}\n"
	if err := mgr.WriteLocalTextFile(goPath, goSrc); err != nil {
		t.Fatalf("WriteLocalTextFile failed: %v", err)
	}
	resGo, err := mgr.PreviewLocalFile(goPath)
	if err != nil {
		t.Fatalf("PreviewLocalFile go failed: %v", err)
	}
	if resGo.Kind != "code" || resGo.Language != "go" || resGo.Content != goSrc || resGo.LineCount != 5 || !resGo.Editable || resGo.Truncated {
		t.Fatalf("unexpected go preview: %+v", resGo)
	}

	// Overwrite via WriteLocalTextFile
	goSrc2 := "package main\nfunc ok() {}\n"
	if err := mgr.WriteLocalTextFile(goPath, goSrc2); err != nil {
		t.Fatalf("WriteLocalTextFile overwrite failed: %v", err)
	}
	resGo2, err := mgr.PreviewLocalFile(goPath)
	if err != nil || resGo2.Content != goSrc2 || resGo2.LineCount != 2 {
		t.Fatalf("unexpected overwritten go preview: %+v (err=%v)", resGo2, err)
	}

	// 3. Markdown
	mdPath := filepath.Join(dir, "README.md")
	mdSrc := "# Title\n\n- item 1\n- item 2"
	if err := os.WriteFile(mdPath, []byte(mdSrc), 0o644); err != nil {
		t.Fatal(err)
	}
	resMD, err := mgr.PreviewLocalFile(mdPath)
	if err != nil {
		t.Fatalf("PreviewLocalFile md failed: %v", err)
	}
	if resMD.Kind != "markdown" || resMD.Language != "markdown" || resMD.LineCount != 4 || !resMD.Editable {
		t.Fatalf("unexpected markdown preview: %+v", resMD)
	}

	// 4. JSON
	jsonPath := filepath.Join(dir, "config.json")
	jsonSrc := `{"name":"termgod","port":22}`
	if err := os.WriteFile(jsonPath, []byte(jsonSrc), 0o644); err != nil {
		t.Fatal(err)
	}
	resJSON, err := mgr.PreviewLocalFile(jsonPath)
	if err != nil {
		t.Fatalf("PreviewLocalFile json failed: %v", err)
	}
	if resJSON.Kind != "json" || resJSON.Language != "json" || resJSON.MimeType != "application/json" || resJSON.Content != jsonSrc || !resJSON.Editable {
		t.Fatalf("unexpected json preview: %+v", resJSON)
	}

	// 5. PNG Image
	pngBytes := makeTinyPNG(t)
	pngPath := filepath.Join(dir, "icon.png")
	if err := os.WriteFile(pngPath, pngBytes, 0o644); err != nil {
		t.Fatal(err)
	}
	resPNG, err := mgr.PreviewLocalFile(pngPath)
	if err != nil {
		t.Fatalf("PreviewLocalFile png failed: %v", err)
	}
	if resPNG.Kind != "image" || resPNG.MimeType != "image/png" || resPNG.Editable {
		t.Fatalf("unexpected png preview metadata: %+v", resPNG)
	}
	decodedPNG, err := base64.StdEncoding.DecodeString(resPNG.Base64Data)
	if err != nil || !bytes.Equal(decodedPNG, pngBytes) {
		t.Fatalf("png base64 payload mismatch (err=%v)", err)
	}

	// 6. SVG Image + UTF-8 source
	svgSrc := `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="6"/></svg>`
	svgPath := filepath.Join(dir, "badge.svg")
	if err := os.WriteFile(svgPath, []byte(svgSrc), 0o644); err != nil {
		t.Fatal(err)
	}
	resSVG, err := mgr.PreviewLocalFile(svgPath)
	if err != nil {
		t.Fatalf("PreviewLocalFile svg failed: %v", err)
	}
	if resSVG.Kind != "image" || resSVG.MimeType != "image/svg+xml" || resSVG.Content != svgSrc || !resSVG.Editable {
		t.Fatalf("unexpected svg preview: %+v", resSVG)
	}
	decodedSVG, err := base64.StdEncoding.DecodeString(resSVG.Base64Data)
	if err != nil || string(decodedSVG) != svgSrc {
		t.Fatalf("svg base64 mismatch: %q (err=%v)", string(decodedSVG), err)
	}

	// 7. PDF
	pdfBytes := []byte("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n")
	pdfPath := filepath.Join(dir, "doc.pdf")
	if err := os.WriteFile(pdfPath, pdfBytes, 0o644); err != nil {
		t.Fatal(err)
	}
	resPDF, err := mgr.PreviewLocalFile(pdfPath)
	if err != nil {
		t.Fatalf("PreviewLocalFile pdf failed: %v", err)
	}
	if resPDF.Kind != "pdf" || resPDF.MimeType != "application/pdf" || resPDF.Editable {
		t.Fatalf("unexpected pdf preview: %+v", resPDF)
	}
	decodedPDF, err := base64.StdEncoding.DecodeString(resPDF.Base64Data)
	if err != nil || !bytes.Equal(decodedPDF, pdfBytes) {
		t.Fatalf("pdf base64 mismatch (err=%v)", err)
	}

	// 8. Binary hex dump (ELF header + >4096 bytes truncation check)
	elfHeader := append([]byte{0x7f, 'E', 'L', 'F', 0x02, 0x01, 0x01, 0x00}, bytes.Repeat([]byte{0xaa}, 5000)...)
	binPath := filepath.Join(dir, "program.bin")
	if err := os.WriteFile(binPath, elfHeader, 0o644); err != nil {
		t.Fatal(err)
	}
	resBin, err := mgr.PreviewLocalFile(binPath)
	if err != nil {
		t.Fatalf("PreviewLocalFile bin failed: %v", err)
	}
	if resBin.Kind != "binary" || resBin.Editable || !resBin.Truncated {
		t.Fatalf("unexpected binary preview flags: kind=%s editable=%v truncated=%v", resBin.Kind, resBin.Editable, resBin.Truncated)
	}
	if !strings.HasPrefix(resBin.HexPreview, "00000000  7f 45 4c 46 02 01 01 00") || !strings.Contains(resBin.HexPreview, "|.ELF....") {
		t.Fatalf("unexpected hex dump format:\n%s", resBin.HexPreview[:minInt(len(resBin.HexPreview), 160)])
	}

	// 9. >2MB text truncation (including multi-byte UTF-8 boundary)
	bigUTF8 := strings.Repeat("你好世界abc\n", 260000) // >2MB
	bigPath := filepath.Join(dir, "server.log")
	if err := os.WriteFile(bigPath, []byte(bigUTF8), 0o644); err != nil {
		t.Fatal(err)
	}
	resBig, err := mgr.PreviewLocalFile(bigPath)
	if err != nil {
		t.Fatalf("PreviewLocalFile >2MB log failed: %v", err)
	}
	if resBig.Kind != "text" || resBig.Language != "log" || !resBig.Truncated || resBig.Editable {
		t.Fatalf("unexpected truncated log preview flags: kind=%s lang=%s trunc=%v edit=%v", resBig.Kind, resBig.Language, resBig.Truncated, resBig.Editable)
	}
	if len(resBig.Content) > truncatedTextHeadBytes || len(resBig.Content) < truncatedTextHeadBytes-8 {
		t.Fatalf("expected ~256KB head content, got %d bytes", len(resBig.Content))
	}

	// 10. Unknown extension containing NUL byte falls back to binary
	nulPath := filepath.Join(dir, "data.custom")
	if err := os.WriteFile(nulPath, []byte("abc\x00def"), 0o644); err != nil {
		t.Fatal(err)
	}
	resNul, err := mgr.PreviewLocalFile(nulPath)
	if err != nil || resNul.Kind != "binary" || resNul.Truncated || resNul.Editable {
		t.Fatalf("expected small NUL file to fall back to binary, got %+v (err=%v)", resNul, err)
	}
}

func TestPreviewRemoteFileOverSFTP(t *testing.T) {
	remoteRoot := t.TempDir()
	host, kh := startTestSFTPServer(t, remoteRoot)

	// Seed remote files
	if err := os.WriteFile(filepath.Join(remoteRoot, "Dockerfile"), []byte("FROM golang:1.27\nRUN echo ok\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	pngBytes := makeTinyPNG(t)
	if err := os.WriteFile(filepath.Join(remoteRoot, "logo.png"), pngBytes, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(remoteRoot, "blob.wasm"), []byte{0x00, 'a', 's', 'm', 0x01, 0x00, 0x00, 0x00}, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(remoteRoot, "folder"), 0o755); err != nil {
		t.Fatal(err)
	}

	lookup := func(id string) (types.Host, bool) {
		if id == host.ID {
			return host, true
		}
		return types.Host{}, false
	}
	sshMgr := ssh.NewManager(lookup, nil, kh, nil)
	defer sshMgr.CloseAll()

	sftpMgr := NewManager(sshMgr, lookup, nil)
	defer sftpMgr.CloseAll()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	listed, err := sftpMgr.ListRemoteDir(ctx, host.ID, "")
	if err != nil {
		t.Fatalf("ListRemoteDir failed: %v", err)
	}

	// Dockerfile
	dfRes, err := sftpMgr.PreviewRemoteFile(ctx, host.ID, path.Join(listed.Path, "Dockerfile"))
	if err != nil {
		t.Fatalf("PreviewRemoteFile Dockerfile failed: %v", err)
	}
	if dfRes.Kind != "code" || dfRes.Language != "dockerfile" || !dfRes.Editable || dfRes.LineCount != 2 {
		t.Fatalf("unexpected remote Dockerfile preview: %+v", dfRes)
	}

	// Remote PNG
	pngRes, err := sftpMgr.PreviewRemoteFile(ctx, host.ID, path.Join(listed.Path, "logo.png"))
	if err != nil {
		t.Fatalf("PreviewRemoteFile png failed: %v", err)
	}
	gotPNG, err := base64.StdEncoding.DecodeString(pngRes.Base64Data)
	if err != nil || pngRes.Kind != "image" || !bytes.Equal(gotPNG, pngBytes) {
		t.Fatalf("remote png mismatch: kind=%s err=%v", pngRes.Kind, err)
	}

	// Remote binary wasm
	wasmRes, err := sftpMgr.PreviewRemoteFile(ctx, host.ID, path.Join(listed.Path, "blob.wasm"))
	if err != nil {
		t.Fatalf("PreviewRemoteFile wasm failed: %v", err)
	}
	if wasmRes.Kind != "binary" || !strings.Contains(wasmRes.HexPreview, "|.asm....|") {
		t.Fatalf("unexpected remote wasm hex preview: %+v", wasmRes)
	}

	// Remote directory rejection
	if _, err := sftpMgr.PreviewRemoteFile(ctx, host.ID, path.Join(listed.Path, "folder")); err == nil {
		t.Fatal("expected error previewing remote directory")
	}
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}
