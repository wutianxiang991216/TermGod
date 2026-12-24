//go:build windows

package updater

import (
	"archive/zip"
	"bytes"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func buildTestZip(t *testing.T, entries map[string][]byte) string {
	t.Helper()
	zipPath := filepath.Join(t.TempDir(), "test-update.zip")
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, content := range entries {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatalf("zip create %s: %v", name, err)
		}
		if _, err := w.Write(content); err != nil {
			t.Fatalf("zip write %s: %v", name, err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatalf("zip close: %v", err)
	}
	if err := os.WriteFile(zipPath, buf.Bytes(), 0o644); err != nil {
		t.Fatalf("write zip: %v", err)
	}
	return zipPath
}

func TestExtractExeFromZip(t *testing.T) {
	validPE := append([]byte{'M', 'Z'}, bytes.Repeat([]byte{0x90}, 2048)...)
	zipPath := buildTestZip(t, map[string][]byte{
		"nested/TermGod.exe": validPE,
		"README.txt":         []byte("hello"),
	})

	stageDir := filepath.Join(t.TempDir(), "staged")
	gotPath, err := extractExeFromZip(zipPath, stageDir)
	if err != nil {
		t.Fatalf("extractExeFromZip failed: %v", err)
	}
	if filepath.Base(gotPath) != "TermGod.exe" {
		t.Fatalf("expected TermGod.exe, got %q", gotPath)
	}
	raw, err := os.ReadFile(gotPath)
	if err != nil || len(raw) != len(validPE) {
		t.Fatalf("extracted payload mismatch: len=%d err=%v", len(raw), err)
	}

	// Reject zip without exe
	noExeZip := buildTestZip(t, map[string][]byte{"notes.txt": []byte("no binary")})
	if _, err := extractExeFromZip(noExeZip, filepath.Join(t.TempDir(), "staged2")); err == nil {
		t.Fatal("expected error when archive contains no exe")
	}

	// Reject invalid PE header
	badPEZip := buildTestZip(t, map[string][]byte{"TermGod.exe": bytes.Repeat([]byte{'X'}, 2048)})
	if _, err := extractExeFromZip(badPEZip, filepath.Join(t.TempDir(), "staged3")); err == nil {
		t.Fatal("expected error for invalid PE header")
	}

	// Reject path traversal
	if err := validateZipEntryName("../evil.exe"); err == nil {
		t.Fatal("expected zip-slip error for ../ path")
	}
}

func TestBuildScriptsEscapeUnicodeAndParseInPowerShell(t *testing.T) {
	tmp := t.TempDir()
	unicodeDir := filepath.Join(tmp, "测试 O'Brien 目录", "TermGod")
	targetExe := filepath.Join(unicodeDir, "TermGod.exe")
	stagedExe := filepath.Join(tmp, "staged", "TermGod.exe")
	installerExe := filepath.Join(tmp, "TermGod-0.1.2-windows-amd64-setup.exe")

	portableScriptPath := filepath.Join(tmp, "apply-portable-update.ps1")
	portableBody := buildPortableSwapScript(4242, stagedExe, targetExe, filepath.Dir(stagedExe), portableScriptPath)
	if err := writeUTF8BOMFile(portableScriptPath, portableBody); err != nil {
		t.Fatalf("write portable script: %v", err)
	}
	rawPortable, err := os.ReadFile(portableScriptPath)
	if err != nil || !bytes.HasPrefix(rawPortable, []byte{0xEF, 0xBB, 0xBF}) {
		t.Fatalf("expected UTF-8 BOM in portable script")
	}
	if !strings.Contains(portableBody, "O''Brien") || !strings.Contains(portableBody, "测试") {
		t.Fatalf("expected escaped apostrophe and Unicode path in portable script:\n%s", portableBody)
	}

	nsisScriptPath := filepath.Join(tmp, "apply-nsis-update.ps1")
	nsisBody := buildNSISUpgradeScript(4242, installerExe, unicodeDir+`\`, targetExe, nsisScriptPath)
	if err := writeUTF8BOMFile(nsisScriptPath, nsisBody); err != nil {
		t.Fatalf("write nsis script: %v", err)
	}
	if !strings.Contains(nsisBody, "'/S /D=' + $installDir") {
		t.Fatalf("expected unquoted NSIS /S /D= parameter in nsis script:\n%s", nsisBody)
	}
	if strings.Contains(nsisBody, `TermGod\'`) {
		t.Fatalf("expected trailing backslash trimmed from installDir:\n%s", nsisBody)
	}

	// Verify both scripts parse cleanly with PowerShell 5.1 AST parser.
	psCmd := `$ErrorActionPreference = 'Stop'
foreach ($p in @(` + psQuote(portableScriptPath) + `, ` + psQuote(nsisScriptPath) + `)) {
  $tokens = $null; $errors = $null
  [void][System.Management.Automation.Language.Parser]::ParseFile($p, [ref]$tokens, [ref]$errors)
  if ($errors.Count -gt 0) {
    throw ($errors | Out-String)
  }
}`
	out, err := exec.Command(systemPowerShellPath(), "-NoProfile", "-Command", psCmd).CombinedOutput()
	if err != nil {
		t.Fatalf("PowerShell AST parse failed: %v\n%s", err, string(out))
	}
}
