package controller

import (
	"context"
	"encoding/json"
	"github.com/twmb/franz-go/pkg/kadm"
	"github.com/twmb/franz-go/pkg/kgo"
	"kafka-tool/backend/server/logic"
	"kafka-tool/backend/server/model"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
)

type lagClient struct {
	client   *kgo.Client
	gate     chan struct{}
	users    int
	used     time.Time
	groups   string
	at       time.Time
	snapshot model.LagSnapshotResponse
}

// NewLagHandler owns a small idle-expiring client pool for this read-only page.
// Existing consumer/detail/monitor APIs are deliberately left unchanged.
func NewLagHandler() http.HandlerFunc {
	var mu sync.Mutex
	clients := map[string]*lagClient{}
	slots := make(chan struct{}, 4)
	var expire func(string, *lagClient)
	expire = func(key string, entry *lagClient) {
		time.AfterFunc(2*time.Minute, func() {
			mu.Lock()
			if clients[key] != entry {
				mu.Unlock()
				return
			}
			if entry.users > 0 || time.Since(entry.used) < 2*time.Minute {
				mu.Unlock()
				expire(key, entry)
				return
			}
			delete(clients, key)
			mu.Unlock()
			entry.client.Close()
		})
	}
	return func(w http.ResponseWriter, r *http.Request) {
		var req model.LagSnapshotRequest
		if err := decodeJSON(w, r, &req); err != nil {
			writeJSON(w, 400, model.APIResponse{Message: err.Error()})
			return
		}
		if err := model.ValidateConnection(req.ConnectionRequest); err != nil {
			writeJSON(w, 400, model.APIResponse{Message: err.Error()})
			return
		}
		if len(req.Groups) == 0 || len(req.Groups) > 50 {
			writeJSON(w, 400, model.APIResponse{Message: "每个集群请选择 1～50 个消费组"})
			return
		}
		unique := map[string]bool{}
		for _, group := range req.Groups {
			if strings.TrimSpace(group) == "" || len(group) > 1024 {
				writeJSON(w, 400, model.APIResponse{Message: "消费组名称无效"})
				return
			}
			unique[group] = true
		}
		req.Groups = req.Groups[:0]
		for group := range unique {
			req.Groups = append(req.Groups, group)
		}
		sort.Strings(req.Groups)
		raw, _ := json.Marshal(req.ConnectionRequest)
		key := string(raw)
		groupRaw, _ := json.Marshal(req.Groups)
		ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
		defer cancel()
		mu.Lock()
		entry := clients[key]
		if entry == nil {
			if len(clients) >= 32 {
				mu.Unlock()
				writeJSON(w, 429, model.APIResponse{Message: "监控连接数已达上限，请稍后重试"})
				return
			}
			client, _, err := logic.OpenClient(req.ConnectionRequest)
			if err != nil {
				mu.Unlock()
				writeJSON(w, 400, model.APIResponse{Message: "无法创建监控连接，请检查集群配置"})
				return
			}
			entry = &lagClient{client: client, gate: make(chan struct{}, 1)}
			clients[key] = entry
			expire(key, entry)
		}
		entry.users++
		entry.used = time.Now()
		mu.Unlock()
		defer func() { mu.Lock(); entry.users--; entry.used = time.Now(); mu.Unlock() }()
		select {
		case entry.gate <- struct{}{}:
			defer func() { <-entry.gate }()
		case <-ctx.Done():
			writeJSON(w, 504, model.APIResponse{Message: "上次采样尚未完成，请稍后重试"})
			return
		}
		if entry.groups == string(groupRaw) && time.Since(entry.at) < time.Second {
			writeJSON(w, 200, entry.snapshot)
			return
		}
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		case <-ctx.Done():
			writeJSON(w, 504, model.APIResponse{Message: "采样繁忙或超时"})
			return
		}
		response, err := logic.ReadGroupLag(ctx, entry.client, req.Groups)
		if err != nil {
			writeJSON(w, 502, model.APIResponse{Message: err.Error()})
			return
		}
		entry.snapshot = response
		entry.groups = string(groupRaw)
		entry.at = time.Now()
		writeJSON(w, 200, response)
	}
}

// ListLagGroups discovers names only, without fetching every group's offsets.
func (h *Handler) ListLagGroups(w http.ResponseWriter, r *http.Request) {
	_, client, ctx, cancel, err := openClientFromRequest(w, r)
	if err != nil {
		return
	}
	defer cancel()
	defer client.Close()
	groups, err := kadm.NewClient(client).ListGroups(ctx)
	if err != nil {
		writeJSON(w, 502, model.APIResponse{Message: "消费组列表读取失败：" + logic.FriendlyKafkaError(err)})
		return
	}
	names := make([]string, 0, len(groups))
	for name := range groups {
		names = append(names, name)
	}
	sort.Strings(names)
	writeJSON(w, 200, map[string]any{"items": names})
}
