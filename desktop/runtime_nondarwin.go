//go:build !darwin

package main

import (
	"net/http"

	"kafka-tool/backend/server"
)

func newDesktopHandler() (http.Handler, error) {
	return server.NewHandler(), nil
}
