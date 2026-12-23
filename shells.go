package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"termgod/internal/types"
)

func detectAvailableShells(goos string) []types.ShellOption {
	if goos == "windows" {
		return detectWindowsShells()
	}
	return detectUnixShells()
}

func detectWindowsShells() []types.ShellOption {
	sysRoot := os.Getenv("SystemRoot")
	if sysRoot == "" {
		sysRoot = `C:\Windows`
	}
	progFiles := os.Getenv("ProgramFiles")
	if progFiles == "" {
		progFiles = `C:\Program Files`
	}
	progFilesX86 := os.Getenv("ProgramFiles(x86)")
	if progFilesX86 == "" {
		progFilesX86 = `C:\Program Files (x86)`
	}
	localAppData := os.Getenv("LOCALAPPDATA")

	gitBashCandidates := []string{}
	if gitPath, err := exec.LookPath("git.exe"); err == nil && gitPath != "" {
		gitRoot := filepath.Dir(filepath.Dir(gitPath))
		gitBashCandidates = append(gitBashCandidates, filepath.Join(gitRoot, "bin", "bash.exe"))
	} else if gitPath, err := exec.LookPath("git"); err == nil && gitPath != "" {
		gitRoot := filepath.Dir(filepath.Dir(gitPath))
		gitBashCandidates = append(gitBashCandidates, filepath.Join(gitRoot, "bin", "bash.exe"))
	}
	gitBashCandidates = append(gitBashCandidates,
		filepath.Join(progFiles, "Git", "bin", "bash.exe"),
		filepath.Join(progFilesX86, "Git", "bin", "bash.exe"),
		`C:\Program Files\Git\bin\bash.exe`,
		`C:\Program Files (x86)\Git\bin\bash.exe`,
	)
	if localAppData != "" {
		gitBashCandidates = append(gitBashCandidates, filepath.Join(localAppData, "Programs", "Git", "bin", "bash.exe"))
	}

	pwshCandidates := []string{
		"pwsh.exe",
		filepath.Join(progFiles, "PowerShell", "7", "pwsh.exe"),
		filepath.Join(progFiles, "PowerShell", "7-preview", "pwsh.exe"),
	}
	if localAppData != "" {
		pwshCandidates = append(pwshCandidates, filepath.Join(localAppData, "Microsoft", "WindowsApps", "pwsh.exe"))
	}

	specs := []struct {
		id         string
		name       string
		kind       string
		candidates []string
	}{
		{
			id:         "pwsh",
			name:       "PowerShell 7",
			kind:       "pwsh",
			candidates: pwshCandidates,
		},
		{
			id:   "powershell",
			name: "Windows PowerShell",
			kind: "powershell",
			candidates: []string{
				"powershell.exe",
				filepath.Join(sysRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
			},
		},
		{
			id:   "cmd",
			name: "Command Prompt",
			kind: "cmd",
			candidates: []string{
				"cmd.exe",
				filepath.Join(sysRoot, "System32", "cmd.exe"),
			},
		},
		{
			id:   "wsl",
			name: "WSL",
			kind: "wsl",
			candidates: []string{
				"wsl.exe",
				filepath.Join(sysRoot, "System32", "wsl.exe"),
			},
		},
		{
			id:         "gitbash",
			name:       "Git Bash",
			kind:       "gitbash",
			candidates: gitBashCandidates,
		},
	}

	shells := make([]types.ShellOption, 0, len(specs))
	seen := make(map[string]bool, len(specs))
	for _, spec := range specs {
		resolved := firstExistingExecutable(spec.candidates...)
		if resolved == "" {
			continue
		}
		key := strings.ToLower(filepath.Clean(resolved))
		if seen[key] {
			continue
		}
		seen[key] = true
		shells = append(shells, types.ShellOption{
			ID:   spec.id,
			Name: spec.name,
			Path: resolved,
			Kind: spec.kind,
		})
	}
	return shells
}

func detectUnixShells() []types.ShellOption {
	shells := make([]types.ShellOption, 0, 5)
	seen := make(map[string]bool, 5)

	addShell := func(id, name, kind, rawPath string) {
		if rawPath == "" {
			return
		}
		clean := filepath.Clean(rawPath)
		if seen[clean] {
			return
		}
		seen[clean] = true
		shells = append(shells, types.ShellOption{
			ID:   id,
			Name: name,
			Path: clean,
			Kind: kind,
		})
	}

	if envShell := strings.TrimSpace(os.Getenv("SHELL")); envShell != "" {
		if resolved := firstExistingExecutable(envShell); resolved != "" {
			id, name, kind := classifyUnixShell(resolved)
			addShell(id, name, kind, resolved)
		}
	}

	specs := []struct {
		id         string
		name       string
		kind       string
		candidates []string
	}{
		{
			id:         "zsh",
			name:       "Zsh",
			kind:       "zsh",
			candidates: []string{"zsh", "/bin/zsh", "/usr/bin/zsh", "/opt/homebrew/bin/zsh"},
		},
		{
			id:         "bash",
			name:       "Bash",
			kind:       "bash",
			candidates: []string{"bash", "/bin/bash", "/usr/bin/bash", "/opt/homebrew/bin/bash"},
		},
		{
			id:         "fish",
			name:       "Fish",
			kind:       "fish",
			candidates: []string{"fish", "/opt/homebrew/bin/fish", "/usr/local/bin/fish", "/usr/bin/fish"},
		},
		{
			id:         "sh",
			name:       "Shell (sh)",
			kind:       "sh",
			candidates: []string{"sh", "/bin/sh", "/usr/bin/sh"},
		},
	}

	for _, spec := range specs {
		if resolved := firstExistingExecutable(spec.candidates...); resolved != "" {
			addShell(spec.id, spec.name, spec.kind, resolved)
		}
	}
	return shells
}

func classifyUnixShell(shellPath string) (id, name, kind string) {
	base := strings.ToLower(filepath.Base(shellPath))
	switch base {
	case "zsh":
		return "zsh", "Zsh", "zsh"
	case "bash":
		return "bash", "Bash", "bash"
	case "fish":
		return "fish", "Fish", "fish"
	case "sh":
		return "sh", "Shell (sh)", "sh"
	default:
		return base, filepath.Base(shellPath), "sh"
	}
}

func firstExistingExecutable(candidates ...string) string {
	for _, cand := range candidates {
		cand = strings.TrimSpace(cand)
		if cand == "" {
			continue
		}
		if strings.ContainsAny(cand, `/\`) {
			info, err := os.Stat(cand)
			if err == nil && !info.IsDir() {
				return filepath.Clean(cand)
			}
			continue
		}
		if resolved, err := exec.LookPath(cand); err == nil && resolved != "" {
			return filepath.Clean(resolved)
		}
	}
	return ""
}

func resolveShellSelection(shell string) string {
	trimmed := strings.TrimSpace(shell)
	if trimmed == "" {
		return ""
	}
	for _, opt := range detectAvailableShells(runtime.GOOS) {
		if strings.EqualFold(trimmed, opt.ID) {
			return opt.Path
		}
	}
	return trimmed
}
