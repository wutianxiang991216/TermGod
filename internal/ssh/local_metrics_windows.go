//go:build windows

package ssh

import (
	"context"
	"fmt"
	"os"
	"runtime"
	"syscall"
	"time"
	"unsafe"

	"termgod/internal/types"
)

var (
	kernel32               = syscall.NewLazyDLL("kernel32.dll")
	procGlobalMemoryStatus = kernel32.NewProc("GlobalMemoryStatusEx")
	procGetSystemTimes     = kernel32.NewProc("GetSystemTimes")
	procGetTickCount64     = kernel32.NewProc("GetTickCount64")
	procGetLogicalDrives   = kernel32.NewProc("GetLogicalDrives")
	procGetDriveTypeW      = kernel32.NewProc("GetDriveTypeW")
	procGetDiskFreeSpaceEx = kernel32.NewProc("GetDiskFreeSpaceExW")
	procGetVolumeInfoW     = kernel32.NewProc("GetVolumeInformationW")
)

type memoryStatusEx struct {
	dwLength                uint32
	dwMemoryLoad            uint32
	ullTotalPhys            uint64
	ullAvailPhys            uint64
	ullTotalPageFile        uint64
	ullAvailPageFile        uint64
	ullTotalVirtual         uint64
	ullAvailVirtual         uint64
	ullAvailExtendedVirtual uint64
}

type winFileTime struct {
	dwLowDateTime  uint32
	dwHighDateTime uint32
}

func winFileTimeToUint64(ft winFileTime) uint64 {
	return (uint64(ft.dwHighDateTime) << 32) | uint64(ft.dwLowDateTime)
}

func readSystemTimes() (total, idle uint64, ok bool) {
	var idleFT, kernelFT, userFT winFileTime
	r, _, _ := procGetSystemTimes.Call(
		uintptr(unsafe.Pointer(&idleFT)),
		uintptr(unsafe.Pointer(&kernelFT)),
		uintptr(unsafe.Pointer(&userFT)),
	)
	if r == 0 {
		return 0, 0, false
	}
	idle = winFileTimeToUint64(idleFT)
	kernel := winFileTimeToUint64(kernelFT)
	user := winFileTimeToUint64(userFT)
	// GetSystemTimes kernel time includes idle time.
	return kernel + user, idle, true
}

func (m *Manager) collectLocalMetrics(ctx context.Context, hostID string) (types.ServerMetrics, error) {
	now := time.Now()
	hostname, _ := os.Hostname()

	out := types.ServerMetrics{
		HostID:       hostID,
		Timestamp:    now.Unix(),
		Hostname:     hostname,
		OSInfo:       fmt.Sprintf("Windows (%s)", runtime.GOARCH),
		CPUCores:     runtime.NumCPU(),
		Disks:        []types.DiskUsage{},
		TopProcesses: []types.ProcessInfo{},
	}

	// Uptime via GetTickCount64
	if r, _, _ := procGetTickCount64.Call(); r != 0 {
		out.Uptime = formatUptimeSeconds(uint64(r) / 1000)
	} else {
		out.Uptime = "0m"
	}

	// Memory + Pagefile via GlobalMemoryStatusEx
	var ms memoryStatusEx
	ms.dwLength = uint32(unsafe.Sizeof(ms))
	if r, _, _ := procGlobalMemoryStatus.Call(uintptr(unsafe.Pointer(&ms))); r != 0 {
		out.MemTotalBytes = ms.ullTotalPhys
		if ms.ullTotalPhys > ms.ullAvailPhys {
			out.MemUsedBytes = ms.ullTotalPhys - ms.ullAvailPhys
		}
		if out.MemTotalBytes > 0 {
			out.MemUsedPct = clampPercent(float64(out.MemUsedBytes) / float64(out.MemTotalBytes) * 100.0)
		}
		if ms.ullTotalPageFile > ms.ullTotalPhys {
			out.SwapTotalBytes = ms.ullTotalPageFile - ms.ullTotalPhys
			if ms.ullTotalPageFile > ms.ullAvailPageFile {
				commitUsed := ms.ullTotalPageFile - ms.ullAvailPageFile
				if commitUsed > out.MemUsedBytes {
					swapUsed := commitUsed - out.MemUsedBytes
					if swapUsed > out.SwapTotalBytes {
						swapUsed = out.SwapTotalBytes
					}
					out.SwapUsedBytes = swapUsed
				}
			}
		}
	}

	// Delta CPU% via GetSystemTimes
	prev, hasPrev := m.getMonitorSample(hostID)
	if !hasPrev {
		if total0, idle0, ok0 := readSystemTimes(); ok0 {
			prev = monitorSample{at: now, cpuTotal: total0, cpuIdle: idle0}
			hasPrev = true
			select {
			case <-time.After(100 * time.Millisecond):
			case <-ctx.Done():
			}
		}
	}
	if total1, idle1, ok1 := readSystemTimes(); ok1 {
		if hasPrev && total1 > prev.cpuTotal {
			deltaTotal := total1 - prev.cpuTotal
			var deltaIdle uint64
			if idle1 >= prev.cpuIdle {
				deltaIdle = idle1 - prev.cpuIdle
			}
			if deltaIdle > deltaTotal {
				deltaIdle = deltaTotal
			}
			out.CPUPct = clampPercent(float64(deltaTotal-deltaIdle) / float64(deltaTotal) * 100.0)
		}
		m.setMonitorSample(hostID, monitorSample{
			at:       time.Now(),
			cpuTotal: total1,
			cpuIdle:  idle1,
		})
	}

	// Fixed local disks via GetLogicalDrives + GetDriveTypeW (3 = DRIVE_FIXED) + GetDiskFreeSpaceExW
	const driveFixed = 3
	if mask, _, _ := procGetLogicalDrives.Call(); mask != 0 {
		for i := 0; i < 26; i++ {
			if mask&(1<<uint(i)) == 0 {
				continue
			}
			root := fmt.Sprintf("%c:\\", 'A'+i)
			rootPtr, err := syscall.UTF16PtrFromString(root)
			if err != nil {
				continue
			}
			dtype, _, _ := procGetDriveTypeW.Call(uintptr(unsafe.Pointer(rootPtr)))
			if dtype != driveFixed {
				continue
			}

			var freeAvail, totalBytes, totalFree uint64
			r, _, _ := procGetDiskFreeSpaceEx.Call(
				uintptr(unsafe.Pointer(rootPtr)),
				uintptr(unsafe.Pointer(&freeAvail)),
				uintptr(unsafe.Pointer(&totalBytes)),
				uintptr(unsafe.Pointer(&totalFree)),
			)
			if r == 0 || totalBytes == 0 {
				continue
			}

			var usedBytes uint64
			if totalBytes > totalFree {
				usedBytes = totalBytes - totalFree
			}
			fsName := readVolumeFS(rootPtr)
			if fsName == "" {
				fsName = "Local"
			}
			out.Disks = append(out.Disks, types.DiskUsage{
				Mount:      root,
				Filesystem: fsName,
				TotalBytes: totalBytes,
				UsedBytes:  usedBytes,
				UsedPct:    clampPercent(float64(usedBytes) / float64(totalBytes) * 100.0),
			})
		}
	}

	return out, nil
}

func readVolumeFS(rootPtr *uint16) string {
	var fsBuf [64]uint16
	r, _, _ := procGetVolumeInfoW.Call(
		uintptr(unsafe.Pointer(rootPtr)),
		0,
		0,
		0,
		0,
		0,
		uintptr(unsafe.Pointer(&fsBuf[0])),
		uintptr(len(fsBuf)),
	)
	if r == 0 {
		return ""
	}
	return syscall.UTF16ToString(fsBuf[:])
}
