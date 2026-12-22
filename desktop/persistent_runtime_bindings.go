//go:build (darwin || windows) && bindings

package main

import (
	"net/http"

	"kafka-tool/backend/server"
)

// Binding generation needs the API types but never opens live application data.
func newDesktopHandler() (http.Handler, error) {
	return server.NewHandler(), nil
}
