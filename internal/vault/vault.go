package vault

import (
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/ssh"

	"termgod/internal/types"
)

// Manager manages the encrypted local TermGod vault and provides thread-safe
// persistence for hosts, groups, SSH keys, snippets, port forwards, known hosts,
// and user preferences.
type Manager struct {
	mu                sync.RWMutex
	vaultPath         string
	locked            bool
	hasMasterPassword bool
	encKey            []byte
	salt              []byte
	kdf               argonParams
	snapshot          *types.VaultSnapshot
}

// NewManager opens an existing encrypted vault at vaultPath or creates a new
// default vault in quick mode if none exists. When vaultPath is empty, the
// default OS user config location (<UserConfigDir>/TermGod/vault.tgod) is used.
func NewManager(vaultPath string) (*Manager, error) {
	resolved, err := resolveVaultPath(vaultPath)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(resolved), 0o700); err != nil {
		return nil, fmt.Errorf("create vault directory: %w", err)
	}

	m := &Manager{
		vaultPath: resolved,
	}

	raw, err := os.ReadFile(resolved)
	if errors.Is(err, os.ErrNotExist) {
		if err := m.initFreshVault(); err != nil {
			return nil, err
		}
		return m, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read vault file: %w", err)
	}

	var env vaultEnvelope
	if err := json.Unmarshal(raw, &env); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrInvalidVault, err)
	}
	if err := validateEnvelope(env); err != nil {
		return nil, err
	}

	switch env.Mode {
	case modeQuick:
		if err := m.unlockQuickEnvelopeLocked(env); err != nil {
			return nil, fmt.Errorf("unlock quick vault: %w", err)
		}
		m.hasMasterPassword = false
		return m, nil

	case modeMaster:
		m.locked = true
		m.hasMasterPassword = true
		return m, nil

	default:
		return nil, fmt.Errorf("%w: unexpected vault mode %q", ErrInvalidVault, env.Mode)
	}
}

func resolveVaultPath(vaultPath string) (string, error) {
	if strings.TrimSpace(vaultPath) != "" {
		return filepath.Clean(vaultPath), nil
	}
	cfgDir, err := os.UserConfigDir()
	if err != nil {
		home, homeErr := os.UserHomeDir()
		if homeErr != nil {
			return "", fmt.Errorf("resolve config directory: %w", err)
		}
		return filepath.Join(home, ".termgod", "vault.tgod"), nil
	}
	return filepath.Join(cfgDir, "TermGod", "vault.tgod"), nil
}

func (m *Manager) initFreshVault() error {
	secret, err := loadOrCreateQuickKeyfile(keyFilePathForVault(m.vaultPath), true)
	if err != nil {
		return err
	}
	defer zeroBytes(secret)

	salt, err := randomBytes(saltSize)
	if err != nil {
		return err
	}
	kdf := argonParams{
		Time:    quickArgonTime,
		Memory:  quickArgonMemory,
		Threads: quickArgonThreads,
	}
	key := deriveKey(secret, salt, kdf)

	snap := defaultInitialSnapshot()
	if err := m.persistSnapshot(snap, key, salt, modeQuick, kdf); err != nil {
		zeroBytes(key)
		return err
	}

	m.locked = false
	m.hasMasterPassword = false
	m.encKey = key
	m.salt = salt
	m.kdf = kdf
	m.snapshot = snap
	return nil
}

// State returns the current lock status and vault file path.
func (m *Manager) State() types.VaultState {
	m.mu.RLock()
	defer m.mu.RUnlock()

	return types.VaultState{
		Locked:            m.locked,
		HasMasterPassword: m.hasMasterPassword,
		VaultPath:         m.vaultPath,
	}
}

// Unlock decrypts a master-password-protected or locked quick-mode vault into memory.
func (m *Manager) Unlock(password string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if !m.hasMasterPassword && !m.locked {
		return nil
	}

	raw, err := os.ReadFile(m.vaultPath)
	if err != nil {
		return fmt.Errorf("read vault file: %w", err)
	}
	var env vaultEnvelope
	if err := json.Unmarshal(raw, &env); err != nil {
		return fmt.Errorf("%w: %v", ErrInvalidVault, err)
	}
	if err := validateEnvelope(env); err != nil {
		return err
	}

	if !m.hasMasterPassword {
		if env.Mode != modeQuick {
			return fmt.Errorf("%w: expected quick mode envelope", ErrInvalidVault)
		}
		return m.unlockQuickEnvelopeLocked(env)
	}

	if env.Mode != modeMaster {
		return fmt.Errorf("%w: expected master mode envelope", ErrInvalidVault)
	}
	return m.applyDecryptedEnvelopeLocked(env, []byte(password))
}

func (m *Manager) unlockQuickEnvelopeLocked(env vaultEnvelope) error {
	secret, err := loadOrCreateQuickKeyfile(keyFilePathForVault(m.vaultPath), false)
	if err != nil {
		return err
	}
	defer zeroBytes(secret)
	return m.applyDecryptedEnvelopeLocked(env, secret)
}

func (m *Manager) applyDecryptedEnvelopeLocked(env vaultEnvelope, secret []byte) error {
	pt, key, salt, err := openEnvelopeWithSecret(env, secret)
	if err != nil {
		return err
	}
	defer zeroBytes(pt)

	snap, err := unmarshalSnapshot(pt)
	if err != nil {
		zeroBytes(key)
		return err
	}

	zeroBytes(m.encKey)
	zeroBytes(m.salt)
	m.encKey = key
	m.salt = salt
	m.kdf = env.KDF
	m.snapshot = snap
	m.locked = false
	return nil
}

// Lock clears decrypted vault data and key material from memory.
func (m *Manager) Lock() error {
	m.mu.Lock()
	defer m.mu.Unlock()

	zeroBytes(m.encKey)
	m.encKey = nil
	zeroBytes(m.salt)
	m.salt = nil
	m.snapshot = nil
	m.locked = true
	return nil
}

// SetMasterPassword enables, changes, or disables (when newPassword == "") the
// vault master password, re-encrypting the vault atomically.
func (m *Manager) SetMasterPassword(currentPassword, newPassword string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return ErrVaultLocked
	}

	if m.hasMasterPassword {
		candidate := deriveKey([]byte(currentPassword), m.salt, m.kdf)
		ok := len(m.encKey) == len(candidate) && subtle.ConstantTimeCompare(candidate, m.encKey) == 1
		zeroBytes(candidate)
		if !ok {
			return ErrInvalidPassword
		}
	}

	newSalt, err := randomBytes(saltSize)
	if err != nil {
		return err
	}

	var (
		newMode   string
		newKDF    argonParams
		newKey    []byte
		hasMaster bool
	)

	keyFilePath := keyFilePathForVault(m.vaultPath)
	if newPassword == "" {
		secret, err := loadOrCreateQuickKeyfile(keyFilePath, true)
		if err != nil {
			return err
		}
		newMode = modeQuick
		newKDF = argonParams{
			Time:    quickArgonTime,
			Memory:  quickArgonMemory,
			Threads: quickArgonThreads,
		}
		newKey = deriveKey(secret, newSalt, newKDF)
		zeroBytes(secret)
		hasMaster = false
	} else {
		newMode = modeMaster
		newKDF = argonParams{
			Time:    masterArgonTime,
			Memory:  masterArgonMemory,
			Threads: masterArgonThreads,
		}
		newKey = deriveKey([]byte(newPassword), newSalt, newKDF)
		hasMaster = true
	}

	if err := m.persistSnapshot(m.snapshot, newKey, newSalt, newMode, newKDF); err != nil {
		zeroBytes(newKey)
		return err
	}

	if hasMaster {
		_ = os.Remove(keyFilePath)
	}

	zeroBytes(m.encKey)
	zeroBytes(m.salt)
	m.encKey = newKey
	m.salt = newSalt
	m.kdf = newKDF
	m.hasMasterPassword = hasMaster
	return nil
}

// Snapshot returns a deep copy of the decrypted vault contents.
func (m *Manager) Snapshot() (types.VaultSnapshot, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if m.locked || m.snapshot == nil {
		return types.VaultSnapshot{}, ErrVaultLocked
	}
	return cloneSnapshot(*m.snapshot), nil
}

// ExportEncrypted exports the decrypted vault as a base64-encoded encrypted .tgod blob.
func (m *Manager) ExportEncrypted(passphrase string) (string, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if m.locked || m.snapshot == nil {
		return "", ErrVaultLocked
	}

	pt, err := json.Marshal(m.snapshot)
	if err != nil {
		return "", fmt.Errorf("marshal vault snapshot: %w", err)
	}
	defer zeroBytes(pt)

	salt, err := randomBytes(saltSize)
	if err != nil {
		return "", err
	}
	kdf := argonParams{
		Time:    masterArgonTime,
		Memory:  masterArgonMemory,
		Threads: masterArgonThreads,
	}
	key := deriveKey([]byte(passphrase), salt, kdf)
	defer zeroBytes(key)

	env, err := sealEnvelope(pt, key, salt, modeExport, kdf)
	if err != nil {
		return "", err
	}
	envJSON, err := json.Marshal(env)
	if err != nil {
		return "", fmt.Errorf("marshal export envelope: %w", err)
	}
	return base64.StdEncoding.EncodeToString(envJSON), nil
}

// ImportEncrypted decrypts a base64-encoded encrypted .tgod blob and replaces
// the active vault contents atomically.
func (m *Manager) ImportEncrypted(base64Data, passphrase string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return ErrVaultLocked
	}

	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(base64Data))
	if err != nil {
		return fmt.Errorf("%w: invalid base64 payload", ErrInvalidVault)
	}
	var env vaultEnvelope
	if err := json.Unmarshal(raw, &env); err != nil {
		return fmt.Errorf("%w: %v", ErrInvalidVault, err)
	}

	pt, key, _, err := openEnvelopeWithSecret(env, []byte(passphrase))
	zeroBytes(key)
	if err != nil {
		return err
	}
	defer zeroBytes(pt)

	snap, err := unmarshalSnapshot(pt)
	if err != nil {
		return err
	}

	if err := m.commitSnapshotLocked(snap); err != nil {
		return err
	}
	return nil
}

// SaveHost creates or updates a host entry and saves the vault.
func (m *Manager) SaveHost(h types.Host) (types.Host, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return types.Host{}, ErrVaultLocked
	}

	snap := cloneSnapshot(*m.snapshot)
	now := nowUTC()

	h.Label = strings.TrimSpace(h.Label)
	h.Address = strings.TrimSpace(h.Address)
	h.Username = strings.TrimSpace(h.Username)
	if h.Label == "" {
		h.Label = h.Address
	}
	if h.Label == "" {
		h.Label = "Untitled Host"
	}
	if h.Protocol == "" {
		h.Protocol = "ssh"
	}
	if h.Port <= 0 {
		if h.Protocol == "telnet" {
			h.Port = 23
		} else {
			h.Port = 22
		}
	}
	if h.Username == "" {
		h.Username = "root"
	}
	if h.AuthType == "" {
		h.AuthType = "key"
	}
	h.Tags = nonNilStrings(h.Tags)

	idx := slices.IndexFunc(snap.Hosts, func(item types.Host) bool { return item.ID == h.ID && h.ID != "" })
	if idx >= 0 {
		existing := snap.Hosts[idx]
		if h.CreatedAt == "" {
			h.CreatedAt = existing.CreatedAt
		}
		if h.LastConnectedAt == "" {
			h.LastConnectedAt = existing.LastConnectedAt
		}
		h.UpdatedAt = now
		snap.Hosts[idx] = cloneHost(h)
	} else {
		if h.ID == "" {
			h.ID = uuid.NewString()
		}
		if h.CreatedAt == "" {
			h.CreatedAt = now
		}
		h.UpdatedAt = now
		snap.Hosts = append(snap.Hosts, cloneHost(h))
	}

	if err := m.commitSnapshotLocked(&snap); err != nil {
		return types.Host{}, err
	}
	return cloneHost(h), nil
}

// DeleteHost removes a host entry by ID.
func (m *Manager) DeleteHost(id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return ErrVaultLocked
	}

	snap := cloneSnapshot(*m.snapshot)
	origLen := len(snap.Hosts)
	snap.Hosts = slices.DeleteFunc(snap.Hosts, func(h types.Host) bool { return h.ID == id })
	if len(snap.Hosts) == origLen {
		return nil
	}
	return m.commitSnapshotLocked(&snap)
}

// GetHost looks up a host by ID.
func (m *Manager) GetHost(id string) (types.Host, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if m.locked || m.snapshot == nil {
		return types.Host{}, false
	}
	for _, h := range m.snapshot.Hosts {
		if h.ID == id {
			return cloneHost(h), true
		}
	}
	return types.Host{}, false
}

// MarkHostConnected updates LastConnectedAt for the given host ID.
func (m *Manager) MarkHostConnected(id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return ErrVaultLocked
	}

	snap := cloneSnapshot(*m.snapshot)
	idx := slices.IndexFunc(snap.Hosts, func(h types.Host) bool { return h.ID == id })
	if idx < 0 {
		return fmt.Errorf("host %q not found", id)
	}
	snap.Hosts[idx].LastConnectedAt = nowUTC()
	return m.commitSnapshotLocked(&snap)
}

// SaveGroup creates or updates a host group.
func (m *Manager) SaveGroup(g types.HostGroup) (types.HostGroup, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return types.HostGroup{}, ErrVaultLocked
	}

	snap := cloneSnapshot(*m.snapshot)
	g.Name = strings.TrimSpace(g.Name)
	if g.Name == "" {
		g.Name = "New Group"
	}
	if g.Color == "" {
		g.Color = "#0A84FF"
	}

	idx := slices.IndexFunc(snap.Groups, func(item types.HostGroup) bool { return item.ID == g.ID && g.ID != "" })
	if idx >= 0 {
		if g.CreatedAt == "" {
			g.CreatedAt = snap.Groups[idx].CreatedAt
		}
		snap.Groups[idx] = g
	} else {
		if g.ID == "" {
			g.ID = uuid.NewString()
		}
		if g.CreatedAt == "" {
			g.CreatedAt = nowUTC()
		}
		snap.Groups = append(snap.Groups, g)
	}

	if err := m.commitSnapshotLocked(&snap); err != nil {
		return types.HostGroup{}, err
	}
	return g, nil
}

// DeleteGroup removes a host group and unassigns any hosts belonging to it.
func (m *Manager) DeleteGroup(id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return ErrVaultLocked
	}

	snap := cloneSnapshot(*m.snapshot)
	origLen := len(snap.Groups)
	snap.Groups = slices.DeleteFunc(snap.Groups, func(g types.HostGroup) bool { return g.ID == id })
	changed := len(snap.Groups) != origLen
	for i := range snap.Hosts {
		if snap.Hosts[i].GroupID == id {
			snap.Hosts[i].GroupID = ""
			changed = true
		}
	}
	if !changed {
		return nil
	}
	return m.commitSnapshotLocked(&snap)
}

// SaveKey creates or updates an SSH key entry in the vault keychain.
func (m *Manager) SaveKey(k types.SSHKey) (types.SSHKey, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return types.SSHKey{}, ErrVaultLocked
	}

	k = enrichSSHKeyMetadata(k)
	snap := cloneSnapshot(*m.snapshot)

	idx := slices.IndexFunc(snap.Keys, func(item types.SSHKey) bool { return item.ID == k.ID && k.ID != "" })
	if idx >= 0 {
		if k.CreatedAt == "" {
			k.CreatedAt = snap.Keys[idx].CreatedAt
		}
		snap.Keys[idx] = k
	} else {
		if k.ID == "" {
			k.ID = uuid.NewString()
		}
		if k.CreatedAt == "" {
			k.CreatedAt = nowUTC()
		}
		snap.Keys = append(snap.Keys, k)
	}

	if err := m.commitSnapshotLocked(&snap); err != nil {
		return types.SSHKey{}, err
	}
	return k, nil
}

// DeleteKey removes an SSH key by ID.
func (m *Manager) DeleteKey(id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return ErrVaultLocked
	}

	snap := cloneSnapshot(*m.snapshot)
	origLen := len(snap.Keys)
	snap.Keys = slices.DeleteFunc(snap.Keys, func(k types.SSHKey) bool { return k.ID == id })
	if len(snap.Keys) == origLen {
		return nil
	}
	return m.commitSnapshotLocked(&snap)
}

// GetKey looks up an SSH key by ID.
func (m *Manager) GetKey(id string) (types.SSHKey, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if m.locked || m.snapshot == nil {
		return types.SSHKey{}, false
	}
	for _, k := range m.snapshot.Keys {
		if k.ID == id {
			return k, true
		}
	}
	return types.SSHKey{}, false
}

// GenerateSSHKey generates an Ed25519 or RSA-4096 SSH keypair with optional
// OpenSSH passphrase encryption and stores it in the vault.
func (m *Manager) GenerateSSHKey(name, keyType, passphrase string) (types.SSHKey, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return types.SSHKey{}, ErrVaultLocked
	}

	pubStr, privPEM, fp, normType, err := generateKeyPair(name, keyType, passphrase)
	if err != nil {
		return types.SSHKey{}, err
	}

	cleanName := strings.TrimSpace(name)
	if cleanName == "" {
		cleanName = fmt.Sprintf("TermGod %s", strings.ToUpper(normType))
	}

	k := types.SSHKey{
		ID:          uuid.NewString(),
		Name:        cleanName,
		KeyType:     normType,
		PublicKey:   pubStr,
		PrivateKey:  privPEM,
		Passphrase:  passphrase,
		Fingerprint: fp,
		CreatedAt:   nowUTC(),
	}

	snap := cloneSnapshot(*m.snapshot)
	snap.Keys = append(snap.Keys, k)
	if err := m.commitSnapshotLocked(&snap); err != nil {
		return types.SSHKey{}, err
	}
	return k, nil
}

// ImportLocalSSHKeys scans sshDir (default ~/.ssh) for readable SSH private keys,
// computes their SHA-256 fingerprints, and imports non-duplicate keys into the vault.
func (m *Manager) ImportLocalSSHKeys(sshDir string) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return 0, ErrVaultLocked
	}

	dir := strings.TrimSpace(sshDir)
	if dir == "" {
		var err error
		dir, err = resolveDefaultSSHDir()
		if err != nil {
			return 0, err
		}
	}

	entries, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return 0, nil
	}
	if err != nil {
		return 0, fmt.Errorf("read ssh directory %s: %w", dir, err)
	}

	snap := cloneSnapshot(*m.snapshot)
	seenFP := make(map[string]bool, len(snap.Keys))
	for _, existing := range snap.Keys {
		if existing.Fingerprint != "" {
			seenFP[existing.Fingerprint] = true
		}
	}

	imported := 0
	for _, entry := range entries {
		if entry.IsDir() || isSkippedSSHFilename(entry.Name()) {
			continue
		}
		info, err := entry.Info()
		if err != nil || !info.Mode().IsRegular() || info.Size() == 0 || info.Size() > maxSSHKeyFileBytes {
			continue
		}
		fullPath := filepath.Join(dir, entry.Name())
		raw, err := os.ReadFile(fullPath)
		if err != nil {
			continue
		}
		meta, err := parseSSHPrivateKeyFile(fullPath, raw, "")
		if err != nil || meta.Fingerprint == "" || seenFP[meta.Fingerprint] {
			continue
		}
		seenFP[meta.Fingerprint] = true
		snap.Keys = append(snap.Keys, types.SSHKey{
			ID:          uuid.NewString(),
			Name:        entry.Name(),
			KeyType:     meta.KeyType,
			PublicKey:   meta.PublicKey,
			PrivateKey:  meta.PrivateKey,
			Fingerprint: meta.Fingerprint,
			CreatedAt:   nowUTC(),
		})
		imported++
	}

	if imported == 0 {
		return 0, nil
	}
	if err := m.commitSnapshotLocked(&snap); err != nil {
		return 0, err
	}
	return imported, nil
}

// ImportSSHConfig parses an OpenSSH client config file (default ~/.ssh/config),
// imports readable IdentityFile keys into the vault keychain, deduplicates hosts,
// wires KeyID and JumpHostID references, and saves the vault atomically.
func (m *Manager) ImportSSHConfig(configPath string) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return 0, ErrVaultLocked
	}

	resolved := strings.TrimSpace(configPath)
	if resolved == "" {
		sshDir, err := resolveDefaultSSHDir()
		if err != nil {
			return 0, err
		}
		resolved = filepath.Join(sshDir, "config")
	}

	entries, err := parseSSHConfigFile(resolved)
	if errors.Is(err, os.ErrNotExist) {
		return 0, nil
	}
	if err != nil {
		return 0, fmt.Errorf("parse ssh config: %w", err)
	}

	snap := cloneSnapshot(*m.snapshot)
	configDir := filepath.Dir(resolved)

	keyByFP := make(map[string]string, len(snap.Keys))
	for _, k := range snap.Keys {
		if k.Fingerprint != "" {
			keyByFP[k.Fingerprint] = k.ID
		}
	}

	type hostDedupKey struct {
		Address  string
		Port     int
		Username string
	}
	existingDedup := make(map[hostDedupKey]bool, len(snap.Hosts))
	hostByAliasOrAddr := make(map[string]string, len(snap.Hosts)*2)
	for _, h := range snap.Hosts {
		p := h.Port
		if p <= 0 {
			p = 22
		}
		existingDedup[hostDedupKey{strings.ToLower(h.Address), p, h.Username}] = true
		if h.Label != "" {
			hostByAliasOrAddr[strings.ToLower(h.Label)] = h.ID
		}
		if h.Address != "" {
			hostByAliasOrAddr[strings.ToLower(h.Address)] = h.ID
		}
	}

	type pendingJump struct {
		hostIdx int
		target  string
	}
	var pendingJumps []pendingJump
	importedHosts := 0
	keysAdded := false
	now := nowUTC()

	for _, entry := range entries {
		for _, pattern := range entry.Patterns {
			if isWildcardSSHPattern(pattern) {
				continue
			}

			addr := entry.HostName
			if addr == "" {
				addr = pattern
			}
			port := entry.Port
			if port <= 0 {
				port = 22
			}
			user := entry.User
			if user == "" {
				user = "root"
			}

			dedup := hostDedupKey{strings.ToLower(addr), port, user}
			if existingDedup[dedup] {
				continue
			}
			if _, exists := hostByAliasOrAddr[strings.ToLower(pattern)]; exists && entry.HostName == "" {
				continue
			}

			var keyID string
			for _, idFile := range entry.IdentityFiles {
				expanded := expandUserPath(idFile, configDir)
				if strings.HasSuffix(strings.ToLower(expanded), ".pub") {
					expanded = expanded[:len(expanded)-4]
				}
				raw, readErr := os.ReadFile(expanded)
				if readErr != nil {
					continue
				}
				meta, parseErr := parseSSHPrivateKeyFile(expanded, raw, "")
				if parseErr != nil || meta.Fingerprint == "" {
					continue
				}
				if existingID, ok := keyByFP[meta.Fingerprint]; ok {
					if keyID == "" {
						keyID = existingID
					}
					continue
				}
				newKey := types.SSHKey{
					ID:          uuid.NewString(),
					Name:        filepath.Base(expanded),
					KeyType:     meta.KeyType,
					PublicKey:   meta.PublicKey,
					PrivateKey:  meta.PrivateKey,
					Fingerprint: meta.Fingerprint,
					CreatedAt:   now,
				}
				snap.Keys = append(snap.Keys, newKey)
				keyByFP[meta.Fingerprint] = newKey.ID
				keysAdded = true
				if keyID == "" {
					keyID = newKey.ID
				}
			}

			authType := "agent"
			if keyID != "" {
				authType = "key"
			}

			h := types.Host{
				ID:        uuid.NewString(),
				Label:     pattern,
				Address:   addr,
				Port:      port,
				Username:  user,
				AuthType:  authType,
				KeyID:     keyID,
				Tags:      []string{"ssh-config"},
				CreatedAt: now,
				UpdatedAt: now,
			}

			hostIdx := len(snap.Hosts)
			snap.Hosts = append(snap.Hosts, h)
			existingDedup[dedup] = true
			hostByAliasOrAddr[strings.ToLower(pattern)] = h.ID
			if _, ok := hostByAliasOrAddr[strings.ToLower(addr)]; !ok {
				hostByAliasOrAddr[strings.ToLower(addr)] = h.ID
			}
			importedHosts++

			if entry.ProxyJump != "" {
				if jumpTarget := extractJumpTarget(entry.ProxyJump); jumpTarget != "" {
					pendingJumps = append(pendingJumps, pendingJump{
						hostIdx: hostIdx,
						target:  strings.ToLower(jumpTarget),
					})
				}
			}
		}
	}

	for _, pj := range pendingJumps {
		if jumpID, ok := hostByAliasOrAddr[pj.target]; ok && jumpID != snap.Hosts[pj.hostIdx].ID {
			snap.Hosts[pj.hostIdx].JumpHostID = jumpID
		}
	}

	if importedHosts == 0 && !keysAdded {
		return 0, nil
	}
	if err := m.commitSnapshotLocked(&snap); err != nil {
		return 0, err
	}
	return importedHosts, nil
}

// SaveSnippet creates or updates a reusable command snippet.
func (m *Manager) SaveSnippet(s types.Snippet) (types.Snippet, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return types.Snippet{}, ErrVaultLocked
	}

	snap := cloneSnapshot(*m.snapshot)
	s.Name = strings.TrimSpace(s.Name)
	if s.Name == "" {
		s.Name = "Untitled Snippet"
	}
	s.Group = strings.TrimSpace(s.Group)
	if s.Group == "" {
		s.Group = "General"
	}

	idx := slices.IndexFunc(snap.Snippets, func(item types.Snippet) bool { return item.ID == s.ID && s.ID != "" })
	if idx >= 0 {
		if s.CreatedAt == "" {
			s.CreatedAt = snap.Snippets[idx].CreatedAt
		}
		snap.Snippets[idx] = s
	} else {
		if s.ID == "" {
			s.ID = uuid.NewString()
		}
		if s.CreatedAt == "" {
			s.CreatedAt = nowUTC()
		}
		snap.Snippets = append(snap.Snippets, s)
	}

	if err := m.commitSnapshotLocked(&snap); err != nil {
		return types.Snippet{}, err
	}
	return s, nil
}

// DeleteSnippet removes a snippet by ID.
func (m *Manager) DeleteSnippet(id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return ErrVaultLocked
	}

	snap := cloneSnapshot(*m.snapshot)
	origLen := len(snap.Snippets)
	snap.Snippets = slices.DeleteFunc(snap.Snippets, func(s types.Snippet) bool { return s.ID == id })
	if len(snap.Snippets) == origLen {
		return nil
	}
	return m.commitSnapshotLocked(&snap)
}

// SavePortForward creates or updates a port forwarding configuration.
func (m *Manager) SavePortForward(pf types.PortForward) (types.PortForward, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return types.PortForward{}, ErrVaultLocked
	}

	snap := cloneSnapshot(*m.snapshot)
	pf.Name = strings.TrimSpace(pf.Name)
	if pf.Name == "" {
		pf.Name = "Port Forward"
	}
	if pf.Type == "" {
		pf.Type = "local"
	}
	if pf.BindAddress == "" {
		pf.BindAddress = "127.0.0.1"
	}
	// Do not persist transient runtime connection state on disk.
	pf.Active = false
	pf.Connections = 0
	pf.Error = ""

	idx := slices.IndexFunc(snap.PortForwards, func(item types.PortForward) bool { return item.ID == pf.ID && pf.ID != "" })
	if idx >= 0 {
		snap.PortForwards[idx] = pf
	} else {
		if pf.ID == "" {
			pf.ID = uuid.NewString()
		}
		snap.PortForwards = append(snap.PortForwards, pf)
	}

	if err := m.commitSnapshotLocked(&snap); err != nil {
		return types.PortForward{}, err
	}
	return pf, nil
}

// DeletePortForward removes a port forward configuration by ID.
func (m *Manager) DeletePortForward(id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return ErrVaultLocked
	}

	snap := cloneSnapshot(*m.snapshot)
	origLen := len(snap.PortForwards)
	snap.PortForwards = slices.DeleteFunc(snap.PortForwards, func(pf types.PortForward) bool { return pf.ID == id })
	if len(snap.PortForwards) == origLen {
		return nil
	}
	return m.commitSnapshotLocked(&snap)
}

// GetPortForward looks up a port forward configuration by ID.
func (m *Manager) GetPortForward(id string) (types.PortForward, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if m.locked || m.snapshot == nil {
		return types.PortForward{}, false
	}
	for _, pf := range m.snapshot.PortForwards {
		if pf.ID == id {
			return pf, true
		}
	}
	return types.PortForward{}, false
}

// ListKnownHosts returns a copy of all trusted SSH known hosts.
func (m *Manager) ListKnownHosts() []types.KnownHost {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if m.locked || m.snapshot == nil {
		return []types.KnownHost{}
	}
	return slices.Clone(m.snapshot.KnownHosts)
}

// GetKnownHost looks up a trusted SSH known host by "host:port".
func (m *Manager) GetKnownHost(hostPort string) (types.KnownHost, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if m.locked || m.snapshot == nil {
		return types.KnownHost{}, false
	}
	for _, kh := range m.snapshot.KnownHosts {
		if kh.HostPort == hostPort {
			return kh, true
		}
	}
	return types.KnownHost{}, false
}

// SaveKnownHost creates or updates a trusted SSH known host entry.
func (m *Manager) SaveKnownHost(kh types.KnownHost) (types.KnownHost, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return types.KnownHost{}, ErrVaultLocked
	}

	snap := cloneSnapshot(*m.snapshot)
	if kh.AddedAt == "" {
		kh.AddedAt = nowUTC()
	}

	idx := slices.IndexFunc(snap.KnownHosts, func(item types.KnownHost) bool {
		return (kh.ID != "" && item.ID == kh.ID) || (kh.HostPort != "" && item.HostPort == kh.HostPort)
	})
	if idx >= 0 {
		if kh.ID == "" {
			kh.ID = snap.KnownHosts[idx].ID
		}
		snap.KnownHosts[idx] = kh
	} else {
		if kh.ID == "" {
			kh.ID = uuid.NewString()
		}
		snap.KnownHosts = append(snap.KnownHosts, kh)
	}

	if err := m.commitSnapshotLocked(&snap); err != nil {
		return types.KnownHost{}, err
	}
	return kh, nil
}

// DeleteKnownHost removes a trusted SSH known host entry by ID.
func (m *Manager) DeleteKnownHost(id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return ErrVaultLocked
	}

	snap := cloneSnapshot(*m.snapshot)
	origLen := len(snap.KnownHosts)
	snap.KnownHosts = slices.DeleteFunc(snap.KnownHosts, func(kh types.KnownHost) bool { return kh.ID == id })
	if len(snap.KnownHosts) == origLen {
		return nil
	}
	return m.commitSnapshotLocked(&snap)
}

// RecordCommandHistory records an executed command into persistent vault history,
// deduplicating identical commands, moving the latest to the front, and capping at 500 entries.
func (m *Manager) RecordCommandHistory(command, hostID, hostLabel string) ([]types.CommandHistoryEntry, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return nil, ErrVaultLocked
	}

	cmd := strings.TrimSpace(command)
	if cmd == "" || isSensitiveCommandLine(cmd) {
		return slices.Clone(m.snapshot.CommandHistory), nil
	}

	const maxHistory = 500
	snap := cloneSnapshot(*m.snapshot)
	now := nowUTC()

	idx := slices.IndexFunc(snap.CommandHistory, func(e types.CommandHistoryEntry) bool {
		return e.Command == cmd
	})

	var entry types.CommandHistoryEntry
	if idx >= 0 {
		entry = snap.CommandHistory[idx]
		entry.Count++
		if entry.Count < 1 {
			entry.Count = 1
		}
		entry.HostID = hostID
		entry.HostLabel = hostLabel
		entry.ExecutedAt = now
		snap.CommandHistory = slices.Delete(snap.CommandHistory, idx, idx+1)
	} else {
		entry = types.CommandHistoryEntry{
			ID:         uuid.NewString(),
			Command:    cmd,
			HostID:     hostID,
			HostLabel:  hostLabel,
			ExecutedAt: now,
			Count:      1,
		}
	}

	snap.CommandHistory = append([]types.CommandHistoryEntry{entry}, snap.CommandHistory...)
	if len(snap.CommandHistory) > maxHistory {
		snap.CommandHistory = snap.CommandHistory[:maxHistory]
	}

	if err := m.commitSnapshotLocked(&snap); err != nil {
		return nil, err
	}
	return slices.Clone(snap.CommandHistory), nil
}

// ClearCommandHistory removes all stored command history entries from the vault.
func (m *Manager) ClearCommandHistory() error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return ErrVaultLocked
	}

	snap := cloneSnapshot(*m.snapshot)
	snap.CommandHistory = []types.CommandHistoryEntry{}
	return m.commitSnapshotLocked(&snap)
}

func isSensitiveCommandLine(cmd string) bool {
	if strings.Contains(cmd, "-----BEGIN ") || len(cmd) > 4096 {
		return true
	}
	upper := strings.ToUpper(cmd)
	for _, marker := range []string{
		"PASSWORD=",
		"PASSWD=",
		"SECRET=",
		"API_KEY=",
		"ACCESS_TOKEN=",
		"PRIVATE_KEY=",
	} {
		if strings.Contains(upper, marker) {
			return true
		}
	}
	return false
}

// SaveSettings updates and persists application preferences.
func (m *Manager) SaveSettings(s types.AppSettings) (types.AppSettings, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.locked || m.snapshot == nil {
		return types.AppSettings{}, ErrVaultLocked
	}

	snap := cloneSnapshot(*m.snapshot)
	snap.Settings = normalizeSettings(s)
	if err := m.commitSnapshotLocked(&snap); err != nil {
		return types.AppSettings{}, err
	}
	return snap.Settings, nil
}

func (m *Manager) commitSnapshotLocked(snap *types.VaultSnapshot) error {
	mode := modeQuick
	if m.hasMasterPassword {
		mode = modeMaster
	}
	if err := m.persistSnapshot(snap, m.encKey, m.salt, mode, m.kdf); err != nil {
		return err
	}
	m.snapshot = snap
	return nil
}

func (m *Manager) persistSnapshot(snap *types.VaultSnapshot, key, salt []byte, mode string, kdf argonParams) error {
	pt, err := json.Marshal(snap)
	if err != nil {
		return fmt.Errorf("marshal vault snapshot: %w", err)
	}
	defer zeroBytes(pt)

	env, err := sealEnvelope(pt, key, salt, mode, kdf)
	if err != nil {
		return err
	}
	envJSON, err := json.Marshal(env)
	if err != nil {
		return fmt.Errorf("marshal vault envelope: %w", err)
	}
	return writeFileAtomic(m.vaultPath, envJSON, 0o600)
}

func unmarshalSnapshot(pt []byte) (*types.VaultSnapshot, error) {
	var snap types.VaultSnapshot
	if err := json.Unmarshal(pt, &snap); err != nil {
		return nil, fmt.Errorf("%w: invalid snapshot JSON: %v", ErrInvalidVault, err)
	}

	// Preserve backward compatibility for older vaults that predate HighlightEnabled/HighlightRules.
	var rawMeta struct {
		Settings map[string]json.RawMessage `json:"settings"`
	}
	if err := json.Unmarshal(pt, &rawMeta); err == nil && rawMeta.Settings != nil {
		if _, hasHighlight := rawMeta.Settings["highlightEnabled"]; !hasHighlight {
			snap.Settings.HighlightEnabled = true
			if len(snap.Settings.HighlightRules) == 0 {
				snap.Settings.HighlightRules = types.DefaultHighlightRules()
			}
		}
	}

	normalizeSnapshot(&snap)
	return &snap, nil
}

func normalizeSnapshot(snap *types.VaultSnapshot) {
	if snap.Hosts == nil {
		snap.Hosts = []types.Host{}
	}
	for i := range snap.Hosts {
		snap.Hosts[i].Tags = nonNilStrings(snap.Hosts[i].Tags)
	}
	if snap.Groups == nil {
		snap.Groups = []types.HostGroup{}
	}
	if snap.Keys == nil {
		snap.Keys = []types.SSHKey{}
	}
	if snap.Snippets == nil {
		snap.Snippets = []types.Snippet{}
	}
	if snap.PortForwards == nil {
		snap.PortForwards = []types.PortForward{}
	}
	if snap.KnownHosts == nil {
		snap.KnownHosts = []types.KnownHost{}
	}
	if snap.CommandHistory == nil {
		snap.CommandHistory = []types.CommandHistoryEntry{}
	}
	snap.Settings = normalizeSettings(snap.Settings)
}

func normalizeSettings(s types.AppSettings) types.AppSettings {
	def := defaultAppSettings()
	if s.Appearance == "" {
		s.Appearance = def.Appearance
	}
	if s.AccentColor == "" {
		s.AccentColor = def.AccentColor
	}
	if s.TerminalTheme == "" {
		s.TerminalTheme = def.TerminalTheme
	}
	if s.FontFamily == "" {
		s.FontFamily = def.FontFamily
	}
	if s.FontSize <= 0 {
		s.FontSize = def.FontSize
	}
	if s.LineHeight <= 0 {
		s.LineHeight = def.LineHeight
	}
	if s.CursorStyle == "" {
		s.CursorStyle = def.CursorStyle
	}
	if s.Scrollback <= 0 {
		s.Scrollback = def.Scrollback
	}
	if s.HighlightRules == nil {
		s.HighlightRules = []types.HighlightRule{}
	}
	if s.AIConfig.Provider == "" {
		s.AIConfig = def.AIConfig
	}
	if s.CloudSync.Provider == "" {
		s.CloudSync.Provider = def.CloudSync.Provider
	}
	return s
}

func defaultAppSettings() types.AppSettings {
	return types.DefaultAppSettings()
}

func defaultInitialSnapshot() *types.VaultSnapshot {
	snap := types.NewEmptyVaultSnapshot()
	snap.Settings = defaultAppSettings()
	now := nowUTC()
	snap.Snippets = []types.Snippet{
		{
			ID:          uuid.NewString(),
			Name:        "System Info",
			Command:     "uname -a && uptime",
			Group:       "Diagnostics",
			Description: "Show kernel, architecture, and system uptime",
			AutoExecute: true,
			CreatedAt:   now,
		},
		{
			ID:          uuid.NewString(),
			Name:        "Disk Usage",
			Command:     "df -h",
			Group:       "Diagnostics",
			Description: "Display mounted filesystem capacities",
			AutoExecute: true,
			CreatedAt:   now,
		},
		{
			ID:          uuid.NewString(),
			Name:        "Top Processes",
			Command:     "ps aux --sort=-%mem | head -n 15",
			Group:       "Diagnostics",
			Description: "List top memory-consuming processes",
			AutoExecute: true,
			CreatedAt:   now,
		},
		{
			ID:          uuid.NewString(),
			Name:        "Docker Containers",
			Command:     `docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"`,
			Group:       "Containers",
			Description: "Inspect running Docker containers and published ports",
			AutoExecute: true,
			CreatedAt:   now,
		},
		{
			ID:          uuid.NewString(),
			Name:        "Tail System Logs",
			Command:     "journalctl -n 50 --no-pager || tail -n 50 /var/log/syslog",
			Group:       "Logs",
			Description: "View recent system log entries",
			AutoExecute: false,
			CreatedAt:   now,
		},
		{
			ID:          uuid.NewString(),
			Name:        "查看容器日志",
			Command:     "docker logs --tail {{lines:100}} -f {{container:app}}",
			Group:       "Containers",
			Description: "使用参数模板实时查看指定 Docker 容器日志",
			AutoExecute: true,
			CreatedAt:   now,
		},
		{
			ID:          uuid.NewString(),
			Name:        "查找大文件",
			Command:     "find {{path:/var/log}} -type f -size +{{size:100M}} -exec ls -lh {} +",
			Group:       "Diagnostics",
			Description: "查找指定目录下超过大小阈值的文件",
			AutoExecute: true,
			CreatedAt:   now,
		},
		{
			ID:          uuid.NewString(),
			Name:        "检查端口占用",
			Command:     "ss -tulpn | grep :{{port:8080}}",
			Group:       "Networking",
			Description: "检查监听指定端口的进程信息",
			AutoExecute: true,
			CreatedAt:   now,
		},
	}
	return &snap
}

func cloneSnapshot(src types.VaultSnapshot) types.VaultSnapshot {
	settings := src.Settings
	if src.Settings.HighlightRules != nil {
		settings.HighlightRules = slices.Clone(src.Settings.HighlightRules)
	}
	out := types.VaultSnapshot{
		Hosts:          make([]types.Host, len(src.Hosts)),
		Groups:         slices.Clone(src.Groups),
		Keys:           slices.Clone(src.Keys),
		Snippets:       slices.Clone(src.Snippets),
		PortForwards:   slices.Clone(src.PortForwards),
		KnownHosts:     slices.Clone(src.KnownHosts),
		CommandHistory: slices.Clone(src.CommandHistory),
		Settings:       settings,
	}
	for i, h := range src.Hosts {
		out.Hosts[i] = cloneHost(h)
	}
	normalizeSnapshot(&out)
	return out
}

func cloneHost(h types.Host) types.Host {
	h.Tags = nonNilStrings(slices.Clone(h.Tags))
	return h
}

func nonNilStrings(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

func enrichSSHKeyMetadata(k types.SSHKey) types.SSHKey {
	k.Name = strings.TrimSpace(k.Name)
	if k.Name == "" {
		k.Name = "SSH Key"
	}
	if k.PublicKey != "" && (k.Fingerprint == "" || k.KeyType == "") {
		if pub, _, _, _, err := ssh.ParseAuthorizedKey([]byte(k.PublicKey)); err == nil {
			if k.Fingerprint == "" {
				k.Fingerprint = ssh.FingerprintSHA256(pub)
			}
			if k.KeyType == "" {
				k.KeyType = normalizeSSHKeyType(pub.Type())
			}
		}
	}
	if k.PrivateKey != "" && (k.PublicKey == "" || k.Fingerprint == "" || k.KeyType == "") {
		if meta, err := parseSSHPrivateKeyFile("", []byte(k.PrivateKey), k.Passphrase); err == nil {
			if k.PublicKey == "" {
				k.PublicKey = meta.PublicKey
			}
			if k.Fingerprint == "" {
				k.Fingerprint = meta.Fingerprint
			}
			if k.KeyType == "" {
				k.KeyType = meta.KeyType
			}
		}
	}
	if k.KeyType == "" {
		k.KeyType = "other"
	}
	return k
}

func nowUTC() string {
	return time.Now().UTC().Format(time.RFC3339)
}
