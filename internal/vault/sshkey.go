package vault

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/rsa"
	"encoding/binary"
	"encoding/pem"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/crypto/ssh"
)

const maxSSHKeyFileBytes = 256 * 1024

var skippedSSHFiles = map[string]bool{
	"config":          true,
	"known_hosts":     true,
	"known_hosts.old": true,
	"authorized_keys": true,
	"authorized_keys2": true,
	"environment":     true,
	"rc":              true,
	".ds_store":       true,
}

func normalizeSSHKeyType(sshType string) string {
	switch {
	case sshType == ssh.KeyAlgoED25519:
		return "ed25519"
	case sshType == ssh.KeyAlgoRSA || strings.HasPrefix(sshType, "rsa-sha2-"):
		return "rsa"
	case strings.HasPrefix(sshType, "ecdsa-sha2-"):
		return "ecdsa"
	default:
		return "other"
	}
}

func generateKeyPair(name, keyType, passphrase string) (pubStr, privPEM, fingerprint, normType string, err error) {
	normType = strings.ToLower(strings.TrimSpace(keyType))
	var rawPriv any
	var sshPub ssh.PublicKey

	switch normType {
	case "ed25519":
		pub, priv, genErr := ed25519.GenerateKey(rand.Reader)
		if genErr != nil {
			return "", "", "", "", fmt.Errorf("generate ed25519 key: %w", genErr)
		}
		rawPriv = priv
		sshPub, err = ssh.NewPublicKey(pub)
	case "rsa":
		priv, genErr := rsa.GenerateKey(rand.Reader, 4096)
		if genErr != nil {
			return "", "", "", "", fmt.Errorf("generate rsa-4096 key: %w", genErr)
		}
		rawPriv = priv
		sshPub, err = ssh.NewPublicKey(&priv.PublicKey)
	default:
		return "", "", "", "", fmt.Errorf("unsupported SSH key type %q (expected ed25519 or rsa)", keyType)
	}
	if err != nil {
		return "", "", "", "", fmt.Errorf("derive SSH public key: %w", err)
	}

	comment := strings.TrimSpace(name)
	if comment == "" {
		comment = "termgod"
	}

	var block *pem.Block
	if passphrase != "" {
		block, err = ssh.MarshalPrivateKeyWithPassphrase(rawPriv, comment, []byte(passphrase))
	} else {
		block, err = ssh.MarshalPrivateKey(rawPriv, comment)
	}
	if err != nil {
		return "", "", "", "", fmt.Errorf("marshal private key: %w", err)
	}

	privPEM = string(pem.EncodeToMemory(block))
	pubStr = strings.TrimSpace(string(ssh.MarshalAuthorizedKey(sshPub)))
	fingerprint = ssh.FingerprintSHA256(sshPub)
	return pubStr, privPEM, fingerprint, normType, nil
}

type parsedKeyMeta struct {
	KeyType     string
	PublicKey   string
	PrivateKey  string
	Fingerprint string
}

// parseSSHPrivateKeyFile extracts metadata from a PEM private key file.
// For passphrase-protected keys, it reads the companion .pub file or extracts
// the unencrypted public key embedded in OpenSSH v1 private key headers.
func parseSSHPrivateKeyFile(privPath string, raw []byte, passphrase string) (parsedKeyMeta, error) {
	if !bytes.Contains(raw, []byte("-----BEGIN ")) || !bytes.Contains(raw, []byte("PRIVATE KEY-----")) {
		return parsedKeyMeta{}, errors.New("not a PEM private key")
	}

	var signer ssh.Signer
	var err error
	if passphrase != "" {
		signer, err = ssh.ParsePrivateKeyWithPassphrase(raw, []byte(passphrase))
	} else {
		signer, err = ssh.ParsePrivateKey(raw)
	}
	if err == nil {
		pub := signer.PublicKey()
		return parsedKeyMeta{
			KeyType:     normalizeSSHKeyType(pub.Type()),
			PublicKey:   strings.TrimSpace(string(ssh.MarshalAuthorizedKey(pub))),
			PrivateKey:  string(raw),
			Fingerprint: ssh.FingerprintSHA256(pub),
		}, nil
	}

	var missingErr *ssh.PassphraseMissingError
	if !errors.As(err, &missingErr) {
		return parsedKeyMeta{}, err
	}

	if pubKey, ok := parseCompanionPubKey(privPath); ok {
		return parsedKeyMeta{
			KeyType:     normalizeSSHKeyType(pubKey.Type()),
			PublicKey:   strings.TrimSpace(string(ssh.MarshalAuthorizedKey(pubKey))),
			PrivateKey:  string(raw),
			Fingerprint: ssh.FingerprintSHA256(pubKey),
		}, nil
	}

	if pubKey, ok := extractOpenSSHPublicKey(raw); ok {
		return parsedKeyMeta{
			KeyType:     normalizeSSHKeyType(pubKey.Type()),
			PublicKey:   strings.TrimSpace(string(ssh.MarshalAuthorizedKey(pubKey))),
			PrivateKey:  string(raw),
			Fingerprint: ssh.FingerprintSHA256(pubKey),
		}, nil
	}

	return parsedKeyMeta{}, err
}

func parseCompanionPubKey(privPath string) (ssh.PublicKey, bool) {
	if privPath == "" {
		return nil, false
	}
	pubRaw, err := os.ReadFile(privPath + ".pub")
	if err != nil {
		return nil, false
	}
	pubKey, _, _, _, err := ssh.ParseAuthorizedKey(pubRaw)
	if err != nil {
		return nil, false
	}
	return pubKey, true
}

// extractOpenSSHPublicKey parses the unencrypted public key section of an
// OpenSSH v1 private key block ("openssh-key-v1\x00").
func extractOpenSSHPublicKey(raw []byte) (ssh.PublicKey, bool) {
	block, _ := pem.Decode(raw)
	if block == nil || block.Type != "OPENSSH PRIVATE KEY" {
		return nil, false
	}
	const magic = "openssh-key-v1\x00"
	if !bytes.HasPrefix(block.Bytes, []byte(magic)) {
		return nil, false
	}
	data := block.Bytes[len(magic):]

	readString := func() ([]byte, bool) {
		if len(data) < 4 {
			return nil, false
		}
		n := binary.BigEndian.Uint32(data[:4])
		data = data[4:]
		if uint64(len(data)) < uint64(n) {
			return nil, false
		}
		val := data[:n]
		data = data[n:]
		return val, true
	}

	// Skip ciphername, kdfname, kdfoptions.
	for i := 0; i < 3; i++ {
		if _, ok := readString(); !ok {
			return nil, false
		}
	}
	if len(data) < 4 {
		return nil, false
	}
	nkeys := binary.BigEndian.Uint32(data[:4])
	data = data[4:]
	if nkeys < 1 {
		return nil, false
	}
	pubBlob, ok := readString()
	if !ok {
		return nil, false
	}
	pubKey, err := ssh.ParsePublicKey(pubBlob)
	if err != nil {
		return nil, false
	}
	return pubKey, true
}

func isSkippedSSHFilename(name string) bool {
	lower := strings.ToLower(name)
	if skippedSSHFiles[lower] {
		return true
	}
	for _, suffix := range []string{".pub", ".ppk", ".bak", ".old", ".tmp", ".log"} {
		if strings.HasSuffix(lower, suffix) {
			return true
		}
	}
	return false
}

func resolveDefaultSSHDir() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("resolve home directory: %w", err)
	}
	return filepath.Join(home, ".ssh"), nil
}

func expandUserPath(p, baseDir string) string {
	p = strings.TrimSpace(p)
	if p == "" {
		return ""
	}
	if p == "~" || strings.HasPrefix(p, "~/") || strings.HasPrefix(p, `~\`) {
		if home, err := os.UserHomeDir(); err == nil {
			if p == "~" {
				return home
			}
			return filepath.Join(home, p[2:])
		}
	}
	if !filepath.IsAbs(p) && baseDir != "" {
		return filepath.Join(baseDir, p)
	}
	return p
}
