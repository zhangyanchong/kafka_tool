package server

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"kafka-tool/backend/server/model"
)

// Exercise the boundary shared by every existing Kafka operation: only the
// connection fields may change; business parameters and responses must survive.
func TestSavedConnectionPreservesKafkaOperationContracts(t *testing.T) {
	config := model.ConnectionRequest{Name: "saved", Brokers: []string{"broker:9092"}, SecurityProtocol: "SASL_SSL", SASLMechanism: "SCRAM-SHA-512", Username: "user", Password: "kafka-secret", SSHEnabled: true, SSHAddress: "jump:22", SSHUsername: "ssh-user", SSHPassword: "ssh-secret", ConnectionTimeoutS: 60}
	vault := &connectionVault{items: []savedConnection{{ID: "shared", Config: config}}}
	cases := []struct{ path, extra string }{
		{"/topics/list", `{}`},
		{"/topics/orders/deletion-plan", `{}`},
		{"/topics/orders/delete", `{}`},
		{"/topics/orders/recreate", `{}`},
		{"/topics/orders/create", `{"partitions":12,"replicationFactor":3}`},
		{"/topics/orders/health", `{}`},
		{"/topics/orders/messages/estimate", `{}`},
		{"/topics/orders/messages/read", `{"partition":2,"offset":9007199254740993}`},
		{"/topics/orders/messages/produce", `{"key":"客户-key","value":"line 1\n{\"a\":1}"}`},
		{"/topics/orders/messages/search", `{"fromTime":"2026-12-01T00:00:00Z","toTime":"2026-12-02T00:00:00Z","keyword":"订单","conditions":[{"field":"key","value":"客户"}],"matchAny":true,"limit":50,"scanLimit":20000,"compactResults":true}`},
		{"/topics/orders/messages/search/start", `{"conditions":[{"field":"value","value":"error"}],"limit":100,"scanLimit":0}`},
		{"/consumers/list", `{}`},
		{"/consumers/group-a/partitions", `{}`},
		{"/consumers/group-a/delete", `{}`},
		{"/metrics/snapshot", `{"topic":"orders","groupId":"group-a"}`},
	}
	for _, tc := range cases {
		t.Run(tc.path, func(t *testing.T) {
			var extra map[string]json.RawMessage
			if err := json.Unmarshal([]byte(tc.extra), &extra); err != nil {
				t.Fatal(err)
			}
			body := map[string]json.RawMessage{"connectionId": json.RawMessage(`"shared"`), "brokers": json.RawMessage(`["stale:9092"]`), "password": json.RawMessage(`""`)}
			for k, v := range extra {
				body[k] = v
			}
			data, _ := json.Marshal(body)
			called := false
			handler := vault.wrap(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				called = true
				if r.URL.Path != "/api/v1"+tc.path || r.Method != "POST" {
					t.Fatal("route changed")
				}
				resolved, err := io.ReadAll(r.Body)
				if err != nil {
					t.Fatal(err)
				}
				var got model.ConnectionRequest
				if err := json.Unmarshal(resolved, &got); err != nil {
					t.Fatal(err)
				}
				if !reflect.DeepEqual(got, config) {
					t.Fatal("saved connection was not restored exactly")
				}
				var fields map[string]json.RawMessage
				_ = json.Unmarshal(resolved, &fields)
				if _, ok := fields["connectionId"]; ok {
					t.Fatal("reference leaked to controller")
				}
				for k, want := range extra {
					if string(fields[k]) != string(want) {
						t.Fatalf("business field %s changed: %s != %s", k, fields[k], want)
					}
				}
				w.Header().Set("X-Operation", "unchanged")
				w.WriteHeader(422)
				_, _ = io.WriteString(w, `{"message":"original Kafka response"}`)
			}))
			req := httptest.NewRequest("POST", "http://127.0.0.1:5173/api/v1"+tc.path, strings.NewReader(string(data)))
			req.Header.Set("Origin", "http://127.0.0.1:5173")
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, req)
			if !called || w.Code != 422 || w.Header().Get("X-Operation") != "unchanged" || w.Body.String() != `{"message":"original Kafka response"}` {
				t.Fatal("operation response changed")
			}
		})
	}
}

func TestPersistenceKeepsLegacyRequestAndSearchTaskContracts(t *testing.T) {
	vault := &connectionVault{}
	for _, tc := range []struct{ method, path, body string }{
		{"POST", "/api/v1/topics/list", `{"brokers":["old:9092"],"password":"direct-secret"}`},
		{"POST", "/api/v1/topics/orders/messages/search/task-1/cancel", `{}`},
		{"GET", "/api/v1/topics/orders/messages/search/task-1", ""},
	} {
		t.Run(tc.path, func(t *testing.T) {
			called := false
			h := vault.wrap(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				called = true
				body, _ := io.ReadAll(r.Body)
				if string(body) != tc.body {
					t.Fatal("legacy or task request changed")
				}
				w.WriteHeader(202)
				_, _ = io.WriteString(w, `{"done":false,"scanned":123}`)
			}))
			w := httptest.NewRecorder()
			h.ServeHTTP(w, httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body)))
			if !called || w.Code != 202 || w.Body.String() != `{"done":false,"scanned":123}` {
				t.Fatal("task response changed")
			}
		})
	}
}

func TestPersistentRouterKeepsExistingValidationResponses(t *testing.T) {
	persistent, err := NewPersistentHandler(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/topics/list", "/consumers/list", "/consumers/group-a/partitions", "/topics/orders/messages/read", "/topics/orders/messages/search", "/topics/orders/messages/search/start"} {
		t.Run(path, func(t *testing.T) {
			responses := []*httptest.ResponseRecorder{}
			for _, h := range []http.Handler{NewHandler(), persistent} {
				w := httptest.NewRecorder()
				h.ServeHTTP(w, httptest.NewRequest("POST", "/api/v1"+path, strings.NewReader(`{}`)))
				responses = append(responses, w)
			}
			if responses[0].Code != responses[1].Code || responses[0].Body.String() != responses[1].Body.String() {
				t.Fatal("existing validation contract changed")
			}
		})
	}
}

func TestDevelopmentProxyOriginCompatibility(t *testing.T) {
	h, err := NewPersistentHandler(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		host, origin string
		status       int
	}{
		{"127.0.0.1:18080", "http://127.0.0.1:5173", 400},
		{"127.0.0.1:18080", "http://localhost:5173", 400},
		{"localhost:18080", "http://127.0.0.1:5173", 400},
		{"[::1]:18080", "http://localhost:5173", 400},
		{"127.0.0.1:18080", "https://evil.example", 403},
		{"127.0.0.1:18080", "http://127.0.0.1:5174", 403},
		{"server.example:8080", "http://127.0.0.1:5173", 403},
		{"server.example:8080", "http://localhost:5173", 403},
		{"server.example:8080", "https://server.example:8080", 400},
	} {
		t.Run(tc.host+"/"+tc.origin, func(t *testing.T) {
			r := httptest.NewRequest("POST", "http://"+tc.host+"/api/v1/connections/test", strings.NewReader(`{}`))
			r.Header.Set("Origin", tc.origin)
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			if w.Code != tc.status {
				t.Fatalf("status %d, want %d: %s", w.Code, tc.status, w.Body)
			}
		})
	}
}
