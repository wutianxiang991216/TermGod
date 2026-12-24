//go:build windows

package updater

import (
	"archive/zip"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"unsafe"
)

const (
	swHide          int32 = 0
	swShowNormal    int32 = 1
	maxStagedExeLen int64 = 256 << 20 // 256 MiB safety cap
)

var (
	modShell32      = syscall.NewLazyDLL("shell32.dll")
	procShellExecW  = modShell32.NewProc("ShellExecuteW")
)

func launchInstaller(path string) (bool, error) {
	ext := strings.ToLower(filepath.Ext(path))
	switch ext {
	case ".zip":
		return launchPortableZipUpdate(path)
	case ".exe":
		return launchExeInstaller(path)
	default:
		if err := shellExecuteW("open", path, "", filepath.Dir(path), swShowNormal); err != nil {
			return false, err
		}
		return false, nil
	}
}

func launchPortableZipUpdate(zipPath string) (bool, error) {
	exePath, err := os.Executable()
	if err != nil {
		return false, fmt.Errorf("无法定位当前程序路径: %w", err)
	}
	targetExe, err := filepath.Abs(exePath)
	if err != nil {
		targetExe = exePath
	}
	targetDir := filepath.Dir(targetExe)

	stageDir := filepath.Join(filepath.Dir(zipPath), "staged")
	_ = os.RemoveAll(stageDir)
	stagedExe, err := extractExeFromZip(zipPath, stageDir)
	if err != nil {
		return false, err
	}

	scriptPath := filepath.Join(filepath.Dir(zipPath), "apply-portable-update.ps1")
	scriptBody := buildPortableSwapScript(os.Getpid(), stagedExe, targetExe, stageDir, scriptPath)
	if err := writeUTF8BOMFile(scriptPath, scriptBody); err != nil {
		return false, fmt.Errorf("写入便携版更新脚本失败: %w", err)
	}

	verb := "open"
	if !isDirWritable(targetDir) {
		verb = "runas"
	}
	params := fmt.Sprintf("-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File %s", quoteWindowsArg(scriptPath))
	if err := shellExecuteW(verb, systemPowerShellPath(), params, filepath.Dir(zipPath), swHide); err != nil {
		return false, fmt.Errorf("启动便携版自动更新器失败: %w", err)
	}
	return true, nil
}

func launchExeInstaller(installerPath string) (bool, error) {
	if detectInstallKind("windows") == "win-nsis" {
		exePath, err := os.Executable()
		if err == nil {
			targetExe, absErr := filepath.Abs(exePath)
			if absErr != nil {
				targetExe = exePath
			}
			installDir := strings.TrimRight(filepath.Dir(targetExe), `\/`)
			scriptPath := filepath.Join(filepath.Dir(installerPath), "apply-nsis-update.ps1")
			scriptBody := buildNSISUpgradeScript(os.Getpid(), installerPath, installDir, targetExe, scriptPath)
			if writeErr := writeUTF8BOMFile(scriptPath, scriptBody); writeErr == nil {
				params := fmt.Sprintf("-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File %s", quoteWindowsArg(scriptPath))
				if runErr := shellExecuteW("open", systemPowerShellPath(), params, filepath.Dir(installerPath), swHide); runErr == nil {
					return true, nil
				}
			}
		}
	}

	// Fallback (or portable running setup.exe interactively): use ShellExecuteW so Windows UAC elevation works properly.
	if err := shellExecuteW("open", installerPath, "", filepath.Dir(installerPath), swShowNormal); err != nil {
		return false, fmt.Errorf("启动安装程序失败: %w", err)
	}
	return true, nil
}

func extractExeFromZip(zipPath, destDir string) (string, error) {
	r, err := zip.OpenReader(zipPath)
	if err != nil {
		return "", fmt.Errorf("打开更新压缩包失败: %w", err)
	}
	defer r.Close()

	var preferred *zip.File
	var fallbackExe *zip.File
	for _, f := range r.File {
		if f.FileInfo().IsDir() {
			continue
		}
		if err := validateZipEntryName(f.Name); err != nil {
			return "", err
		}
		base := filepath.Base(strings.ReplaceAll(f.Name, `\`, `/`))
		if strings.EqualFold(base, "TermGod.exe") {
			preferred = f
			break
		}
		if fallbackExe == nil && strings.EqualFold(filepath.Ext(base), ".exe") {
			fallbackExe = f
		}
	}

	chosen := preferred
	if chosen == nil {
		chosen = fallbackExe
	}
	if chosen == nil {
		return "", errors.New("更新压缩包中未找到可执行的 TermGod.exe")
	}

	if err := os.MkdirAll(destDir, 0o755); err != nil {
		return "", fmt.Errorf("创建更新解压目录失败: %w", err)
	}
	outPath := filepath.Join(destDir, "TermGod.exe")

	rc, err := chosen.Open()
	if err != nil {
		return "", fmt.Errorf("读取压缩包内容失败: %w", err)
	}
	defer rc.Close()

	out, err := os.OpenFile(outPath, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o755)
	if err != nil {
		return "", fmt.Errorf("创建解压目标文件失败: %w", err)
	}

	n, copyErr := io.Copy(out, io.LimitReader(rc, maxStagedExeLen+1))
	closeErr := out.Close()
	if copyErr != nil {
		_ = os.Remove(outPath)
		return "", fmt.Errorf("解压更新文件失败: %w", copyErr)
	}
	if closeErr != nil {
		_ = os.Remove(outPath)
		return "", fmt.Errorf("写入解压更新文件失败: %w", closeErr)
	}
	if n > maxStagedExeLen {
		_ = os.Remove(outPath)
		return "", errors.New("更新程序体积超出安全上限，已中止更新")
	}
	if n < 1024 {
		_ = os.Remove(outPath)
		return "", fmt.Errorf("解压出的 %s 文件过小 (%d 字节)，安装包可能损坏", chosen.Name, n)
	}

	fCheck, err := os.Open(outPath)
	if err != nil {
		return "", fmt.Errorf("校验更新文件头失败: %w", err)
	}
	var magic [2]byte
	_, readErr := io.ReadFull(fCheck, magic[:])
	_ = fCheck.Close()
	if readErr != nil || magic[0] != 'M' || magic[1] != 'Z' {
		_ = os.Remove(outPath)
		return "", errors.New("解压出的 TermGod.exe 不是有效的 Windows 可执行文件")
	}

	return outPath, nil
}

func validateZipEntryName(name string) error {
	normalized := strings.ReplaceAll(strings.TrimSpace(name), `\`, `/`)
	if normalized == "" || strings.HasPrefix(normalized, "/") || strings.Contains(normalized, ":") {
		return fmt.Errorf("更新压缩包包含非法路径: %s", name)
	}
	for _, seg := range strings.Split(normalized, "/") {
		if seg == ".." {
			return fmt.Errorf("更新压缩包包含不安全的相对路径: %s", name)
		}
	}
	return nil
}

func buildPortableSwapScript(parentPID int, stagedExe, targetExe, stageDir, scriptPath string) string {
	targetDir := filepath.Dir(targetExe)
	backupExe := targetExe + ".bak"
	return strings.Join([]string{
		"$ErrorActionPreference = 'Stop'",
		"$parentPid = " + strconv.Itoa(parentPID),
		"$stagedExe = " + psQuote(stagedExe),
		"$targetExe = " + psQuote(targetExe),
		"$targetDir = " + psQuote(targetDir),
		"$backupExe = " + psQuote(backupExe),
		"$stageDir = " + psQuote(stageDir),
		"$selfScript = " + psQuote(scriptPath),
		"",
		"for ($i = 0; $i -lt 150; $i++) {",
		"  if (-not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) { break }",
		"  Start-Sleep -Milliseconds 200",
		"}",
		"Start-Sleep -Milliseconds 350",
		"",
		"$swapped = $false",
		"for ($try = 0; $try -lt 25; $try++) {",
		"  try {",
		"    if (Test-Path -LiteralPath $backupExe) {",
		"      Remove-Item -LiteralPath $backupExe -Force -ErrorAction SilentlyContinue",
		"    }",
		"    if (Test-Path -LiteralPath $targetExe) {",
		"      Move-Item -LiteralPath $targetExe -Destination $backupExe -Force",
		"    }",
		"    Copy-Item -LiteralPath $stagedExe -Destination $targetExe -Force",
		"    $swapped = $true",
		"    break",
		"  } catch {",
		"    if ((-not (Test-Path -LiteralPath $targetExe)) -and (Test-Path -LiteralPath $backupExe)) {",
		"      Move-Item -LiteralPath $backupExe -Destination $targetExe -Force -ErrorAction SilentlyContinue",
		"    }",
		"    Start-Sleep -Milliseconds 250",
		"  }",
		"}",
		"",
		"if ($swapped) {",
		"  Remove-Item -LiteralPath $backupExe -Force -ErrorAction SilentlyContinue",
		"  Start-Process -FilePath $targetExe -WorkingDirectory $targetDir",
		"  Remove-Item -LiteralPath $stageDir -Recurse -Force -ErrorAction SilentlyContinue",
		"}",
		"",
		"Remove-Item -LiteralPath $selfScript -Force -ErrorAction SilentlyContinue",
		"",
	}, "\r\n")
}

func buildNSISUpgradeScript(parentPID int, installerPath, installDir, targetExe, scriptPath string) string {
	cleanDir := strings.TrimRight(installDir, `\/`)
	return strings.Join([]string{
		"$ErrorActionPreference = 'Stop'",
		"$parentPid = " + strconv.Itoa(parentPID),
		"$installer = " + psQuote(installerPath),
		"$installDir = " + psQuote(cleanDir),
		"$targetExe = " + psQuote(targetExe),
		"$selfScript = " + psQuote(scriptPath),
		"",
		"for ($i = 0; $i -lt 150; $i++) {",
		"  if (-not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) { break }",
		"  Start-Sleep -Milliseconds 200",
		"}",
		"Start-Sleep -Milliseconds 350",
		"",
		"try {",
		"  $proc = Start-Process -FilePath $installer -ArgumentList ('/S /D=' + $installDir) -Verb RunAs -Wait -PassThru",
		"  if ($proc -and $proc.ExitCode -eq 0 -and (Test-Path -LiteralPath $targetExe)) {",
		"    Start-Process -FilePath $targetExe -WorkingDirectory $installDir",
		"  }",
		"} finally {",
		"  Remove-Item -LiteralPath $selfScript -Force -ErrorAction SilentlyContinue",
		"}",
		"",
	}, "\r\n")
}

func writeUTF8BOMFile(path, content string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	bom := []byte{0xEF, 0xBB, 0xBF}
	payload := append(bom, []byte(content)...)
	return os.WriteFile(path, payload, 0o644)
}

func psQuote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", "''") + "'"
}

func quoteWindowsArg(s string) string {
	return `"` + strings.ReplaceAll(s, `"`, `\"`) + `"`
}

func isDirWritable(dir string) bool {
	f, err := os.CreateTemp(dir, ".termgod-write-probe-*")
	if err != nil {
		return false
	}
	name := f.Name()
	_ = f.Close()
	_ = os.Remove(name)
	return true
}

func systemPowerShellPath() string {
	if root := strings.TrimSpace(os.Getenv("SystemRoot")); root != "" {
		candidate := filepath.Join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
		if _, err := os.Stat(candidate); err == nil {
			return candidate
		}
	}
	return "powershell.exe"
}

func shellExecuteW(verb, file, params, dir string, showCmd int32) error {
	filePtr, err := syscall.UTF16PtrFromString(file)
	if err != nil {
		return err
	}
	var verbPtr, paramsPtr, dirPtr uintptr
	if verb != "" {
		p, err := syscall.UTF16PtrFromString(verb)
		if err != nil {
			return err
		}
		verbPtr = uintptr(unsafe.Pointer(p))
	}
	if params != "" {
		p, err := syscall.UTF16PtrFromString(params)
		if err != nil {
			return err
		}
		paramsPtr = uintptr(unsafe.Pointer(p))
	}
	if dir != "" {
		p, err := syscall.UTF16PtrFromString(dir)
		if err != nil {
			return err
		}
		dirPtr = uintptr(unsafe.Pointer(p))
	}

	r1, _, callErr := procShellExecW.Call(
		0,
		verbPtr,
		uintptr(unsafe.Pointer(filePtr)),
		paramsPtr,
		dirPtr,
		uintptr(showCmd),
	)
	if r1 <= 32 {
		switch r1 {
		case 5:
			return errors.New("操作被拒绝（UAC 管理员授权未通过或文件被拦截）")
		case 2, 3:
			return fmt.Errorf("找不到要启动的更新文件: %s", file)
		default:
			if callErr != nil && callErr != syscall.Errno(0) {
				return fmt.Errorf("ShellExecuteW 返回 %d (%v)", r1, callErr)
			}
			return fmt.Errorf("ShellExecuteW 启动失败，错误码 %d", r1)
		}
	}
	return nil
}
