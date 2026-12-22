//go:build !bindings

package main

import (
	"encoding/json"
	"net/http/httptest"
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

func TestMacImportsLegacyConnectionsIdempotently(t *testing.T) {
	handler, err := openMacHandler(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer handler.(interface{ Close() error }).Close()
	const body = `{"legacyId":"old-id","config":{"brokers":["127.0.0.1:1"],"sshEnabled":true,"sshAddress":"127.0.0.1:1","sshUsername":"old-user"},"lastConnectedAt":"2026-01-01T00:00:00Z"}`
	var previous string
	for range 2 {
		result := httptest.NewRecorder()
		handler.ServeHTTP(result, httptest.NewRequest("POST", "/api/v1/connections", strings.NewReader(body)))
		var saved struct {
			ID              string
			LastConnectedAt string
			HasSSHPassword  bool
		}
		if result.Code != 200 || json.Unmarshal(result.Body.Bytes(), &saved) != nil ||
			saved.ID == "" || saved.LastConnectedAt != "2026-01-01T00:00:00Z" || saved.HasSSHPassword {
			t.Fatalf("unexpected migration result: %d %s", result.Code, result.Body)
		}
		if previous != "" && result.Body.String() != previous {
			t.Fatalf("retry changed profile: %s", result.Body)
		}
		previous = result.Body.String()
	}
	result := httptest.NewRecorder()
	handler.ServeHTTP(result, httptest.NewRequest("GET", "/api/v1/connections", nil))
	var list struct{ Items []json.RawMessage }
	if result.Code != 200 || json.Unmarshal(result.Body.Bytes(), &list) != nil || len(list.Items) != 1 {
		t.Fatalf("unexpected saved profiles: %d %s", result.Code, result.Body)
	}
}
