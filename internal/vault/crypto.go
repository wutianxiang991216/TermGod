package vault

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"

	"golang.org/x/crypto/argon2"
)

const (
	vaultMagic   = "TERMGOD1"
	vaultVersion = 1

	modeQuick  = "quick"
	modeMaster = "master"
	modeExport = "export"

	// Argon2id parameters per RFC 9106 second recommendation (64 MiB).
	masterArgonTime    uint32 = 3
	masterArgonMemory  uint32 = 64 * 1024
	masterArgonThreads uint8  = 4

	// Quick mode wraps an already high-entropy 256-bit random keyfile, so 16 MiB
	// keeps startup instantaneous while preserving the Argon2id envelope format.
	quickArgonTime    uint32 = 1
	quickArgonMemory  uint32 = 16 * 1024
	quickArgonThreads uint8  = 2

	maxArgonTime    uint32 = 16
	maxArgonMemory  uint32 = 512 * 1024
	maxArgonThreads uint8  = 16

	saltSize  = 16
	nonceSize = 12
	aesKeyLen = 32
)

var (
	ErrVaultLocked     = errors.New("vault is locked")
	ErrInvalidPassword = errors.New("incorrect master password")
	ErrInvalidVault    = errors.New("invalid or corrupted vault file")
)

type argonParams struct {
	Time    uint32 `json:"time"`
	Memory  uint32 `json:"memory"`
	Threads uint8  `json:"threads"`
}

type vaultEnvelope struct {
	Magic      string      `json:"magic"`
	Version    int         `json:"version"`
	Mode       string      `json:"mode"`
	KDF        argonParams `json:"kdf"`
	Salt       string      `json:"salt"`
	Nonce      string      `json:"nonce"`
	Ciphertext string      `json:"ciphertext"`
}

func randomBytes(n int) ([]byte, error) {
	b := make([]byte, n)
	if _, err := io.ReadFull(rand.Reader, b); err != nil {
		return nil, fmt.Errorf("generate random bytes: %w", err)
	}
	return b, nil
}

func zeroBytes(b []byte) {
	for i := range b {
		b[i] = 0
	}
}

func deriveKey(secret, salt []byte, p argonParams) []byte {
	return argon2.IDKey(secret, salt, p.Time, p.Memory, p.Threads, aesKeyLen)
}

func envelopeAAD(env vaultEnvelope) []byte {
	return []byte(fmt.Sprintf("%s:%d:%s:%d:%d:%d",
		env.Magic, env.Version, env.Mode, env.KDF.Time, env.KDF.Memory, env.KDF.Threads))
}

func validateEnvelope(env vaultEnvelope) error {
	if env.Magic != vaultMagic {
		return fmt.Errorf("%w: bad magic header", ErrInvalidVault)
	}
	if env.Version != vaultVersion {
		return fmt.Errorf("%w: unsupported version %d", ErrInvalidVault, env.Version)
	}
	switch env.Mode {
	case modeQuick, modeMaster, modeExport:
	default:
		return fmt.Errorf("%w: unknown mode %q", ErrInvalidVault, env.Mode)
	}
	if env.KDF.Time < 1 || env.KDF.Time > maxArgonTime ||
		env.KDF.Memory < 1024 || env.KDF.Memory > maxArgonMemory ||
		env.KDF.Threads < 1 || env.KDF.Threads > maxArgonThreads {
		return fmt.Errorf("%w: invalid kdf parameters", ErrInvalidVault)
	}
	return nil
}

func sealEnvelope(plaintext, key, salt []byte, mode string, kdf argonParams) (vaultEnvelope, error) {
	if len(key) != aesKeyLen {
		return vaultEnvelope{}, errors.New("invalid AES-256 key length")
	}
	nonce, err := randomBytes(nonceSize)
	if err != nil {
		return vaultEnvelope{}, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return vaultEnvelope{}, fmt.Errorf("create AES cipher: %w", err)
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return vaultEnvelope{}, fmt.Errorf("create GCM: %w", err)
	}
	env := vaultEnvelope{
		Magic:   vaultMagic,
		Version: vaultVersion,
		Mode:    mode,
		KDF:     kdf,
		Salt:    base64.StdEncoding.EncodeToString(salt),
		Nonce:   base64.StdEncoding.EncodeToString(nonce),
	}
	ct := gcm.Seal(nil, nonce, plaintext, envelopeAAD(env))
	env.Ciphertext = base64.StdEncoding.EncodeToString(ct)
	return env, nil
}

func openEnvelopeWithKey(env vaultEnvelope, key []byte) ([]byte, error) {
	if err := validateEnvelope(env); err != nil {
		return nil, err
	}
	if len(key) != aesKeyLen {
		return nil, errors.New("invalid AES-256 key length")
	}
	nonce, err := base64.StdEncoding.DecodeString(env.Nonce)
	if err != nil || len(nonce) != nonceSize {
		return nil, fmt.Errorf("%w: invalid nonce", ErrInvalidVault)
	}
	ct, err := base64.StdEncoding.DecodeString(env.Ciphertext)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid ciphertext", ErrInvalidVault)
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, fmt.Errorf("create AES cipher: %w", err)
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, fmt.Errorf("create GCM: %w", err)
	}
	pt, err := gcm.Open(nil, nonce, ct, envelopeAAD(env))
	if err != nil {
		return nil, ErrInvalidPassword
	}
	return pt, nil
}

func openEnvelopeWithSecret(env vaultEnvelope, secret []byte) ([]byte, []byte, []byte, error) {
	if err := validateEnvelope(env); err != nil {
		return nil, nil, nil, err
	}
	salt, err := base64.StdEncoding.DecodeString(env.Salt)
	if err != nil || len(salt) < 8 {
		return nil, nil, nil, fmt.Errorf("%w: invalid salt", ErrInvalidVault)
	}
	key := deriveKey(secret, salt, env.KDF)
	pt, err := openEnvelopeWithKey(env, key)
	if err != nil {
		zeroBytes(key)
		return nil, nil, nil, err
	}
	return pt, key, salt, nil
}

func writeFileAtomic(targetPath string, data []byte, perm os.FileMode) error {
	dir := filepath.Dir(targetPath)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return fmt.Errorf("create directory %s: %w", dir, err)
	}
	tmpFile, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil {
		return fmt.Errorf("create temp file: %w", err)
	}
	tmpPath := tmpFile.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	if err := tmpFile.Chmod(perm); err != nil {
		_ = tmpFile.Close()
		return fmt.Errorf("chmod temp file: %w", err)
	}
	if _, err := tmpFile.Write(data); err != nil {
		_ = tmpFile.Close()
		return fmt.Errorf("write temp file: %w", err)
	}
	if err := tmpFile.Sync(); err != nil {
		_ = tmpFile.Close()
		return fmt.Errorf("sync temp file: %w", err)
	}
	if err := tmpFile.Close(); err != nil {
		return fmt.Errorf("close temp file: %w", err)
	}
	if err := os.Rename(tmpPath, targetPath); err != nil {
		return fmt.Errorf("rename temp file: %w", err)
	}
	cleanup = false
	return nil
}

func keyFilePathForVault(vaultPath string) string {
	return vaultPath + ".key"
}

func loadOrCreateQuickKeyfile(keyPath string, createIfMissing bool) ([]byte, error) {
	raw, err := os.ReadFile(keyPath)
	if err == nil {
		decoded, decErr := base64.StdEncoding.DecodeString(string(raw))
		if decErr == nil && len(decoded) == aesKeyLen {
			return decoded, nil
		}
		if len(raw) == aesKeyLen {
			return raw, nil
		}
		return nil, fmt.Errorf("%w: corrupted local keyfile", ErrInvalidVault)
	}
	if !errors.Is(err, os.ErrNotExist) || !createIfMissing {
		return nil, fmt.Errorf("read local keyfile: %w", err)
	}
	secret, err := randomBytes(aesKeyLen)
	if err != nil {
		return nil, err
	}
	encoded := []byte(base64.StdEncoding.EncodeToString(secret))
	if err := writeFileAtomic(keyPath, encoded, 0o600); err != nil {
		zeroBytes(secret)
		return nil, err
	}
	return secret, nil
}
