//go:build !bindings

package main

import (
	"errors"
	"net/http"
	"os"
	"path/filepath"

	"golang.org/x/sys/windows"
)

func newDesktopHandler() (http.Handler, error) {
	base, err := windows.KnownFolderPath(windows.FOLDERID_LocalAppData, 0)
	if err != nil {
		return nil, err
	}
	return openDesktopHandler(filepath.Join(base, "KafkaTool"))
}

func lockDesktopData(lock *os.File) error {
	var overlapped windows.Overlapped
	err := windows.LockFileEx(windows.Handle(lock.Fd()), windows.LOCKFILE_EXCLUSIVE_LOCK|windows.LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, &overlapped)
	if errors.Is(err, windows.ERROR_LOCK_VIOLATION) {
		return errDataInUse
	}
	return err
}
