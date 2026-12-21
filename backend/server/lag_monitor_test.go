package server

import (
	"context"
	"encoding/json"
	"fmt"
	"kafka-tool/backend/server/model"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func testLagPlan(enabled bool) lagPlan {
	return lagPlan{Enabled: enabled, Interval: 1, Panels: []lagPanel{{ID: "chart", Targets: []lagTarget{{ClusterID: "cluster", GroupID: "orders"}}}}}
}
func TestBackgroundLagPersistsAndRestoresAfterBrowserDisconnect(t *testing.T) {
	dir := t.TempDir()
	v := &connectionVault{items: []savedConnection{{ID: "cluster", Config: model.ConnectionRequest{Brokers: []string{"localhost:9092"}}}}}
	m, err := newLagMonitor(dir, v)
	if err != nil {
		t.Fatal(err)
	}
	var count atomic.Int64
	m.read = func(ctx context.Context, config model.ConnectionRequest, groups []string) (model.LagSnapshotResponse, error) {
		count.Add(1)
		lag := int64(42)
		return model.LagSnapshotResponse{Items: []model.GroupLagSample{{GroupID: "orders", Lag: &lag}}}, nil
	}
	handler := m.wrap(http.NotFoundHandler())
	plan := testLagPlan(true)
	raw, _ := json.Marshal(plan)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, httptest.NewRequest("POST", "/api/v1/lag-monitor", strings.NewReader(string(raw))))
	if w.Code != 200 {
		m.Close()
		t.Fatalf("save: %d %s", w.Code, w.Body.String())
	}
	// No browser requests are issued while the scheduler produces these samples.
	deadline := time.Now().Add(4 * time.Second)
	for count.Load() < 2 && time.Now().Before(deadline) {
		time.Sleep(25 * time.Millisecond)
	}
	if count.Load() < 2 {
		m.Close()
		t.Fatal("background sampler did not continue")
	}
	if err = m.Close(); err != nil {
		t.Fatal(err)
	}
	files, _ := filepath.Glob(filepath.Join(dir, "consumer-lag-*.jsonl"))
	if len(files) == 0 {
		t.Fatal("no durable history file")
	}
	data, err := os.ReadFile(files[0])
	if err != nil || !strings.Contains(string(data), `"lag":42`) {
		t.Fatalf("history not persisted: %s %v", data, err)
	}
	// Stop before reconstructing the monitor to avoid connecting to Kafka in this test.
	plan.Revision = 1
	plan.Enabled = false
	if err = saveLagPlan(filepath.Join(dir, "consumer-lag.json"), plan); err != nil {
		t.Fatal(err)
	}
	restored, err := newLagMonitor(dir, v)
	if err != nil {
		t.Fatal(err)
	}
	defer restored.Close()
	restored.mu.Lock()
	points := restored.history[lagKey(lagTarget{"cluster", "orders"})]
	restored.mu.Unlock()
	if len(points) < 2 || points[0].Lag == nil || *points[0].Lag != 42 {
		t.Fatalf("restart lost history: %+v", points)
	}
}
func TestLagHistoryRetentionAndDownsampling(t *testing.T) {
	now := time.Now()
	target := lagTarget{"c", "g"}
	key := lagKey(target)
	a, b := int64(3), int64(100)
	m := &lagMonitor{plan: lagPlan{Panels: []lagPanel{{ID: "p", Targets: []lagTarget{target}}}}, history: map[string][]lagPoint{key: {{Time: now.Add(-25 * time.Hour).UnixMilli(), Lag: &a}, {Time: now.Add(-time.Minute).UnixMilli(), Lag: &b}}}}
	m.ingest(lagFrame{}, now)
	if len(m.history[key]) != 1 {
		t.Fatal("old records not expired")
	}
	points := []lagPoint{{Time: 100, Lag: &a}, {Time: 200, Lag: &b}, {Time: 1100, Lag: &a}, {Time: 1200, Lag: nil, Error: "timeout"}, {Time: 1300, Lag: &b}}
	result := bucketLagPoints(points, 0, 1000)
	if len(result) != 2 || result[0].Lag == nil || *result[0].Lag != 100 || result[1].Lag != nil {
		t.Fatalf("lost spike or gap: %+v", result)
	}
}
func TestLagPlanRejectsStaleRevisionAndInvalidSelections(t *testing.T) {
	m, err := newLagMonitor(t.TempDir(), &connectionVault{items: []savedConnection{{ID: "cluster"}}})
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	h := m.wrap(http.NotFoundHandler())
	plan := testLagPlan(false)
	for i := 0; i < 2; i++ {
		raw, _ := json.Marshal(plan)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("POST", "/api/v1/lag-monitor", strings.NewReader(string(raw))))
		expected := 200
		if i == 1 {
			expected = 409
		}
		if w.Code != expected {
			t.Fatalf("revision: got %d want %d", w.Code, expected)
		}
	}
	if err = validateLagPlan(lagPlan{Interval: 2}, nil); err == nil {
		t.Fatal("invalid period accepted")
	}
	plan.Panels[0].Targets[0].ClusterID = "deleted"
	if err = validateLagPlan(plan, map[string]bool{"cluster": true}); err == nil {
		t.Fatal("missing profile accepted")
	}
}
func TestLagStorageFailureIsVisible(t *testing.T) {
	dir := t.TempDir()
	m := &lagMonitor{dir: dir}
	if err := os.Mkdir(filepath.Join(dir, "consumer-lag-"+time.Now().UTC().Format("2006-01-02")+".jsonl"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := m.appendFrame(lagFrame{Time: time.Now().UnixMilli()}); err == nil {
		t.Fatal(fmt.Errorf("history storage failure ignored"))
	}
}

func TestIndependentPanelsShareTargetsAndDropFastRateWhenStopped(t *testing.T) {
	m := lagTarget{"M", "X"}
	n := lagTarget{"N", "Z"}
	y := lagTarget{"Y", "W"}
	plan := lagPlan{Version: 2, Interval: 10, Panels: []lagPanel{
		{ID: "A", Enabled: true, Interval: 3, Range: 5, Targets: []lagTarget{m, n}},
		{ID: "B", Enabled: true, Interval: 10, Range: 60, Targets: []lagTarget{m, y}},
	}}
	if err := validateLagPlan(plan, nil); err != nil {
		t.Fatal(err)
	}
	schedule := activeLagSchedule(plan)
	if len(schedule) != 3 || schedule[lagKey(m)].Seconds != 3 || schedule[lagKey(y)].Seconds != 10 {
		t.Fatalf("unexpected dedup schedule: %+v", schedule)
	}
	now := time.Now()
	next := map[string]time.Time{lagKey(m): now.Add(3 * time.Second), lagKey(n): now.Add(3 * time.Second), lagKey(y): now.Add(10 * time.Second)}
	due := dueLagTargets(schedule, next, now.Add(3*time.Second))
	if len(due) != 2 {
		t.Fatalf("10 second target sampled early: %+v", due)
	}
	plan.Panels[0].Enabled = false
	schedule = activeLagSchedule(plan)
	if len(schedule) != 2 || schedule[lagKey(m)].Seconds != 10 {
		t.Fatalf("stopping A interrupted B or kept fast rate: %+v", schedule)
	}
	if _, exists := schedule[lagKey(n)]; exists {
		t.Fatal("stopped-only target still sampled")
	}
	plan.Panels[1].Enabled = false
	if len(activeLagSchedule(plan)) != 0 {
		t.Fatal("all stopped must produce no Kafka work")
	}
}
func TestLegacyLagPlanMigratesAndRetainsNames(t *testing.T) {
	old := lagPlan{Enabled: true, Interval: 10, Panels: []lagPanel{{ID: "old", Name: "订单", Targets: []lagTarget{{"M", "X"}}}}}
	migrated := normalizeLagPlan(old)
	if migrated.Version != 2 || !migrated.Panels[0].Enabled || migrated.Panels[0].Interval != 10 || migrated.Panels[0].Range != 5 || migrated.Panels[0].Name != "订单" {
		t.Fatalf("bad migration: %+v", migrated)
	}
	migrated.Panels[0].Range = 60
	migrated.Panels[0].Interval = 3
	migrated.Panels[0].Enabled = false
	again := normalizeLagPlan(migrated)
	if again.Panels[0].Range != 60 || again.Panels[0].Enabled || again.Panels[0].Interval != 3 {
		t.Fatal("v2 independent settings overwritten")
	}
}
func TestIndependentPanelSettingsRoundTrip(t *testing.T) {
	dir := t.TempDir()
	v := &connectionVault{items: []savedConnection{{ID: "M"}, {ID: "N"}, {ID: "Y"}}}
	m, err := newLagMonitor(dir, v)
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	// Keep these charts stopped so this storage test makes no Kafka calls.
	plan := lagPlan{Version: 2, Interval: 10, Panels: []lagPanel{{ID: "A", Name: "A", Interval: 3, Range: 5, Targets: []lagTarget{{"M", "X"}, {"N", "Z"}}}, {ID: "B", Name: "B", Interval: 10, Range: 60, Targets: []lagTarget{{"M", "X"}, {"Y", "W"}}}}}
	raw, _ := json.Marshal(plan)
	w := httptest.NewRecorder()
	m.wrap(http.NotFoundHandler()).ServeHTTP(w, httptest.NewRequest("POST", "/api/v1/lag-monitor", strings.NewReader(string(raw))))
	if w.Code != 200 {
		t.Fatalf("save: %d %s", w.Code, w.Body.String())
	}
	data, err := os.ReadFile(filepath.Join(dir, "consumer-lag.json"))
	if err != nil {
		t.Fatal(err)
	}
	var saved lagPlan
	if err = json.Unmarshal(data, &saved); err != nil {
		t.Fatal(err)
	}
	if len(saved.Panels) != 2 || saved.Panels[0].Interval != 3 || saved.Panels[1].Range != 60 {
		t.Fatalf("independent settings not retained: %+v", saved)
	}
}

func TestLegacyFileWithoutVersionStartsSuccessfully(t *testing.T) {
	dir := t.TempDir()
	raw := `{"enabled":false,"interval":10,"panels":[{"id":"old","name":"旧图表","targets":[]}],"revision":7}`
	if err := os.WriteFile(filepath.Join(dir, "consumer-lag.json"), []byte(raw), 0600); err != nil {
		t.Fatal(err)
	}
	m, err := newLagMonitor(dir, &connectionVault{})
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if m.plan.Panels[0].Interval != 10 || m.plan.Panels[0].Range != 5 || m.plan.Revision != 7 {
		t.Fatalf("legacy file not migrated: %+v", m.plan)
	}
}
