package main

import (
	"strings"
	"testing"
)

func TestMacDataDirectoryAllowsOneWriter(t *testing.T) {
	dir := t.TempDir()
	first, err := openMacHandler(dir)
	if err != nil {
		t.Fatal(err)
	}
	closer := first.(interface{ Close() error })
	t.Cleanup(func() { _ = closer.Close() })

	if second, err := openMacHandler(dir); err == nil {
		second.(interface{ Close() error }).Close()
		t.Fatal("a second handler opened the same data directory")
	} else if !strings.Contains(err.Error(), "已在运行") {
		t.Fatalf("unexpected lock error: %v", err)
	}

	if err := closer.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := openMacHandler(dir)
	if err != nil {
		t.Fatalf("reopen data directory: %v", err)
	}
	if err := reopened.(interface{ Close() error }).Close(); err != nil {
		t.Fatal(err)
	}
}
