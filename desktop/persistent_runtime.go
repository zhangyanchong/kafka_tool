//go:build (darwin || windows) && !bindings

package main

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"

	"kafka-tool/backend/server"
)

var errDataInUse = errors.New("desktop data is already locked")

func openDesktopHandler(dir string) (http.Handler, error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	lock, err := os.OpenFile(filepath.Join(dir, "app.lock"), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err := lockDesktopData(lock); err != nil {
		lock.Close()
		if errors.Is(err, errDataInUse) {
			return nil, fmt.Errorf("Kafka Tool 已在运行，请切换到现有窗口")
		}
		return nil, fmt.Errorf("锁定应用数据目录: %w", err)
	}

	handler, err := server.NewDesktopPersistentHandler(dir)
	if err != nil {
		lock.Close()
		return nil, err
	}
	return &lockedDesktopHandler{Handler: handler, lock: lock}, nil
}

type lockedDesktopHandler struct {
	http.Handler
	lock *os.File
}

func (h *lockedDesktopHandler) Close() error {
	monitorErr := h.Handler.(interface{ Close() error }).Close()
	return errors.Join(monitorErr, h.lock.Close())
}
