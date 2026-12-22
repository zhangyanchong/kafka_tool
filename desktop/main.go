package main

import (
	"embed"

	"fmt"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	windowsOptions, err := desktopWindowsOptions()
	if err != nil {
		reportRuntimeError(err)
		return
	}
	app := NewApp()
	handler, err := newDesktopHandler()
	if err != nil {
		reportRuntimeError(fmt.Errorf("初始化集群配置存储失败: %w", err))
		return
	}
	if closer, ok := handler.(interface{ Close() error }); ok {
		defer closer.Close()
	}
	err = wails.Run(&options.App{
		Windows:   windowsOptions,
		Title:     "Kafka Tool",
		Width:     1440,
		Height:    900,
		MinWidth:  980,
		MinHeight: 680,
		AssetServer: &assetserver.Options{
			Assets:  assets,
			Handler: handler,
		},
		OnStartup:        app.startup,
		Bind:             desktopBindings(app, handler),
		BackgroundColour: &options.RGBA{R: 13, G: 16, B: 21, A: 1},
	})

	if err != nil {
		println("Error:", err.Error())
	}
}
