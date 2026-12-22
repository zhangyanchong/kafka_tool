package server

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/twmb/franz-go/pkg/kerr"
	"github.com/twmb/franz-go/pkg/kmsg"
	"kafka-tool/backend/server/logic"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"time"
)

type monitorConfig struct {
	Enabled         bool     `json:"enabled"`
	Groups          []string `json:"groups"`
	ExpectedBrokers int      `json:"expectedBrokers"`
	LagThreshold    int64    `json:"lagThreshold"`
}
type monitorGroup struct {
	Issues       []string `json:"issues"`
	GrowthStreak int      `json:"growthStreak"`
	EmptyStreak  int      `json:"emptyStreak"`
	ID           string   `json:"id"`
	State        string   `json:"state"`
	Members      int      `json:"members"`
	Lag          int64    `json:"lag"`
	Committed    int64    `json:"committed"`
	Error        string   `json:"error,omitempty"`
}
type monitorTopicIssue struct {
	Topic   string `json:"topic"`
	Problem string `json:"problem"`
}
type monitorSample struct {
	KafkaStatus string              `json:"kafkaStatus"`
	KafkaIssues []string            `json:"kafkaIssues"`
	TopicIssues []monitorTopicIssue `json:"topicIssues"`
	Failures    int                 `json:"failures"`
	Time        time.Time           `json:"time"`
	Status      string              `json:"status"`
	DurationMS  int64               `json:"durationMs"`
	Brokers     int                 `json:"brokers"`
	Topics      int                 `json:"topics"`
	Issues      []string            `json:"issues"`
	Groups      []monitorGroup      `json:"groups"`
}
type monitorEntry struct {
	Config  monitorConfig   `json:"config"`
	Samples []monitorSample `json:"samples"`
}
type clusterMonitor struct {
	mu           sync.Mutex
	ctx          context.Context
	cancel       context.CancelFunc
	workers      sync.WaitGroup
	vault        *connectionVault
	path         string
	entries      map[string]monitorEntry
	pending      map[string]bool
	running      bool
	storageError string
}

func newClusterMonitor(dir string, v *connectionVault) *clusterMonitor {
	ctx, cancel := context.WithCancel(context.Background())
	m := &clusterMonitor{ctx: ctx, cancel: cancel, vault: v, path: filepath.Join(dir, "monitor.json"), entries: map[string]monitorEntry{}, pending: map[string]bool{}}
	if data, err := os.ReadFile(m.path); err == nil {
		if err = json.Unmarshal(data, &m.entries); err != nil {
			m.entries = map[string]monitorEntry{}
			m.storageError = "监控存储读取失败：" + err.Error()
		}
	} else if !os.IsNotExist(err) {
		m.storageError = "监控存储读取失败：" + err.Error()
	}
	if m.entries == nil {
		m.entries = map[string]monitorEntry{}
	}
	v.onConnectionsChanged = m.syncDefaults
	m.syncDefaults()
	return m
}
func trimMonitorSamples(samples []monitorSample, now time.Time) []monitorSample {
	cutoff := now.Add(-3 * 24 * time.Hour)
	kept := make([]monitorSample, 0, len(samples))
	for _, s := range samples {
		if !s.Time.Before(cutoff) {
			kept = append(kept, s)
		}
	}
	if len(kept) > 4320 {
		kept = kept[len(kept)-4320:]
	}
	return kept
}
func (m *clusterMonitor) syncDefaults() {
	m.vault.mu.Lock()
	profiles := append([]savedConnection{}, m.vault.items...)
	m.vault.mu.Unlock()
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.ctx.Err() != nil {
		return
	}
	changed := false
	for _, p := range profiles {
		if _, exists := m.entries[p.ID]; !exists {
			m.entries[p.ID] = monitorEntry{Config: monitorConfig{Enabled: true, ExpectedBrokers: p.BrokerCount, LagThreshold: 10000, Groups: []string{}}, Samples: []monitorSample{}}
			changed = true
		}
	}
	for id, e := range m.entries {
		kept := trimMonitorSamples(e.Samples, time.Now())
		if len(kept) != len(e.Samples) {
			e.Samples = kept
			m.entries[id] = e
			changed = true
		}
	}
	if changed {
		if err := m.saveLocked(); err != nil {
			m.storageError = "监控设置保存失败"
		}
	}
	m.startLocked()
}
func (m *clusterMonitor) saveLocked() error {
	data, err := json.Marshal(m.entries)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(m.path), ".monitor-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(data); err != nil {
		f.Close()
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return os.Rename(f.Name(), m.path)
}
func (m *clusterMonitor) startLocked() {
	if m.running || m.ctx.Err() != nil {
		return
	}
	for _, e := range m.entries {
		if e.Config.Enabled {
			m.running = true
			m.workers.Add(1)
			go m.run()
			return
		}
	}
}
func monitorInterval(e monitorEntry) time.Duration {
	if len(e.Samples) == 0 {
		return time.Minute
	}
	failures := e.Samples[len(e.Samples)-1].Failures
	if failures > 5 {
		failures = 5
	}
	if failures < 1 {
		failures = 1
	}
	return time.Duration(failures) * time.Minute
}
func (m *clusterMonitor) Close() {
	m.mu.Lock()
	m.cancel()
	m.mu.Unlock()
	m.workers.Wait()
}

func (m *clusterMonitor) run() {
	defer m.workers.Done()
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for m.ctx.Err() == nil {
		m.mu.Lock()
		ids := []string{}
		active := false
		for id, e := range m.entries {
			if !e.Config.Enabled {
				continue
			}
			active = true
			if m.pending[id] || len(e.Samples) == 0 || time.Since(e.Samples[len(e.Samples)-1].Time) >= monitorInterval(e) {
				ids = append(ids, id)
			}
		}
		if !active {
			m.running = false
			m.mu.Unlock()
			return
		}
		m.mu.Unlock()
		for _, id := range ids {
			if m.ctx.Err() != nil {
				return
			}
			m.sample(id)
		}
		select {
		case <-m.ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
func (m *clusterMonitor) sample(id string) {
	m.mu.Lock()
	entry := m.entries[id]
	delete(m.pending, id)
	m.mu.Unlock()
	if !entry.Config.Enabled {
		return
	}
	m.vault.mu.Lock()
	var profile *savedConnection
	for _, c := range m.vault.items {
		if c.ID == id {
			copy := c
			profile = &copy
			break
		}
	}
	m.vault.mu.Unlock()
	if profile == nil {
		m.mu.Lock()
		e := m.entries[id]
		e.Config.Enabled = false
		m.entries[id] = e
		m.mu.Unlock()
		return
	}
	s := monitorSample{KafkaStatus: "未知", KafkaIssues: []string{}, TopicIssues: []monitorTopicIssue{}, Time: time.Now().UTC(), Status: "正常", Issues: []string{}, Groups: []monitorGroup{}}
	started := time.Now()
	client, _, err := logic.OpenClient(profile.Config)
	if err != nil {
		s.Status = "未知"
		s.Issues = append(s.Issues, "创建连接失败")
	} else {
		defer client.Close()
		ctx, cancel := context.WithTimeout(m.ctx, 20*time.Second)
		defer cancel()
		req := kmsg.NewPtrMetadataRequest()
		req.Topics = nil
		req.AllowAutoTopicCreation = false
		md, e := req.RequestWith(ctx, client)
		if e != nil {
			s.Status = "未知"
			s.Issues = append(s.Issues, "元数据检查失败（连接、权限或超时）")
		} else {
			if len(md.Brokers) == 0 || md.ControllerID < 0 {
				s.Status = "未知"
				s.Issues = append(s.Issues, "Broker 或 Controller 元数据不完整")
			}
			s.Brokers = len(md.Brokers)
			s.Topics = len(md.Topics)
			if entry.Config.ExpectedBrokers > 0 && s.Brokers < entry.Config.ExpectedBrokers {
				s.Issues = append(s.Issues, fmt.Sprintf("Broker 数量不足：%d / %d", s.Brokers, entry.Config.ExpectedBrokers))
			}
			s.KafkaStatus = "正常"
			if len(s.Issues) > 0 {
				s.KafkaStatus = "异常"
			}
			s.KafkaIssues = append(s.KafkaIssues, s.Issues...)
			for _, t := range md.Topics {
				name := "未知 Topic"
				if t.Topic != nil {
					name = *t.Topic
				}
				if t.ErrorCode != 0 {
					s.Status = "未知"
					s.TopicIssues = append(s.TopicIssues, monitorTopicIssue{Topic: name, Problem: fmt.Sprintf("无法检查 Topic：%v", kerr.ErrorForCode(t.ErrorCode))})
					s.Issues = append(s.Issues, fmt.Sprintf("%s：%v", name, kerr.ErrorForCode(t.ErrorCode)))
					continue
				}
				for _, p := range t.Partitions {
					reasons := []string{}
					if p.Leader < 0 {
						reasons = append(reasons, "没有可用 Leader，分区无法正常读写")
					}
					if len(p.ISR) < len(p.Replicas) {
						reasons = append(reasons, fmt.Sprintf("副本未同步：%d 个副本中只有 %d 个保持同步", len(p.Replicas), len(p.ISR)))
					}
					if len(p.OfflineReplicas) > 0 {
						reasons = append(reasons, fmt.Sprintf("%d 个副本离线", len(p.OfflineReplicas)))
					}
					if p.ErrorCode != 0 {
						reasons = append(reasons, fmt.Sprintf("检查返回错误：%v", kerr.ErrorForCode(p.ErrorCode)))
					}
					if len(reasons) > 0 {
						s.TopicIssues = append(s.TopicIssues, monitorTopicIssue{Topic: name, Problem: fmt.Sprintf("分区 %d：%s", p.Partition, strings.Join(reasons, "；"))})
						s.Issues = append(s.Issues, fmt.Sprintf("%s 分区 %d：%s", name, p.Partition, strings.Join(reasons, "；")))
					}
				}
			}
		}
		for _, id := range entry.Config.Groups {
			g := monitorGroup{ID: id}
			r, e := logic.FindConsumerPartitions(ctx, client, id)
			if e != nil {
				g.Error = "检查失败（连接、权限或超时）"
			} else {
				g.State = r.State
				g.Members = len(r.Members)
				g.Lag = r.TotalLag
				if !r.MembersAvailable {
					g.Error = "成员状态不可用"
				}
				if len(r.Items) == 0 {
					g.Error = "无可用消费进度"
				}
				for _, p := range r.Items {
					g.Committed += p.CommittedOffset
					if p.ErrorMessage != "" || !p.HasCommitted {
						g.Error = "部分分区消费进度不可用"
					}
				}

			}
			if g.Error != "" {
				s.Status = "未知"
				s.Issues = append(s.Issues, id+"："+g.Error)
			}
			s.Groups = append(s.Groups, g)
		}
	}
	if s.KafkaStatus == "未知" {
		s.KafkaIssues = append([]string{}, s.Issues...)
	}
	if s.Status == "正常" && len(s.Issues) > 0 {
		s.Status = "需关注"
	}
	s.DurationMS = time.Since(started).Milliseconds()
	if s.Status == "未知" {
		s.Failures = 1
		if len(entry.Samples) > 0 {
			s.Failures += entry.Samples[len(entry.Samples)-1].Failures
		}
		if s.Failures >= 3 {
			s.Status = "异常"
			s.Issues = append(s.Issues, "连续多次检查失败，请检查连接和权限")
		}
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	current := m.entries[id]
	if m.ctx.Err() != nil || !current.Config.Enabled || !reflect.DeepEqual(current.Config, entry.Config) {
		return
	}
	var previous []monitorGroup
	if len(entry.Samples) > 0 && s.Time.Sub(entry.Samples[len(entry.Samples)-1].Time) < 3*time.Minute {
		previous = entry.Samples[len(entry.Samples)-1].Groups
	}
	for i := range s.Groups {
		var old *monitorGroup
		for j := range previous {
			if previous[j].ID == s.Groups[i].ID {
				old = &previous[j]
				break
			}
		}
		evaluateMonitorGroup(&s.Groups[i], old)
		for _, issue := range s.Groups[i].Issues {
			s.Issues = append(s.Issues, s.Groups[i].ID+"："+issue)
			if s.Status == "正常" {
				s.Status = "需关注"
			}
		}
	}
	current.Samples = append(current.Samples, s)
	current.Samples = trimMonitorSamples(current.Samples, time.Now())
	m.entries[id] = current
	if err := m.saveLocked(); err != nil {
		m.storageError = "监控记录保存失败"
	} else {
		m.storageError = ""
	}
}

// Require repeated successful samples to avoid flagging a brief restart or traffic spike.
func evaluateMonitorGroup(g *monitorGroup, previous *monitorGroup) {
	g.Issues = []string{}
	g.GrowthStreak = 0
	g.EmptyStreak = 0
	if g.Error != "" {
		return
	}
	if g.Members == 0 {
		g.EmptyStreak = 1
	}
	if previous != nil && previous.Error == "" {
		if g.Members == 0 {
			g.EmptyStreak = previous.EmptyStreak + 1
		}
		if g.Lag > previous.Lag {
			g.GrowthStreak = previous.GrowthStreak + 1
		}
	}
	if g.EmptyStreak >= 2 {
		g.Issues = append(g.Issues, "连续两次检查无消费者在线")
	}
	if g.GrowthStreak >= 3 {
		g.Issues = append(g.Issues, "积压连续三次增长")
	}
}
func (m *clusterMonitor) wrap(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/cluster-monitor" {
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
		m.mu.Lock()
		defer m.mu.Unlock()
		if r.Method == "GET" {
			items := map[string]monitorEntry{}
			id := r.URL.Query().Get("id")
			for key, e := range m.entries {
				if id != "" && key != id {
					continue
				}
				if (id == "" || r.URL.Query().Get("latest") == "1") && len(e.Samples) > 1 {
					e.Samples = e.Samples[len(e.Samples)-1:]
				}
				items[key] = e
			}
			profileJSON(w, 200, map[string]any{"items": items, "storageError": m.storageError})
			return
		}
		if r.Method != "POST" {
			profileJSON(w, 405, map[string]string{"message": "不支持的请求方法"})
			return
		}
		var body struct {
			ID     string        `json:"id"`
			Config monitorConfig `json:"config"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&body); err != nil {
			profileJSON(w, 400, map[string]string{"message": "监控配置格式不正确"})
			return
		}
		m.vault.mu.Lock()
		found := false
		for _, c := range m.vault.items {
			if c.ID == body.ID {
				found = true
			}
		}
		m.vault.mu.Unlock()
		if !found {
			profileJSON(w, 404, map[string]string{"message": "请先保存集群连接"})
			return
		}
		if body.Config.ExpectedBrokers < 0 || body.Config.LagThreshold < 1 || len(body.Config.Groups) > 50 {
			profileJSON(w, 400, map[string]string{"message": "预期 Broker 数须非负，积压阈值须大于 0，最多关注 50 个消费组"})
			return
		}
		seen := map[string]bool{}
		groups := []string{}
		for _, g := range body.Config.Groups {
			g = strings.TrimSpace(g)
			if g != "" && !seen[g] {
				groups = append(groups, g)
				seen[g] = true
			}
		}
		body.Config.Groups = groups
		old, exists := m.entries[body.ID]
		e := old
		e.Config = body.Config
		m.entries[body.ID] = e
		if err := m.saveLocked(); err != nil {
			if exists {
				m.entries[body.ID] = old
			} else {
				delete(m.entries, body.ID)
			}
			profileJSON(w, 500, map[string]string{"message": "保存监控配置失败"})
			return
		}
		if !reflect.DeepEqual(old.Config.Groups, e.Config.Groups) || (!old.Config.Enabled && e.Config.Enabled) {
			m.pending[body.ID] = true
		}
		m.startLocked()
		profileJSON(w, 200, e)
	})
}
