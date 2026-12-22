package main

import (
	"net/http"
	"os"
	"path/filepath"

	"kafka-tool/backend/server"
)

func newDesktopHandler() (http.Handler, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	return server.NewPersistentHandler(filepath.Join(base, "KafkaTool"))
}
