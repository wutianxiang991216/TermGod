//go:build !windows

package ssh

import (
	"syscall"

	"termgod/internal/types"
)

func collectRootDiskStatfs() []types.DiskUsage {
	var st syscall.Statfs_t
	if err := syscall.Statfs("/", &st); err != nil || st.Blocks == 0 {
		return []types.DiskUsage{}
	}
	bsize := uint64(st.Bsize)
	total := st.Blocks * bsize
	free := st.Bfree * bsize
	var used uint64
	if total > free {
		used = total - free
	}
	return []types.DiskUsage{
		{
			Mount:      "/",
			Filesystem: "local",
			TotalBytes: total,
			UsedBytes:  used,
			UsedPct:    clampPercent(float64(used) / float64(total) * 100.0),
		},
	}
}
