//go:build !bindings

package main

import (
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"syscall"
)

func newDesktopHandler() (http.Handler, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	return openDesktopHandler(filepath.Join(base, "KafkaTool"))
}

func lockDesktopData(lock *os.File) error {
	err := syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
	if errors.Is(err, syscall.EWOULDBLOCK) {
		return errDataInUse
	}
	return err
}
