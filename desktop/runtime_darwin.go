//go:build !bindings

package main

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"syscall"

	"kafka-tool/backend/server"
)

func newDesktopHandler() (http.Handler, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	return openMacHandler(filepath.Join(base, "KafkaTool"))
}

func openMacHandler(dir string) (http.Handler, error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	lock, err := os.OpenFile(filepath.Join(dir, "app.lock"), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err := syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		lock.Close()
		if errors.Is(err, syscall.EWOULDBLOCK) {
			return nil, fmt.Errorf("Kafka Tool 已在运行，请切换到现有窗口")
		}
		return nil, fmt.Errorf("锁定应用数据目录: %w", err)
	}

	handler, err := server.NewDesktopPersistentHandler(dir)
	if err != nil {
		lock.Close()
		return nil, err
	}
	return &macHandler{Handler: handler, lock: lock}, nil
}

type macHandler struct {
	http.Handler
	lock *os.File
}

func (h *macHandler) Close() error {
	monitorErr := h.Handler.(interface{ Close() error }).Close()
	return errors.Join(monitorErr, h.lock.Close())
}
