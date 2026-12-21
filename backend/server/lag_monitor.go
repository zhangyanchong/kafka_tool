package server

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"
	"kafka-tool/backend/server/logic"
	"kafka-tool/backend/server/model"
)

type lagTarget struct {
	ClusterID string `json:"clusterId"`
	GroupID   string `json:"groupId"`
}
type lagPanel struct {
	Enabled  bool        `json:"enabled"`
	Interval int         `json:"interval"`
	Range    int         `json:"range"`
	Name     string      `json:"name,omitempty"`
	ID       string      `json:"id"`
	Targets  []lagTarget `json:"targets"`
}
type lagPlan struct {
	Version  int        `json:"version"`
	Enabled  bool       `json:"enabled"`
	Interval int        `json:"interval"`
	Panels   []lagPanel `json:"panels"`
	Revision int64      `json:"revision"`
}
type lagPoint struct {
	Time  int64  `json:"time"`
	Lag   *int64 `json:"lag"`
	Error string `json:"error,omitempty"`
}
type lagFrameItem struct {
	lagTarget
	Lag   *int64 `json:"lag"`
	Error string `json:"error,omitempty"`
}
type lagFrame struct {
	Time  int64          `json:"time"`
	Items []lagFrameItem `json:"items"`
}
type lagMonitor struct {
	mu             sync.Mutex
	vault          *connectionVault
	dir            string
	plan           lagPlan
	history        map[string][]lagPoint
	storageError   string
	busy           bool
	next           time.Time
	nextTargets    map[string]time.Time
	cancelSample   context.CancelFunc
	wake           chan struct{}
	ctx            context.Context
	cancel         context.CancelFunc
	done           chan struct{}
	read           func(context.Context, model.ConnectionRequest, []string) (model.LagSnapshotResponse, error)
	clientRevision int64
	closeClients   func()
}

func lagKey(target lagTarget) string {
	data, _ := json.Marshal([]string{target.ClusterID, target.GroupID})
	return string(data)
}
func lagTargets(plan lagPlan) map[string]lagTarget {
	result := map[string]lagTarget{}
	for _, panel := range plan.Panels {
		for _, target := range panel.Targets {
			result[lagKey(target)] = target
		}
	}
	return result
}
func newLagMonitor(dir string, v *connectionVault) (*lagMonitor, error) {
	ctx, cancel := context.WithCancel(context.Background())
	m := &lagMonitor{vault: v, dir: dir, history: map[string][]lagPoint{}, plan: lagPlan{Version: 2, Interval: 10, Panels: []lagPanel{}}, wake: make(chan struct{}, 1), ctx: ctx, cancel: cancel, done: make(chan struct{})}
	data, err := os.ReadFile(filepath.Join(dir, "consumer-lag.json"))
	if err == nil {
		m.plan.Version = 0 // Old files omit the version field.
		if err = json.Unmarshal(data, &m.plan); err != nil {
			cancel()
			return nil, fmt.Errorf("消费组监控配置损坏，请恢复备份")
		}
		m.plan = normalizeLagPlan(m.plan)
		if err = validateLagPlan(m.plan, nil); err != nil {
			cancel()
			return nil, err
		}
	} else if !os.IsNotExist(err) {
		cancel()
		return nil, err
	}
	if err = m.loadHistory(time.Now()); err != nil {
		cancel()
		return nil, err
	}
	type pooled struct {
		config model.ConnectionRequest
		client *kgo.Client
	}
	var clientMu sync.Mutex
	clients := map[string]pooled{}
	m.read = func(ctx context.Context, config model.ConnectionRequest, groups []string) (model.LagSnapshotResponse, error) {
		raw, _ := json.Marshal(config)
		key := string(raw)
		clientMu.Lock()
		entry, ok := clients[key]
		if !ok {
			client, _, err := logic.OpenClient(config)
			if err != nil {
				clientMu.Unlock()
				return model.LagSnapshotResponse{}, err
			}
			entry = pooled{config, client}
			clients[key] = entry
		}
		clientMu.Unlock()
		return logic.ReadGroupLag(ctx, entry.client, groups)
	}
	m.closeClients = func() {
		clientMu.Lock()
		defer clientMu.Unlock()
		for key, entry := range clients {
			entry.client.Close()
			delete(clients, key)
		}
	}
	go m.loop()
	return m, nil
}

type lagScheduleItem struct {
	Target  lagTarget
	Seconds int
}

func normalizeLagPlan(plan lagPlan) lagPlan {
	if plan.Version < 2 {
		for i := range plan.Panels {
			plan.Panels[i].Interval = plan.Interval
			plan.Panels[i].Range = 5
			plan.Panels[i].Enabled = plan.Enabled && len(plan.Panels[i].Targets) > 0
		}
	}
	plan.Version = 2
	plan.Enabled = false
	for _, panel := range plan.Panels {
		if panel.Enabled {
			plan.Enabled = true
		}
	}
	return plan
}
func activeLagSchedule(plan lagPlan) map[string]lagScheduleItem {
	result := map[string]lagScheduleItem{}
	for _, panel := range plan.Panels {
		if !panel.Enabled {
			continue
		}
		for _, target := range panel.Targets {
			key := lagKey(target)
			old, ok := result[key]
			if !ok || panel.Interval < old.Seconds {
				result[key] = lagScheduleItem{target, panel.Interval}
			}
		}
	}
	return result
}
func dueLagTargets(schedule map[string]lagScheduleItem, next map[string]time.Time, now time.Time) map[string]lagTarget {
	result := map[string]lagTarget{}
	for key, item := range schedule {
		if !now.Before(next[key]) {
			result[key] = item.Target
		}
	}
	return result
}
func validateLagPlan(plan lagPlan, profiles map[string]bool) error {
	if plan.Interval != 1 && plan.Interval != 3 && plan.Interval != 5 && plan.Interval != 10 && plan.Interval != 30 {
		return fmt.Errorf("采样间隔仅支持 1、3、5、10、30 秒")
	}
	if len(plan.Panels) > 10 {
		return fmt.Errorf("最多保存 10 张图表")
	}
	if plan.Version < 2 {
		plan = normalizeLagPlan(plan)
	}
	ids := map[string]bool{}
	for _, panel := range plan.Panels {
		if panel.Interval != 1 && panel.Interval != 3 && panel.Interval != 5 && panel.Interval != 10 && panel.Interval != 30 {
			return fmt.Errorf("图表采样间隔无效")
		}
		if panel.Range != 1 && panel.Range != 5 && panel.Range != 15 && panel.Range != 60 && panel.Range != 1440 {
			return fmt.Errorf("图表显示范围无效")
		}
		if panel.Enabled && len(panel.Targets) == 0 {
			return fmt.Errorf("请先为要启动的图表选择消费组")
		}
		if len([]rune(panel.Name)) > 40 {
			return fmt.Errorf("图表名称最多 40 个字符")
		}
		if panel.ID == "" || len(panel.ID) > 100 || ids[panel.ID] || len(panel.Targets) > 10 {
			return fmt.Errorf("图表配置无效或每张图超过 10 个消费组")
		}
		ids[panel.ID] = true
		for _, target := range panel.Targets {
			if target.ClusterID == "" || len(target.ClusterID) > 100 || strings.TrimSpace(target.GroupID) == "" || len(target.GroupID) > 1024 {
				return fmt.Errorf("集群或消费组标识无效")
			}
			if profiles != nil && !profiles[target.ClusterID] {
				return fmt.Errorf("集群配置已不存在，请重新选择")
			}
		}
	}
	total := len(lagTargets(plan))
	fast := 0
	for _, item := range activeLagSchedule(plan) {
		if item.Seconds == 1 {
			fast++
		}
	}
	if total > 50 || fast > 10 {
		return fmt.Errorf("最多监控 50 个不同消费组，1 秒模式最多 10 个")
	}
	if plan.Enabled && total == 0 {
		return fmt.Errorf("请先选择消费组")
	}
	return nil
}
func (m *lagMonitor) loadHistory(now time.Time) error {
	selected := lagTargets(m.plan)
	for _, date := range []time.Time{now.Add(-24 * time.Hour), now} {
		name := filepath.Join(m.dir, "consumer-lag-"+date.UTC().Format("2006-01-02")+".jsonl")
		file, err := os.Open(name)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return fmt.Errorf("消费积压历史读取失败：%w", err)
		}
		scanner := bufio.NewScanner(file)
		scanner.Buffer(make([]byte, 4096), 2<<20)
		for scanner.Scan() {
			if len(scanner.Bytes()) == 0 {
				continue
			}
			var frame lagFrame
			if err = json.Unmarshal(scanner.Bytes(), &frame); err != nil {
				m.storageError = "部分历史记录损坏，已跳过；请检查服务器磁盘"
				continue
			}
			if frame.Time < now.Add(-24*time.Hour).UnixMilli() || frame.Time > now.Add(time.Minute).UnixMilli() {
				continue
			}
			for _, item := range frame.Items {
				key := lagKey(item.lagTarget)
				if _, ok := selected[key]; ok {
					m.history[key] = append(m.history[key], lagPoint{frame.Time, item.Lag, item.Error})
				}
			}
		}
		scanErr := scanner.Err()
		file.Close()
		if scanErr != nil {
			return fmt.Errorf("消费积压历史读取失败：%w", scanErr)
		}
	}
	for key, points := range m.history {
		sort.SliceStable(points, func(i, j int) bool { return points[i].Time < points[j].Time })
		m.history[key] = points
	}
	return nil
}
func (m *lagMonitor) loop() {
	defer close(m.done)
	defer m.closeClients()
	ticker := time.NewTicker(250 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-m.ctx.Done():
			return
		case <-ticker.C:
		case <-m.wake:
		}
		m.mu.Lock()
		due := len(dueLagTargets(activeLagSchedule(m.plan), m.nextTargets, time.Now())) > 0
		m.mu.Unlock()
		if due {
			m.sample()
		}
	}
}
func (m *lagMonitor) sample() {
	m.mu.Lock()
	plan := m.plan
	selected := dueLagTargets(activeLagSchedule(plan), m.nextTargets, time.Now())
	if len(selected) == 0 {
		m.mu.Unlock()
		return
	}
	ctx, cancel := context.WithTimeout(m.ctx, 20*time.Second)
	m.cancelSample = cancel
	m.busy = true
	m.mu.Unlock()
	defer cancel()
	m.vault.mu.Lock()
	profiles := map[string]model.ConnectionRequest{}
	for _, profile := range m.vault.items {
		profiles[profile.ID] = profile.Config
	}
	m.vault.mu.Unlock()
	byCluster := map[string][]string{}
	for _, target := range selected {
		byCluster[target.ClusterID] = append(byCluster[target.ClusterID], target.GroupID)
	}
	started := time.Now()
	frame := lagFrame{Time: started.UTC().UnixMilli(), Items: []lagFrameItem{}}
	var resultMu sync.Mutex
	var wg sync.WaitGroup
	slots := make(chan struct{}, 2)
	for clusterID, groups := range byCluster {
		wg.Add(1)
		go func(clusterID string, groups []string) {
			defer wg.Done()
			var response model.LagSnapshotResponse
			var err error
			select {
			case slots <- struct{}{}:
				defer func() { <-slots }()
			case <-ctx.Done():
				err = ctx.Err()
			}
			if err == nil {
				if config, ok := profiles[clusterID]; ok {
					response, err = m.read(ctx, config, groups)
				} else {
					err = fmt.Errorf("集群配置已删除")
				}
			}
			items := map[string]model.GroupLagSample{}
			for _, item := range response.Items {
				items[item.GroupID] = item
			}
			resultMu.Lock()
			defer resultMu.Unlock()
			for _, group := range groups {
				item, ok := items[group]
				point := lagFrameItem{lagTarget: lagTarget{clusterID, group}, Lag: item.Lag, Error: item.Error}
				if err != nil {
					point.Lag = nil
					point.Error = "采样失败，请检查集群连接或权限"
				} else if !ok || (point.Lag == nil && point.Error == "") {
					point.Lag = nil
					point.Error = "暂无有效积压数据"
				}
				frame.Items = append(frame.Items, point)
			}
		}(clusterID, groups)
	}
	wg.Wait()
	m.mu.Lock()
	defer m.mu.Unlock()
	m.busy = false
	m.cancelSample = nil
	if m.ctx.Err() != nil {
		return
	}
	schedule := activeLagSchedule(m.plan)
	if m.nextTargets == nil {
		m.nextTargets = map[string]time.Time{}
	}
	kept := frame.Items[:0]
	for _, item := range frame.Items {
		key := lagKey(item.lagTarget)
		if task, ok := schedule[key]; ok {
			kept = append(kept, item)
			next := started.Add(time.Duration(task.Seconds) * time.Second)
			if next.Before(time.Now()) {
				next = time.Now().Add(time.Duration(task.Seconds) * time.Second)
			}
			m.nextTargets[key] = next
		}
	}
	frame.Items = kept
	if len(frame.Items) == 0 {
		return
	}
	if err := m.appendFrame(frame); err != nil {
		m.storageError = "积压历史保存失败，请检查磁盘空间或权限"
	} else {
		m.storageError = ""
	}
	m.ingest(frame, time.Now())
	// Connections may have changed while the process was running. Release the
	// small pool between configuration revisions, not during active requests.
}
func (m *lagMonitor) ingest(frame lagFrame, now time.Time) {
	selected := lagTargets(m.plan)
	for _, item := range frame.Items {
		key := lagKey(item.lagTarget)
		if _, ok := selected[key]; ok {
			points := m.history[key]
			if len(points) == 0 || frame.Time > points[len(points)-1].Time {
				m.history[key] = append(points, lagPoint{frame.Time, item.Lag, item.Error})
			}
		}
	}
	cutoff := now.Add(-24 * time.Hour).UnixMilli()
	for key, points := range m.history {
		if _, ok := selected[key]; !ok {
			delete(m.history, key)
			continue
		}
		n := sort.Search(len(points), func(i int) bool { return points[i].Time >= cutoff })
		if n > len(points)/2 {
			kept := make([]lagPoint, len(points)-n)
			copy(kept, points[n:])
			m.history[key] = kept
		} else if n > 0 {
			m.history[key] = points[n:]
		}
	}
}
func (m *lagMonitor) appendFrame(frame lagFrame) error {
	data, err := json.Marshal(frame)
	if err != nil {
		return err
	}
	name := filepath.Join(m.dir, "consumer-lag-"+time.UnixMilli(frame.Time).UTC().Format("2006-01-02")+".jsonl")
	f, err := os.OpenFile(name, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	// Leading newline also isolates a partial last record after a process crash.
	_, err = f.Write(append(append([]byte{'\n'}, data...), '\n'))
	if err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	files, _ := filepath.Glob(filepath.Join(m.dir, "consumer-lag-*.jsonl"))
	oldest := time.UnixMilli(frame.Time).UTC().Add(-24 * time.Hour).Format("2006-01-02")
	for _, file := range files {
		date := strings.TrimSuffix(strings.TrimPrefix(filepath.Base(file), "consumer-lag-"), ".jsonl")
		if date < oldest {
			if err = os.Remove(file); err != nil {
				return err
			}
		}
	}
	return nil
}
func saveLagPlan(path string, plan lagPlan) error {
	data, err := json.Marshal(plan)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(path), ".consumer-lag-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(data); err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), path)
}
func bucketLagPoints(points []lagPoint, cutoff int64, step int64) []lagPoint {
	out := []lagPoint{}
	var best *lagPoint
	bucket := int64(-1)
	flush := func() {
		if best != nil {
			out = append(out, *best)
		}
	}
	for _, point := range points {
		if point.Time < cutoff {
			continue
		}
		b := (point.Time - cutoff) / step
		if b != bucket {
			flush()
			p := point
			best = &p
			bucket = b
			continue
		}
		if point.Lag == nil || (best.Lag != nil && *point.Lag >= *best.Lag) {
			p := point
			best = &p
		}
	}
	flush()
	return out
}
func (m *lagMonitor) wrap(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/lag-monitor" {
			next.ServeHTTP(w, r)
			return
		}
		if r.Method == "OPTIONS" {
			w.Header().Set("Access-Control-Allow-Origin", "http://localhost:5173")
			w.Header().Set("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
			w.WriteHeader(204)
			return
		}
		if r.Method == "POST" {
			var plan lagPlan
			if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128<<10)).Decode(&plan); err != nil {
				profileJSON(w, 400, map[string]string{"message": "监控设置格式错误"})
				return
			}
			m.vault.mu.Lock()
			profiles := map[string]bool{}
			for _, profile := range m.vault.items {
				profiles[profile.ID] = true
			}
			m.vault.mu.Unlock()
			plan = normalizeLagPlan(plan)
			if err := validateLagPlan(plan, profiles); err != nil {
				profileJSON(w, 400, map[string]string{"message": err.Error()})
				return
			}
			m.mu.Lock()
			defer m.mu.Unlock()
			if plan.Revision != m.plan.Revision {
				profileJSON(w, 409, map[string]string{"message": "监控设置已在其他页面更新，请重新加载后再保存"})
				return
			}
			plan.Revision++
			if err := saveLagPlan(filepath.Join(m.dir, "consumer-lag.json"), plan); err != nil {
				profileJSON(w, 500, map[string]string{"message": "后台监控设置保存失败，请检查磁盘权限"})
				return
			}
			previous := activeLagSchedule(m.plan)
			m.plan = plan
			schedule := activeLagSchedule(plan)
			if m.nextTargets == nil {
				m.nextTargets = map[string]time.Time{}
			}
			for key := range m.nextTargets {
				if _, ok := schedule[key]; !ok {
					delete(m.nextTargets, key)
				}
			}
			for key, item := range schedule {
				old, ok := previous[key]
				if !ok || item.Seconds < old.Seconds {
					m.nextTargets[key] = time.Time{}
				} else if item.Seconds > old.Seconds {
					points := m.history[key]
					if len(points) > 0 {
						m.nextTargets[key] = time.UnixMilli(points[len(points)-1].Time).Add(time.Duration(item.Seconds) * time.Second)
					}
				}
			}
			m.ingest(lagFrame{}, time.Now())
			select {
			case m.wake <- struct{}{}:
			default:
			}
			profileJSON(w, 200, map[string]any{"config": m.plan})
			return
		}
		if r.Method != "GET" {
			profileJSON(w, 405, map[string]string{"message": "不支持的请求方法"})
			return
		}
		minutes, _ := strconv.Atoi(r.URL.Query().Get("minutes"))
		if minutes != 1 && minutes != 5 && minutes != 15 && minutes != 60 && minutes != 1440 {
			minutes = 5
		}
		now := time.Now()
		cutoff := now.Add(-time.Duration(minutes) * time.Minute).UnixMilli()
		step := int64(minutes) * 60000 / 900
		if step < 1 {
			step = 1
		}
		m.mu.Lock()
		defer m.mu.Unlock()
		if r.URL.Query().Get("panels") == "1" {
			ranges := map[string]int{}
			if len(r.URL.Query().Get("ranges")) < 4096 {
				_ = json.Unmarshal([]byte(r.URL.Query().Get("ranges")), &ranges)
			}
			data := map[string]map[string][]lagPoint{}
			steps := map[string]float64{}
			for _, panel := range m.plan.Panels {
				minutes := panel.Range
				if requested, ok := ranges[panel.ID]; ok && (requested == 1 || requested == 5 || requested == 15 || requested == 60 || requested == 1440) {
					minutes = requested
				}
				step := int64(minutes) * 60000 / 900
				if step < int64(panel.Interval)*1000 {
					step = int64(panel.Interval) * 1000
				}
				rows := map[string][]lagPoint{}
				for _, target := range panel.Targets {
					key := lagKey(target)
					rows[key] = bucketLagPoints(m.history[key], now.Add(-time.Duration(minutes)*time.Minute).UnixMilli(), step)
				}
				data[panel.ID] = rows
				steps[panel.ID] = float64(step) / 1000
			}
			profileJSON(w, 200, map[string]any{"config": m.plan, "panelHistory": data, "panelSteps": steps, "history": map[string][]lagPoint{}, "storageError": m.storageError, "sampling": m.busy, "now": now.UnixMilli(), "stepSeconds": 0})
			return
		}
		history := map[string][]lagPoint{}
		for key := range lagTargets(m.plan) {
			history[key] = bucketLagPoints(m.history[key], cutoff, step)
		}
		profileJSON(w, 200, map[string]any{"config": m.plan, "history": history, "storageError": m.storageError, "sampling": m.busy, "now": now.UnixMilli(), "stepSeconds": float64(step) / 1000})
	})
}
func (m *lagMonitor) Close() error {
	m.cancel()
	m.mu.Lock()
	if m.cancelSample != nil {
		m.cancelSample()
	}
	m.mu.Unlock()
	<-m.done
	return nil
}

type lagPersistentHandler struct {
	http.Handler
	lag *lagMonitor
}

func (h *lagPersistentHandler) Close() error { return h.lag.Close() }
