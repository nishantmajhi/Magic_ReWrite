package main

import (
	"embed"
	"io/fs"
	"log"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
)

//go:embed frontend/index.html frontend/css frontend/js frontend/vendor
var files embed.FS

func main() {
	assets, err := fs.Sub(files, "frontend")
	if err != nil {
		log.Fatal(err)
	}
	app := NewApp()
	err = wails.Run(&options.App{
		Title:                    "Magic ReWrite",
		Width:                    1280,
		Height:                   800,
		WindowStartState:         options.Maximised,
		AssetServer:              &assetserver.Options{Assets: assets},
		BackgroundColour:         &options.RGBA{R: 0xf3, G: 0xf2, B: 0xf1, A: 0xff},
		OnStartup:                app.startup,
		Bind:                     []interface{}{app},
		EnableDefaultContextMenu: true,
	})
	if err != nil {
		log.Fatal(err)
	}
}
