//go:build !production

package main

import (
	"io/fs"
	"os"
	"testing/fstest"
)

func loadAssets() fs.FS {
	if info, err := os.Stat("frontend/dist"); err == nil && info.IsDir() {
		return os.DirFS("frontend/dist")
	}
	return fstest.MapFS{
		"index.html": &fstest.MapFile{
			Data: []byte("<!doctype html><html><body><h1>TermGod Dev Placeholder</h1><p>Run Vite dev server or build frontend/dist.</p></body></html>"),
		},
	}
}
