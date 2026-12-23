package main

import (
	"context"
	_ "embed"
	"flag"
	"log"
	"os"
	"os/signal"
	"runtime"
	"strings"
	"syscall"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/logger"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/linux"
	"github.com/wailsapp/wails/v2/pkg/options/mac"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

//go:embed build/appicon.png
var icon []byte

func resolveVaultPathFromFlagOrEnv(flagVal string) string {
	if trimmed := strings.TrimSpace(flagVal); trimmed != "" {
		return trimmed
	}
	return strings.TrimSpace(os.Getenv("TERMGOD_VAULT_PATH"))
}

func main() {
	devServer := flag.Bool("dev-server", false, "run standalone local HTTP/WS API server for browser and Playwright testing")
	devAddr := flag.String("dev-addr", "127.0.0.1:49812", "listen address for --dev-server mode")
	vaultPath := flag.String("vault-path", "", "override path to encrypted vault.tgod file (defaults to TERMGOD_VAULT_PATH or OS config dir)")
	flag.Parse()

	app, err := NewAppWithVaultPath(resolveVaultPathFromFlagOrEnv(*vaultPath))
	if err != nil {
		log.Fatalf("initialize TermGod app: %v", err)
	}

	if *devServer {
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		defer stop()

		app.startupDev(ctx)
		if err := app.runDevServer(ctx, *devAddr); err != nil {
			log.Fatalf("dev server failed: %v", err)
		}
		app.shutdown(ctx)
		return
	}

	bg := &options.RGBA{R: 20, G: 22, B: 28, A: 255}
	if runtime.GOOS == "darwin" {
		bg.A = 0
	}

	err = wails.Run(&options.App{
		Title:            "TermGod",
		Width:            1280,
		Height:           820,
		MinWidth:         940,
		MinHeight:        600,
		Frameless:        runtime.GOOS != "darwin",
		BackgroundColour: bg,
		AssetServer: &assetserver.Options{
			Assets: loadAssets(),
		},
		LogLevel:        logger.INFO,
		OnStartup:       app.startup,
		OnDomReady:      app.domReady,
		OnBeforeClose:   app.beforeClose,
		OnShutdown:      app.shutdown,
		CSSDragProperty: "--wails-draggable",
		CSSDragValue:    "drag",
		Bind: []interface{}{
			app,
		},
		Mac: &mac.Options{
			TitleBar:             mac.TitleBarHiddenInset(),
			WebviewIsTransparent: true,
			WindowIsTranslucent:  true,
			About: &mac.AboutInfo{
				Title:   "TermGod",
				Message: "Lightweight SSH, SFTP & Terminal Client",
				Icon:    icon,
			},
		},
		Windows: &windows.Options{
			BackdropType:                      windows.Mica,
			WebviewIsTransparent:              false,
			WindowIsTranslucent:               false,
			DisableFramelessWindowDecorations: false,
			Theme:                             windows.SystemDefault,
		},
		Linux: &linux.Options{
			Icon:                icon,
			WindowIsTranslucent: false,
			WebviewGpuPolicy:    linux.WebviewGpuPolicyOnDemand,
			ProgramName:         "TermGod",
		},
	})
	if err != nil {
		log.Fatal(err)
	}
}
