package vault

import (
	"crypto/rsa"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"

	"golang.org/x/crypto/ssh"

	"termgod/internal/types"
)

func TestFirstLaunchDefaultsAndQuickMode(t *testing.T) {
	dir := t.TempDir()
	vaultPath := filepath.Join(dir, "vault.tgod")

	mgr, err := NewManager(vaultPath)
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}

	st := mgr.State()
	if st.Locked {
		t.Fatalf("expected quick-mode vault to start unlocked")
	}
	if st.HasMasterPassword {
		t.Fatalf("expected quick-mode vault to have HasMasterPassword=false")
	}
	if st.VaultPath != vaultPath {
		t.Fatalf("VaultPath = %q, want %q", st.VaultPath, vaultPath)
	}

	if _, err := os.Stat(keyFilePathForVault(vaultPath)); err != nil {
		t.Fatalf("expected local keyfile alongside quick vault: %v", err)
	}

	snap, err := mgr.Snapshot()
	if err != nil {
		t.Fatalf("Snapshot failed: %v", err)
	}
	if len(snap.Hosts) != 0 || len(snap.Groups) != 0 || len(snap.Keys) != 0 ||
		len(snap.PortForwards) != 0 || len(snap.KnownHosts) != 0 {
		t.Fatalf("expected empty hosts/groups/keys/portForwards/knownHosts on first launch")
	}

	wantSnippets := []string{
		"System Info",
		"Disk Usage",
		"Top Processes",
		"Docker Containers",
		"Tail System Logs",
		"查看容器日志",
		"查找大文件",
		"检查端口占用",
	}
	if len(snap.Snippets) != len(wantSnippets) {
		t.Fatalf("got %d snippets, want %d", len(snap.Snippets), len(wantSnippets))
	}
	for i, want := range wantSnippets {
		if snap.Snippets[i].Name != want {
			t.Fatalf("snippet[%d].Name = %q, want %q", i, snap.Snippets[i].Name, want)
		}
	}
	for _, sn := range snap.Snippets[5:] {
		if !strings.Contains(sn.Command, "{{") {
			t.Fatalf("expected parameterized snippet %q to contain {{var:default}}, got %q", sn.Name, sn.Command)
		}
	}

	s := snap.Settings
	wantDef := types.DefaultAppSettings()
	if !reflect.DeepEqual(s, wantDef) {
		t.Fatalf("unexpected default AppSettings: %+v (want %+v)", s, wantDef)
	}
	if !s.HighlightEnabled || len(s.HighlightRules) != 5 {
		t.Fatalf("expected HighlightEnabled=true and 5 default HighlightRules, got enabled=%v len=%d",
			s.HighlightEnabled, len(s.HighlightRules))
	}
	if s.AIConfig.Provider != "deepseek" || s.AIConfig.Model != "deepseek-chat" {
		t.Fatalf("unexpected default AIConfig: %+v", s.AIConfig)
	}

	// Locking and unlocking in quick mode must work with empty password.
	if err := mgr.Lock(); err != nil {
		t.Fatalf("quick-mode Lock failed: %v", err)
	}
	if !mgr.State().Locked {
		t.Fatalf("expected quick-mode vault to be locked after Lock()")
	}
	if _, err := mgr.Snapshot(); !errors.Is(err, ErrVaultLocked) {
		t.Fatalf("Snapshot while locked in quick mode: got %v, want ErrVaultLocked", err)
	}
	if err := mgr.Unlock(""); err != nil {
		t.Fatalf("quick-mode Unlock(\"\") failed: %v", err)
	}
	if mgr.State().Locked {
		t.Fatalf("expected quick-mode vault to be unlocked after Unlock(\"\")")
	}
	if snapQuick, err := mgr.Snapshot(); err != nil || len(snapQuick.Snippets) != 8 {
		t.Fatalf("snapshot after quick-mode unlock mismatch: err=%v snippets=%d", err, len(snapQuick.Snippets))
	}

	raw, err := os.ReadFile(vaultPath)
	if err != nil {
		t.Fatalf("read vault file: %v", err)
	}
	if strings.Contains(string(raw), "journalctl") {
		t.Fatalf("vault file contains plaintext snippet command")
	}
	var env vaultEnvelope
	if err := json.Unmarshal(raw, &env); err != nil {
		t.Fatalf("unmarshal envelope: %v", err)
	}
	if env.Magic != vaultMagic || env.Version != vaultVersion || env.Mode != modeQuick {
		t.Fatalf("unexpected envelope header: %+v", env)
	}

	// Reopening quick-mode vault should succeed unlocked without password.
	mgr2, err := NewManager(vaultPath)
	if err != nil {
		t.Fatalf("reopen quick vault failed: %v", err)
	}
	if mgr2.State().Locked {
		t.Fatalf("reopened quick vault should be unlocked")
	}
	snap2, err := mgr2.Snapshot()
	if err != nil || len(snap2.Snippets) != 8 {
		t.Fatalf("reopened snapshot mismatch: err=%v snippets=%d", err, len(snap2.Snippets))
	}
}

func TestResolveDefaultVaultPath(t *testing.T) {
	p, err := resolveVaultPath("")
	if err != nil {
		t.Fatalf("resolveVaultPath(\"\") failed: %v", err)
	}
	if !strings.HasSuffix(p, filepath.Join("TermGod", "vault.tgod")) {
		t.Fatalf("unexpected default vault path: %q", p)
	}
}

func TestMasterPasswordLifecycleAndLockUnlock(t *testing.T) {
	dir := t.TempDir()
	vaultPath := filepath.Join(dir, "vault.tgod")

	mgr, err := NewManager(vaultPath)
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}

	saved, err := mgr.SaveHost(types.Host{
		Label:    "prod-db",
		Address:  "10.0.0.10",
		Port:     22,
		Username: "admin",
		AuthType: "password",
		Password: "secret-db-password",
	})
	if err != nil {
		t.Fatalf("SaveHost failed: %v", err)
	}

	if err := mgr.SetMasterPassword("", "MasterPass!123"); err != nil {
		t.Fatalf("SetMasterPassword(enable) failed: %v", err)
	}
	if _, err := os.Stat(keyFilePathForVault(vaultPath)); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected quick keyfile to be deleted in master mode, stat err=%v", err)
	}
	if st := mgr.State(); st.Locked || !st.HasMasterPassword {
		t.Fatalf("unexpected state after enabling master password: %+v", st)
	}

	raw, err := os.ReadFile(vaultPath)
	if err != nil {
		t.Fatalf("read master vault: %v", err)
	}
	if strings.Contains(string(raw), "secret-db-password") {
		t.Fatalf("master vault leaked plaintext host password")
	}

	// Reopening in master mode must start locked.
	reopened, err := NewManager(vaultPath)
	if err != nil {
		t.Fatalf("reopen master vault failed: %v", err)
	}
	if st := reopened.State(); !st.Locked || !st.HasMasterPassword {
		t.Fatalf("expected locked master vault on startup, got %+v", st)
	}
	if _, err := reopened.Snapshot(); !errors.Is(err, ErrVaultLocked) {
		t.Fatalf("Snapshot while locked: got %v, want ErrVaultLocked", err)
	}
	if _, ok := reopened.GetHost(saved.ID); ok {
		t.Fatalf("GetHost while locked should return false")
	}
	if kh := reopened.ListKnownHosts(); len(kh) != 0 {
		t.Fatalf("ListKnownHosts while locked should be empty")
	}

	if err := reopened.Unlock("wrong-pass"); !errors.Is(err, ErrInvalidPassword) {
		t.Fatalf("Unlock with wrong password: got %v, want ErrInvalidPassword", err)
	}
	if !reopened.State().Locked {
		t.Fatalf("vault should remain locked after wrong password")
	}

	if err := reopened.Unlock("MasterPass!123"); err != nil {
		t.Fatalf("Unlock failed: %v", err)
	}
	if reopened.State().Locked {
		t.Fatalf("vault should be unlocked")
	}
	gotHost, ok := reopened.GetHost(saved.ID)
	if !ok || gotHost.Password != "secret-db-password" {
		t.Fatalf("recovered host mismatch: ok=%v host=%+v", ok, gotHost)
	}

	if err := reopened.Lock(); err != nil {
		t.Fatalf("Lock failed: %v", err)
	}
	if !reopened.State().Locked {
		t.Fatalf("expected vault to be locked after Lock()")
	}
	if _, err := reopened.Snapshot(); !errors.Is(err, ErrVaultLocked) {
		t.Fatalf("Snapshot after Lock(): got %v, want ErrVaultLocked", err)
	}

	if err := reopened.Unlock("MasterPass!123"); err != nil {
		t.Fatalf("re-Unlock failed: %v", err)
	}
	if err := reopened.SetMasterPassword("wrong-current", "NewPass!456"); !errors.Is(err, ErrInvalidPassword) {
		t.Fatalf("SetMasterPassword with wrong current password: got %v", err)
	}
	if err := reopened.SetMasterPassword("MasterPass!123", "NewPass!456"); err != nil {
		t.Fatalf("SetMasterPassword(change) failed: %v", err)
	}

	_ = reopened.Lock()
	if err := reopened.Unlock("MasterPass!123"); !errors.Is(err, ErrInvalidPassword) {
		t.Fatalf("old password should fail after change, got %v", err)
	}
	if err := reopened.Unlock("NewPass!456"); err != nil {
		t.Fatalf("new password unlock failed: %v", err)
	}

	// Switch back to quick mode.
	if err := reopened.SetMasterPassword("NewPass!456", ""); err != nil {
		t.Fatalf("SetMasterPassword(disable) failed: %v", err)
	}
	if st := reopened.State(); st.Locked || st.HasMasterPassword {
		t.Fatalf("expected quick mode after clearing master password, got %+v", st)
	}
	quickAgain, err := NewManager(vaultPath)
	if err != nil {
		t.Fatalf("reopen after disabling master password failed: %v", err)
	}
	if quickAgain.State().Locked || quickAgain.State().HasMasterPassword {
		t.Fatalf("unexpected state after reopen: %+v", quickAgain.State())
	}
}

func TestExportAndImportEncrypted(t *testing.T) {
	dir := t.TempDir()
	src, err := NewManager(filepath.Join(dir, "src.tgod"))
	if err != nil {
		t.Fatalf("NewManager src: %v", err)
	}

	_, err = src.SaveHost(types.Host{
		Label:    "export-box",
		Address:  "export.internal.example",
		Port:     2222,
		Username: "ops",
		Tags:     []string{"prod", "eu"},
	})
	if err != nil {
		t.Fatalf("SaveHost: %v", err)
	}
	_, err = src.SaveSnippet(types.Snippet{Name: "Custom", Command: "whoami", Group: "Ops"})
	if err != nil {
		t.Fatalf("SaveSnippet: %v", err)
	}

	blob, err := src.ExportEncrypted("export-passphrase")
	if err != nil {
		t.Fatalf("ExportEncrypted: %v", err)
	}
	if strings.Contains(blob, "export.internal.example") {
		t.Fatalf("exported blob should be encrypted")
	}

	dst, err := NewManager(filepath.Join(dir, "dst.tgod"))
	if err != nil {
		t.Fatalf("NewManager dst: %v", err)
	}
	if err := dst.ImportEncrypted(blob, "wrong-passphrase"); !errors.Is(err, ErrInvalidPassword) {
		t.Fatalf("ImportEncrypted with wrong passphrase: got %v, want ErrInvalidPassword", err)
	}
	if err := dst.ImportEncrypted("not-valid-base64!!!", "export-passphrase"); err == nil {
		t.Fatalf("expected error on invalid base64 import")
	}
	if err := dst.ImportEncrypted(blob, "export-passphrase"); err != nil {
		t.Fatalf("ImportEncrypted failed: %v", err)
	}

	snap, err := dst.Snapshot()
	if err != nil {
		t.Fatalf("Snapshot dst: %v", err)
	}
	if len(snap.Hosts) != 1 || snap.Hosts[0].Address != "export.internal.example" || snap.Hosts[0].Port != 2222 {
		t.Fatalf("imported hosts mismatch: %+v", snap.Hosts)
	}
	if len(snap.Snippets) != 9 {
		t.Fatalf("expected 9 snippets after import, got %d", len(snap.Snippets))
	}
}

func TestVaultCRUD(t *testing.T) {
	dir := t.TempDir()
	vaultPath := filepath.Join(dir, "crud.tgod")
	mgr, err := NewManager(vaultPath)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}

	grp, err := mgr.SaveGroup(types.HostGroup{Name: "Prod", Color: "#FF453A"})
	if err != nil {
		t.Fatalf("SaveGroup: %v", err)
	}
	host, err := mgr.SaveHost(types.Host{
		Label:    "api-1",
		Address:  "10.1.2.3",
		Username: "deploy",
		GroupID:  grp.ID,
		Tags:     []string{"web"},
	})
	if err != nil {
		t.Fatalf("SaveHost: %v", err)
	}
	if host.Port != 22 || host.CreatedAt == "" || host.UpdatedAt == "" {
		t.Fatalf("host defaults not populated: %+v", host)
	}
	if err := mgr.MarkHostConnected(host.ID); err != nil {
		t.Fatalf("MarkHostConnected: %v", err)
	}
	gotHost, ok := mgr.GetHost(host.ID)
	if !ok || gotHost.LastConnectedAt == "" {
		t.Fatalf("expected LastConnectedAt to be updated: ok=%v host=%+v", ok, gotHost)
	}

	if err := mgr.DeleteGroup(grp.ID); err != nil {
		t.Fatalf("DeleteGroup: %v", err)
	}
	gotHost, _ = mgr.GetHost(host.ID)
	if gotHost.GroupID != "" {
		t.Fatalf("expected host GroupID cleared after group deletion, got %q", gotHost.GroupID)
	}
	if err := mgr.DeleteHost(host.ID); err != nil {
		t.Fatalf("DeleteHost: %v", err)
	}
	if _, ok := mgr.GetHost(host.ID); ok {
		t.Fatalf("host should be deleted")
	}

	key, err := mgr.SaveKey(types.SSHKey{Name: "Manual Key", KeyType: "ed25519", PublicKey: "ssh-ed25519 AAAA", PrivateKey: "PEM", Fingerprint: "SHA256:manual"})
	if err != nil {
		t.Fatalf("SaveKey: %v", err)
	}
	if gotKey, ok := mgr.GetKey(key.ID); !ok || gotKey.Name != "Manual Key" {
		t.Fatalf("GetKey mismatch: ok=%v key=%+v", ok, gotKey)
	}
	if err := mgr.DeleteKey(key.ID); err != nil {
		t.Fatalf("DeleteKey: %v", err)
	}
	if _, ok := mgr.GetKey(key.ID); ok {
		t.Fatalf("key should be deleted")
	}

	snip, err := mgr.SaveSnippet(types.Snippet{Name: "Check Mem", Command: "free -m"})
	if err != nil {
		t.Fatalf("SaveSnippet: %v", err)
	}
	if err := mgr.DeleteSnippet(snip.ID); err != nil {
		t.Fatalf("DeleteSnippet: %v", err)
	}

	pf, err := mgr.SavePortForward(types.PortForward{
		Name:          "PG",
		Type:          "local",
		HostID:        "h1",
		BindPort:      15432,
		TargetAddress: "127.0.0.1",
		TargetPort:    5432,
	})
	if err != nil {
		t.Fatalf("SavePortForward: %v", err)
	}
	if gotPF, ok := mgr.GetPortForward(pf.ID); !ok || gotPF.BindAddress != "127.0.0.1" {
		t.Fatalf("GetPortForward mismatch: ok=%v pf=%+v", ok, gotPF)
	}
	if err := mgr.DeletePortForward(pf.ID); err != nil {
		t.Fatalf("DeletePortForward: %v", err)
	}
	if _, ok := mgr.GetPortForward(pf.ID); ok {
		t.Fatalf("port forward should be deleted")
	}

	kh, err := mgr.SaveKnownHost(types.KnownHost{
		HostPort:    "example.com:22",
		KeyType:     "ssh-ed25519",
		Fingerprint: "SHA256:abc",
	})
	if err != nil {
		t.Fatalf("SaveKnownHost: %v", err)
	}
	// Upsert same HostPort should replace rather than duplicate.
	_, err = mgr.SaveKnownHost(types.KnownHost{
		HostPort:    "example.com:22",
		KeyType:     "ssh-ed25519",
		Fingerprint: "SHA256:xyz",
	})
	if err != nil {
		t.Fatalf("SaveKnownHost upsert: %v", err)
	}
	if list := mgr.ListKnownHosts(); len(list) != 1 || list[0].Fingerprint != "SHA256:xyz" {
		t.Fatalf("known hosts upsert mismatch: %+v", list)
	}
	if gotKH, ok := mgr.GetKnownHost("example.com:22"); !ok || gotKH.Fingerprint != "SHA256:xyz" {
		t.Fatalf("GetKnownHost mismatch: ok=%v kh=%+v", ok, gotKH)
	}
	if err := mgr.DeleteKnownHost(kh.ID); err != nil {
		t.Fatalf("DeleteKnownHost: %v", err)
	}
	if len(mgr.ListKnownHosts()) != 0 {
		t.Fatalf("expected known hosts empty")
	}

	customSettings := types.AppSettings{
		Appearance:       "dark",
		AccentColor:      "purple",
		TerminalTheme:    "tokyo-night",
		FontFamily:       "JetBrains Mono",
		FontSize:         15,
		LineHeight:       1.4,
		CursorStyle:      "block",
		CursorBlink:      false,
		Vibrancy:         false,
		Scrollback:       20000,
		DefaultShell:     "pwsh.exe",
		HighlightEnabled: false,
		HighlightRules:   types.DefaultHighlightRules(),
		AIConfig: types.AIConfig{
			Provider: "ollama",
			BaseURL:  "http://127.0.0.1:11434/v1",
			Model:    "qwen2.5-coder",
		},
		CloudSync: types.CloudSyncConfig{
			Provider: "webdav",
			Endpoint: "https://dav.example.com/termgod",
		},
	}
	savedSettings, err := mgr.SaveSettings(customSettings)
	if err != nil || !reflect.DeepEqual(savedSettings, customSettings) {
		t.Fatalf("SaveSettings mismatch: err=%v got=%+v", err, savedSettings)
	}

	reopened, err := NewManager(vaultPath)
	if err != nil {
		t.Fatalf("reopen crud vault: %v", err)
	}
	snap, err := reopened.Snapshot()
	if err != nil {
		t.Fatalf("Snapshot: %v", err)
	}
	if !reflect.DeepEqual(snap.Settings, customSettings) {
		t.Fatalf("persisted settings mismatch: got=%+v want=%+v", snap.Settings, customSettings)
	}
}

func TestGenerateSSHKey(t *testing.T) {
	mgr, err := NewManager(filepath.Join(t.TempDir(), "vault.tgod"))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}

	edKey, err := mgr.GenerateSSHKey("laptop-ed", "ed25519", "")
	if err != nil {
		t.Fatalf("GenerateSSHKey(ed25519) failed: %v", err)
	}
	if edKey.KeyType != "ed25519" || !strings.HasPrefix(edKey.Fingerprint, "SHA256:") {
		t.Fatalf("unexpected ed25519 metadata: %+v", edKey)
	}
	signer, err := ssh.ParsePrivateKey([]byte(edKey.PrivateKey))
	if err != nil {
		t.Fatalf("ParsePrivateKey(ed25519): %v", err)
	}
	if gotFP := ssh.FingerprintSHA256(signer.PublicKey()); gotFP != edKey.Fingerprint {
		t.Fatalf("fingerprint mismatch: got %q, want %q", edKey.Fingerprint, gotFP)
	}

	encKey, err := mgr.GenerateSSHKey("protected-ed", "ed25519", "key-secret")
	if err != nil {
		t.Fatalf("GenerateSSHKey(passphrase) failed: %v", err)
	}
	if _, err := ssh.ParsePrivateKey([]byte(encKey.PrivateKey)); err == nil {
		t.Fatalf("expected passphrase-protected key to require passphrase")
	}
	signerEnc, err := ssh.ParsePrivateKeyWithPassphrase([]byte(encKey.PrivateKey), []byte("key-secret"))
	if err != nil {
		t.Fatalf("ParsePrivateKeyWithPassphrase failed: %v", err)
	}
	if ssh.FingerprintSHA256(signerEnc.PublicKey()) != encKey.Fingerprint {
		t.Fatalf("encrypted key fingerprint mismatch")
	}

	rsaKey, err := mgr.GenerateSSHKey("deploy-rsa", "rsa", "")
	if err != nil {
		t.Fatalf("GenerateSSHKey(rsa) failed: %v", err)
	}
	rsaSigner, err := ssh.ParsePrivateKey([]byte(rsaKey.PrivateKey))
	if err != nil {
		t.Fatalf("ParsePrivateKey(rsa): %v", err)
	}
	cryptoPub := rsaSigner.PublicKey().(ssh.CryptoPublicKey).CryptoPublicKey().(*rsa.PublicKey)
	if cryptoPub.N.BitLen() != 4096 {
		t.Fatalf("expected RSA-4096, got %d bits", cryptoPub.N.BitLen())
	}

	if _, err := mgr.GenerateSSHKey("bad", "dsa", ""); err == nil {
		t.Fatalf("expected unsupported key type error")
	}
}

func TestImportLocalSSHKeys(t *testing.T) {
	dir := t.TempDir()
	sshDir := filepath.Join(dir, ".ssh")
	if err := os.MkdirAll(sshDir, 0o700); err != nil {
		t.Fatalf("mkdir .ssh: %v", err)
	}

	pub1, priv1, fp1, _, err := generateKeyPair("local1", "ed25519", "")
	if err != nil {
		t.Fatalf("generateKeyPair 1: %v", err)
	}
	pub2, priv2, fp2, _, err := generateKeyPair("local2", "ed25519", "pass")
	if err != nil {
		t.Fatalf("generateKeyPair 2: %v", err)
	}

	_ = os.WriteFile(filepath.Join(sshDir, "id_ed25519"), []byte(priv1), 0o600)
	_ = os.WriteFile(filepath.Join(sshDir, "id_ed25519.pub"), []byte(pub1+"\n"), 0o644)
	// Encrypted key without .pub tests OpenSSH v1 public header extraction.
	_ = os.WriteFile(filepath.Join(sshDir, "id_ed25519_enc"), []byte(priv2), 0o600)
	_ = os.WriteFile(filepath.Join(sshDir, "config"), []byte("Host *\n  User test\n"), 0o600)
	_ = os.WriteFile(filepath.Join(sshDir, "known_hosts"), []byte("example.com ssh-ed25519 AAAA\n"), 0o600)
	_ = os.WriteFile(filepath.Join(sshDir, "authorized_keys"), []byte(pub2+"\n"), 0o600)
	_ = os.WriteFile(filepath.Join(sshDir, "random_notes.txt"), []byte("not a key"), 0o600)

	mgr, err := NewManager(filepath.Join(dir, "vault.tgod"))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}

	n, err := mgr.ImportLocalSSHKeys(sshDir)
	if err != nil {
		t.Fatalf("ImportLocalSSHKeys: %v", err)
	}
	if n != 2 {
		t.Fatalf("imported %d keys, want 2", n)
	}

	// Second import must deduplicate by fingerprint.
	n2, err := mgr.ImportLocalSSHKeys(sshDir)
	if err != nil {
		t.Fatalf("second ImportLocalSSHKeys: %v", err)
	}
	if n2 != 0 {
		t.Fatalf("expected 0 keys on duplicate import, got %d", n2)
	}

	snap, _ := mgr.Snapshot()
	fps := []string{snap.Keys[0].Fingerprint, snap.Keys[1].Fingerprint}
	if !slices.Contains(fps, fp1) || !slices.Contains(fps, fp2) {
		t.Fatalf("imported fingerprints %v missing %q or %q", fps, fp1, fp2)
	}
}

func TestImportSSHConfig(t *testing.T) {
	dir := t.TempDir()
	sshDir := filepath.Join(dir, ".ssh")
	if err := os.MkdirAll(sshDir, 0o700); err != nil {
		t.Fatalf("mkdir .ssh: %v", err)
	}

	_, appPriv, appFP, _, err := generateKeyPair("app", "ed25519", "")
	if err != nil {
		t.Fatalf("generateKeyPair app: %v", err)
	}
	_, bastionPriv, bastionFP, _, err := generateKeyPair("bastion", "ed25519", "")
	if err != nil {
		t.Fatalf("generateKeyPair bastion: %v", err)
	}

	appKeyPath := filepath.Join(sshDir, "app_ed25519")
	bastionKeyPath := filepath.Join(sshDir, "bastion_ed25519")
	_ = os.WriteFile(appKeyPath, []byte(appPriv), 0o600)
	_ = os.WriteFile(bastionKeyPath, []byte(bastionPriv), 0o600)

	configText := fmt.Sprintf(`
# Global defaults should be skipped as a host entry
Host *
  User globaluser
  Port 22

Host *.internal
  User wilduser

# App host appears BEFORE bastion to test two-pass ProxyJump wiring
Host app-prod
  HostName 10.20.30.40
  Port 2222
  User deploy
  IdentityFile "%s"
  ProxyJump ops@bastion:22

Host bastion
  HostName bastion.acme.example
  User ops
  IdentityFile %s

Host missing-key-node
  HostName 192.168.10.25
  IdentityFile /does/not/exist/id_ed25519
`, appKeyPath, bastionKeyPath)

	cfgPath := filepath.Join(sshDir, "config")
	if err := os.WriteFile(cfgPath, []byte(configText), 0o600); err != nil {
		t.Fatalf("write config: %v", err)
	}

	mgr, err := NewManager(filepath.Join(dir, "vault.tgod"))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}

	count, err := mgr.ImportSSHConfig(cfgPath)
	if err != nil {
		t.Fatalf("ImportSSHConfig: %v", err)
	}
	if count != 3 {
		t.Fatalf("imported %d hosts, want 3", count)
	}

	// Second import must deduplicate.
	count2, err := mgr.ImportSSHConfig(cfgPath)
	if err != nil || count2 != 0 {
		t.Fatalf("second ImportSSHConfig: count=%d err=%v (want 0, nil)", count2, err)
	}

	snap, _ := mgr.Snapshot()
	if len(snap.Keys) != 2 {
		t.Fatalf("expected 2 imported keys, got %d", len(snap.Keys))
	}

	var appHost, bastionHost, missingKeyHost types.Host
	for _, h := range snap.Hosts {
		switch h.Label {
		case "app-prod":
			appHost = h
		case "bastion":
			bastionHost = h
		case "missing-key-node":
			missingKeyHost = h
		default:
			t.Fatalf("unexpected imported host %q", h.Label)
		}
	}

	if appHost.Address != "10.20.30.40" || appHost.Port != 2222 || appHost.Username != "deploy" {
		t.Fatalf("appHost fields mismatch: %+v", appHost)
	}
	if appHost.JumpHostID != bastionHost.ID || bastionHost.ID == "" {
		t.Fatalf("ProxyJump wiring mismatch: appHost.JumpHostID=%q bastion.ID=%q", appHost.JumpHostID, bastionHost.ID)
	}
	appKey, ok := mgr.GetKey(appHost.KeyID)
	if !ok || appKey.Fingerprint != appFP {
		t.Fatalf("appHost key wiring mismatch: ok=%v fp=%q want=%q", ok, appKey.Fingerprint, appFP)
	}
	bastionKey, ok := mgr.GetKey(bastionHost.KeyID)
	if !ok || bastionKey.Fingerprint != bastionFP {
		t.Fatalf("bastionHost key wiring mismatch: ok=%v fp=%q want=%q", ok, bastionKey.Fingerprint, bastionFP)
	}
	if missingKeyHost.KeyID != "" || missingKeyHost.AuthType != "agent" {
		t.Fatalf("expected missing key host to fall back to agent auth without KeyID: %+v", missingKeyHost)
	}
}

func TestVaultConcurrentAccess(t *testing.T) {
	mgr, err := NewManager(filepath.Join(t.TempDir(), "concurrent.tgod"))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}

	const workers = 8
	var wg sync.WaitGroup
	errs := make(chan error, workers*4)

	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			h, err := mgr.SaveHost(types.Host{
				Label:   fmt.Sprintf("host-%d", idx),
				Address: fmt.Sprintf("10.0.0.%d", idx+1),
			})
			if err != nil {
				errs <- err
				return
			}
			if _, ok := mgr.GetHost(h.ID); !ok {
				errs <- fmt.Errorf("missing saved host %s", h.ID)
			}
			if _, err := mgr.Snapshot(); err != nil {
				errs <- err
			}
			if _, err := mgr.SaveKnownHost(types.KnownHost{
				HostPort:    fmt.Sprintf("10.0.0.%d:22", idx+1),
				KeyType:     "ssh-ed25519",
				Fingerprint: fmt.Sprintf("SHA256:fp-%d", idx),
			}); err != nil {
				errs <- err
			}
		}(i)
	}
	wg.Wait()
	close(errs)

	for err := range errs {
		t.Fatalf("concurrent error: %v", err)
	}

	snap, err := mgr.Snapshot()
	if err != nil {
		t.Fatalf("Snapshot: %v", err)
	}
	if len(snap.Hosts) != workers || len(snap.KnownHosts) != workers {
		t.Fatalf("expected %d hosts and known hosts, got hosts=%d kh=%d",
			workers, len(snap.Hosts), len(snap.KnownHosts))
	}
}

func TestCommandHistoryAndLegacyVaultBackfill(t *testing.T) {
	dir := t.TempDir()
	vaultPath := filepath.Join(dir, "history.tgod")
	mgr, err := NewManager(vaultPath)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}

	// Blank and secret lines should be ignored.
	list, err := mgr.RecordCommandHistory("   ", "h1", "prod")
	if err != nil || len(list) != 0 {
		t.Fatalf("blank history should be ignored: len=%d err=%v", len(list), err)
	}
	list, err = mgr.RecordCommandHistory("export DB_PASSWORD=supersecret", "h1", "prod")
	if err != nil || len(list) != 0 {
		t.Fatalf("secret history should be ignored: len=%d err=%v", len(list), err)
	}

	// Recording and deduplication moves matching command to top and increments Count.
	if _, err := mgr.RecordCommandHistory("  docker ps  ", "h1", "prod-1"); err != nil {
		t.Fatalf("RecordCommandHistory 1: %v", err)
	}
	if _, err := mgr.RecordCommandHistory("df -h", "h1", "prod-1"); err != nil {
		t.Fatalf("RecordCommandHistory 2: %v", err)
	}
	list, err = mgr.RecordCommandHistory("docker ps", "h2", "prod-2")
	if err != nil {
		t.Fatalf("RecordCommandHistory dedup: %v", err)
	}
	if len(list) != 2 || list[0].Command != "docker ps" || list[0].Count != 2 || list[0].HostID != "h2" {
		t.Fatalf("unexpected dedup history: %+v", list)
	}

	// Exceeding 500 entries caps at 500.
	for i := 0; i < 510; i++ {
		if _, err := mgr.RecordCommandHistory(fmt.Sprintf("echo cmd-%03d", i), "h1", "prod-1"); err != nil {
			t.Fatalf("RecordCommandHistory bulk %d: %v", i, err)
		}
	}
	snap, err := mgr.Snapshot()
	if err != nil {
		t.Fatalf("Snapshot: %v", err)
	}
	if len(snap.CommandHistory) != 500 || snap.CommandHistory[0].Command != "echo cmd-509" {
		t.Fatalf("expected 500 capped entries with newest at top, got len=%d top=%q",
			len(snap.CommandHistory), snap.CommandHistory[0].Command)
	}

	if err := mgr.ClearCommandHistory(); err != nil {
		t.Fatalf("ClearCommandHistory: %v", err)
	}
	reopened, err := NewManager(vaultPath)
	if err != nil {
		t.Fatalf("reopen: %v", err)
	}
	if snap2, err := reopened.Snapshot(); err != nil || len(snap2.CommandHistory) != 0 {
		t.Fatalf("expected cleared history after reopen: err=%v len=%d", err, len(snap2.CommandHistory))
	}

	// Legacy JSON snapshot missing highlightEnabled should backfill default rules.
	legacyJSON := []byte(`{"hosts":[],"groups":[],"keys":[],"snippets":[],"portForwards":[],"knownHosts":[],"settings":{"appearance":"light","accentColor":"blue","terminalTheme":"apple-dark","fontFamily":"monospace","fontSize":13,"lineHeight":1.35,"cursorStyle":"bar","cursorBlink":true,"vibrancy":true,"scrollback":10000,"defaultShell":""}}`)
	legacySnap, err := unmarshalSnapshot(legacyJSON)
	if err != nil {
		t.Fatalf("unmarshalSnapshot legacy: %v", err)
	}
	if !legacySnap.Settings.HighlightEnabled || len(legacySnap.Settings.HighlightRules) != 5 {
		t.Fatalf("expected legacy vault backfill of HighlightEnabled & 5 rules, got enabled=%v len=%d",
			legacySnap.Settings.HighlightEnabled, len(legacySnap.Settings.HighlightRules))
	}
}
