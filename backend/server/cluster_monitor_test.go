package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestMonitorIsOptInAndPersistsWithoutCredentials(t *testing.T) {
	dir := t.TempDir()
	h, err := NewPersistentHandler(dir)
	if err != nil {
		t.Fatal(err)
	}
	request := func(method, path, body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(method, path, strings.NewReader(body)))
		return w
	}
	w := request("GET", "/api/v1/cluster-monitor", "")
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"items":{}`) {
		t.Fatalf("default: %s", w.Body)
	}
	w = request("POST", "/api/v1/connections", `{"config":{"name":"test","brokers":["localhost:9092"],"password":"secret-monitor-test"}}`)
	var c savedConnection
	if w.Code != 200 {
		t.Fatal(w.Body)
	}
	json.Unmarshal(w.Body.Bytes(), &c)
	body := `{"id":"` + c.ID + `","config":{"enabled":false,"expectedBrokers":3,"lagThreshold":1000,"groups":[" a ","a",""]}}`
	w = request("POST", "/api/v1/cluster-monitor", body)
	if w.Code != 200 {
		t.Fatal(w.Body)
	}
	h, err = NewPersistentHandler(dir)
	if err != nil {
		t.Fatal(err)
	}
	w = request("GET", "/api/v1/cluster-monitor?id="+c.ID, "")
	if !strings.Contains(w.Body.String(), `"groups":["a"]`) || !strings.Contains(w.Body.String(), `"enabled":false`) {
		t.Fatal(w.Body)
	}
	data, err := os.ReadFile(filepath.Join(dir, "monitor.json"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(data), "secret-monitor-test") {
		t.Fatal("credentials leaked into monitor storage")
	}
	w = request("POST", "/api/v1/cluster-monitor", strings.Replace(body, `"lagThreshold":1000`, `"lagThreshold":0`, 1))
	if w.Code != 400 {
		t.Fatal(w.Code)
	}
	w = request("GET", "/api/v1/health", "")
	if w.Code != http.StatusOK {
		t.Fatalf("existing health endpoint affected: %d", w.Code)
	}
}
func TestBrokenMonitorStorageDoesNotBreakExistingAPI(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "monitor.json"), []byte("broken"), 0600)
	h, err := NewPersistentHandler(dir)
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/cluster-monitor", nil))
	if !strings.Contains(w.Body.String(), "监控存储读取失败") {
		t.Fatal(w.Body)
	}
	w = httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/health", nil))
	if w.Code != 200 {
		t.Fatal(w.Code)
	}
}

func TestMonitorRestoresHistoryAndBackoff(t *testing.T) {
	dir := t.TempDir()
	m := newClusterMonitor(dir, &connectionVault{})
	m.entries["a"] = monitorEntry{Config: monitorConfig{LagThreshold: 1000}, Samples: []monitorSample{{Time: time.Now(), Status: "异常", Failures: 8, Issues: []string{"example"}}}}
	if err := m.saveLocked(); err != nil {
		t.Fatal(err)
	}
	restored := newClusterMonitor(dir, &connectionVault{})
	e := restored.entries["a"]
	if len(e.Samples) != 1 || e.Samples[0].Issues[0] != "example" {
		t.Fatal("history was not restored")
	}
	if monitorInterval(e) != 5*time.Minute {
		t.Fatal("failure backoff is not capped")
	}
	if restored.running {
		t.Fatal("disabled monitor started worker")
	}
}

func TestMonitorKeepsThreeDays(t *testing.T) {
	now := time.Now()
	samples := []monitorSample{{Time: now.Add(-4 * 24 * time.Hour)}, {Time: now.Add(-2 * 24 * time.Hour)}}
	kept := trimMonitorSamples(samples, now)
	if len(kept) != 1 || !kept[0].Time.Equal(samples[1].Time) {
		t.Fatal("retention must be three days")
	}
}
func TestMonitorDefaultDoesNotOverrideManualStop(t *testing.T) {
	dir := t.TempDir()
	v := &connectionVault{}
	m := newClusterMonitor(dir, v)
	m.entries["stopped"] = monitorEntry{Config: monitorConfig{Enabled: false}}
	v.items = []savedConnection{{ID: "stopped"}}
	m.syncDefaults()
	if m.entries["stopped"].Config.Enabled {
		t.Fatal("manual stop was overridden")
	}
}

func TestMonitorGroupRequiresConsecutiveSamples(t *testing.T) {
	first := monitorGroup{ID: "orders", Members: 0, Lag: 10}
	evaluateMonitorGroup(&first, nil)
	if len(first.Issues) != 0 {
		t.Fatal("single sample must not alert")
	}
	second := monitorGroup{ID: "orders", Members: 0, Lag: 20}
	evaluateMonitorGroup(&second, &first)
	if len(second.Issues) != 1 || second.EmptyStreak != 2 {
		t.Fatal("two empty samples must alert")
	}
	third := monitorGroup{ID: "orders", Members: 1, Lag: 30}
	evaluateMonitorGroup(&third, &second)
	if len(third.Issues) != 0 {
		t.Fatal("recovery clears empty alert; two increases are insufficient")
	}
	fourth := monitorGroup{ID: "orders", Members: 1, Lag: 40}
	evaluateMonitorGroup(&fourth, &third)
	if len(fourth.Issues) != 1 || fourth.GrowthStreak != 3 {
		t.Fatal("three increases must alert")
	}
	recovered := monitorGroup{ID: "orders", Members: 1, Lag: 5}
	evaluateMonitorGroup(&recovered, &fourth)
	if len(recovered.Issues) != 0 || recovered.GrowthStreak != 0 {
		t.Fatal("falling lag must clear growth")
	}
	failed := monitorGroup{ID: "orders", Error: "timeout"}
	evaluateMonitorGroup(&failed, &fourth)
	if len(failed.Issues) != 0 || failed.EmptyStreak != 0 || failed.GrowthStreak != 0 {
		t.Fatal("failed query must not be treated as empty or growing")
	}
	after := monitorGroup{ID: "orders", Members: 0, Lag: 50}
	evaluateMonitorGroup(&after, &failed)
	if len(after.Issues) != 0 || after.EmptyStreak != 1 || after.GrowthStreak != 0 {
		t.Fatal("failed sample must interrupt streak")
	}
}
