package pty

import (
	"os"
	"strings"
)

// Session represents an interactive local pseudo-terminal process.
type Session interface {
	Read(p []byte) (int, error)
	Write(p []byte) (int, error)
	Resize(cols, rows int) error
	Close() error
	Wait() (int, error)
}

func normalizeDimensions(cols, rows int) (int, int) {
	if cols <= 0 {
		cols = 80
	}
	if rows <= 0 {
		rows = 24
	}
	return cols, rows
}

func mergeTerminalEnv(base []string, overrides map[string]string) []string {
	out := make([]string, 0, len(base)+len(overrides))
	seen := make(map[string]bool, len(overrides))
	for _, entry := range base {
		k, _, ok := strings.Cut(entry, "=")
		if !ok {
			continue
		}
		matched := false
		for ovKey, ovVal := range overrides {
			if strings.EqualFold(k, ovKey) {
				if !seen[ovKey] {
					out = append(out, ovKey+"="+ovVal)
					seen[ovKey] = true
				}
				matched = true
				break
			}
		}
		if !matched {
			out = append(out, entry)
		}
	}
	for ovKey, ovVal := range overrides {
		if !seen[ovKey] {
			out = append(out, ovKey+"="+ovVal)
		}
	}
	return out
}

func resolveWorkDir() string {
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		return home
	}
	if wd, err := os.Getwd(); err == nil && wd != "" {
		return wd
	}
	return "."
}
