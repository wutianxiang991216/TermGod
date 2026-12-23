package vault

import (
	"bufio"
	"os"
	"strconv"
	"strings"
)

type sshConfigEntry struct {
	Patterns      []string
	HostName      string
	Port          int
	User          string
	IdentityFiles []string
	ProxyJump     string
}

func parseSSHConfigFile(path string) ([]sshConfigEntry, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	var entries []sshConfigEntry
	var current *sshConfigEntry
	inMatchBlock := false

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := stripSSHConfigComment(scanner.Text())
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}

		key, val, ok := splitSSHConfigDirective(line)
		if !ok {
			continue
		}

		switch strings.ToLower(key) {
		case "host":
			inMatchBlock = false
			patterns := splitSSHConfigTokens(val)
			if len(patterns) == 0 {
				current = nil
				continue
			}
			entries = append(entries, sshConfigEntry{Patterns: patterns})
			current = &entries[len(entries)-1]
		case "match":
			inMatchBlock = true
			current = nil
		default:
			if inMatchBlock || current == nil {
				continue
			}
			applySSHConfigDirective(current, strings.ToLower(key), val)
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	return entries, nil
}

func applySSHConfigDirective(entry *sshConfigEntry, key, val string) {
	switch key {
	case "hostname":
		if entry.HostName == "" {
			entry.HostName = unquoteSSHConfigValue(val)
		}
	case "port":
		if entry.Port == 0 {
			if p, err := strconv.Atoi(unquoteSSHConfigValue(val)); err == nil && p > 0 && p <= 65535 {
				entry.Port = p
			}
		}
	case "user":
		if entry.User == "" {
			entry.User = unquoteSSHConfigValue(val)
		}
	case "identityfile":
		v := unquoteSSHConfigValue(val)
		if v != "" && !strings.EqualFold(v, "none") {
			entry.IdentityFiles = append(entry.IdentityFiles, v)
		}
	case "proxyjump":
		if entry.ProxyJump == "" {
			v := unquoteSSHConfigValue(val)
			if v != "" && !strings.EqualFold(v, "none") {
				entry.ProxyJump = v
			}
		}
	}
}

func stripSSHConfigComment(line string) string {
	inQuotes := false
	for i := 0; i < len(line); i++ {
		switch line[i] {
		case '"':
			inQuotes = !inQuotes
		case '#':
			if !inQuotes {
				return line[:i]
			}
		}
	}
	return line
}

func splitSSHConfigDirective(line string) (key, val string, ok bool) {
	// Directives may use whitespace or '=' between keyword and arguments.
	for i := 0; i < len(line); i++ {
		if line[i] == ' ' || line[i] == '\t' || line[i] == '=' {
			key = strings.TrimSpace(line[:i])
			rest := strings.TrimSpace(line[i+1:])
			rest = strings.TrimLeft(rest, "= \t")
			return key, rest, key != "" && rest != ""
		}
	}
	return "", "", false
}

func splitSSHConfigTokens(s string) []string {
	var tokens []string
	var buf strings.Builder
	inQuotes := false

	flush := func() {
		if buf.Len() > 0 {
			tokens = append(tokens, buf.String())
			buf.Reset()
		}
	}

	for i := 0; i < len(s); i++ {
		ch := s[i]
		switch {
		case ch == '"':
			inQuotes = !inQuotes
		case !inQuotes && (ch == ' ' || ch == '\t'):
			flush()
		default:
			buf.WriteByte(ch)
		}
	}
	flush()
	return tokens
}

func unquoteSSHConfigValue(v string) string {
	v = strings.TrimSpace(v)
	if len(v) >= 2 && v[0] == '"' && v[len(v)-1] == '"' {
		return v[1 : len(v)-1]
	}
	return v
}

func isWildcardSSHPattern(pattern string) bool {
	return strings.ContainsAny(pattern, "*?!")
}

// extractJumpTarget parses the immediate jump host identifier from a ProxyJump
// value such as "bastion", "ops@bastion:2222", or "jump1,bastion".
func extractJumpTarget(proxyJump string) string {
	parts := strings.Split(proxyJump, ",")
	target := strings.TrimSpace(parts[len(parts)-1])
	if at := strings.LastIndex(target, "@"); at >= 0 {
		target = target[at+1:]
	}
	// Strip :port when not a bracketed IPv6 literal without port.
	if strings.HasPrefix(target, "[") {
		if end := strings.Index(target, "]"); end > 0 {
			target = target[1:end]
		}
	} else if strings.Count(target, ":") == 1 {
		if host, _, ok := strings.Cut(target, ":"); ok {
			target = host
		}
	}
	return strings.TrimSpace(target)
}
