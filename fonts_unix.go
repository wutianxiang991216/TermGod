//go:build !windows

package main

import (
	"context"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"time"
)

func detectSystemFonts() []string {
	seen := make(map[string]struct{})
	out := make([]string, 0, 128)
	addFont := func(raw string) {
		name := strings.TrimSpace(raw)
		if name == "" || strings.HasPrefix(name, "@") || strings.HasPrefix(name, ".") {
			return
		}
		key := strings.ToLower(name)
		if _, ok := seen[key]; ok {
			return
		}
		seen[key] = struct{}{}
		out = append(out, name)
	}

	if fcList, err := exec.LookPath("fc-list"); err == nil && fcList != "" {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		raw, err := exec.CommandContext(ctx, fcList, ":", "family").Output()
		if err == nil {
			for _, line := range strings.Split(strings.ReplaceAll(string(raw), "\r\n", "\n"), "\n") {
				for _, part := range strings.Split(line, ",") {
					addFont(part)
				}
			}
		}
	}

	if runtime.GOOS == "darwin" || len(out) == 0 {
		dirs := []string{
			"/System/Library/Fonts",
			"/Library/Fonts",
			"/usr/share/fonts",
			"/usr/local/share/fonts",
		}
		if home, err := os.UserHomeDir(); err == nil && home != "" {
			dirs = append(dirs, filepath.Join(home, "Library", "Fonts"), filepath.Join(home, ".local", "share", "fonts"))
		}
		for _, dir := range dirs {
			scanFontDir(dir, addFont)
		}
	}

	if runtime.GOOS == "darwin" {
		for _, builtin := range []string{
			"SF Pro Text",
			"SF Pro Display",
			"SF Mono",
			"PingFang SC",
			"Hiragino Sans GB",
			"Menlo",
			"Monaco",
			"Helvetica Neue",
		} {
			addFont(builtin)
		}
	}

	sort.Slice(out, func(i, j int) bool {
		li, lj := strings.ToLower(out[i]), strings.ToLower(out[j])
		if li != lj {
			return li < lj
		}
		return out[i] < out[j]
	})
	return out
}

func scanFontDir(root string, add func(string)) {
	_ = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d == nil || d.IsDir() {
			return nil
		}
		name := d.Name()
		ext := strings.ToLower(filepath.Ext(name))
		switch ext {
		case ".ttf", ".otf", ".ttc", ".dfont":
			base := strings.TrimSuffix(name, filepath.Ext(name))
			for _, suffix := range []string{"-BoldItalic", "-Bold", "-Italic", "-Regular", "-Medium", "-Semibold", "-Light"} {
				if strings.HasSuffix(base, suffix) && len(base) > len(suffix) {
					base = strings.TrimSuffix(base, suffix)
					break
				}
			}
			add(base)
		}
		return nil
	})
}
