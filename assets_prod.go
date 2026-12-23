//go:build production

package main

import (
	"embed"
	"io/fs"
)

//go:embed all:frontend/dist
var embeddedAssets embed.FS

func loadAssets() fs.FS {
	return embeddedAssets
}
