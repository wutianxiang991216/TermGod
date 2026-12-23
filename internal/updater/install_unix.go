//go:build !windows

package updater

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

func launchInstaller(path string) (bool, error) {
	if runtime.GOOS == "darwin" {
		if err := exec.Command("open", path).Start(); err != nil {
			return false, err
		}
		return false, nil
	}

	if strings.HasSuffix(strings.ToLower(path), ".appimage") {
		_ = os.Chmod(path, 0o755)
	}
	if err := exec.Command("xdg-open", filepath.Dir(path)).Start(); err != nil {
		return false, err
	}
	return false, nil
}
