//go:build windows

package updater

import (
	"os/exec"
	"path/filepath"
	"strings"
)

func launchInstaller(path string) (bool, error) {
	ext := strings.ToLower(filepath.Ext(path))
	switch ext {
	case ".exe":
		if err := exec.Command(path).Start(); err != nil {
			return false, err
		}
		return true, nil
	case ".zip":
		if err := exec.Command("explorer.exe", "/select,"+path).Start(); err != nil {
			return false, err
		}
		return false, nil
	default:
		if err := exec.Command("cmd.exe", "/c", "start", "", path).Start(); err != nil {
			return false, err
		}
		return false, nil
	}
}
