package server

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPersistentConnections(t *testing.T) {
	dir := t.TempDir()
	h, err := NewPersistentHandler(dir)
	if err != nil {
		t.Fatal(err)
	}
	request := func(h http.Handler, method, path, body string) *httptest.ResponseRecorder {
		t.Helper()
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(method, path, strings.NewReader(body)))
		return w
	}
	create := `{"config":{"name":"production","brokers":["localhost:9092"],"securityProtocol":"SASL_PLAINTEXT","saslMechanism":"PLAIN","username":"user","password":"kafka-secret-123","sshPassword":"ssh-secret-456","connectionTimeoutSeconds":60},"brokerCount":3}`
	w := request(h, "POST", "/api/v1/connections", create)
	if w.Code != 200 {
		t.Fatalf("save: %d %s", w.Code, w.Body)
	}
	var saved savedConnection
	if err := json.Unmarshal(w.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	if saved.ID == "" || saved.Config.Password != "" || saved.Config.SSHPassword != "" || !saved.HasPassword || !saved.HasSSHPassword {
		t.Fatalf("public credentials: %+v", saved)
	}
	data, err := os.ReadFile(filepath.Join(dir, "connections.enc"))
	if err != nil {
		t.Fatal(err)
	}
	for _, plain := range []string{"production", "kafka-secret-123", "ssh-secret-456"} {
		if strings.Contains(string(data), plain) {
			t.Fatal("plaintext persisted")
		}
	}
	h, err = NewPersistentHandler(dir)
	if err != nil {
		t.Fatal(err)
	}
	w = request(h, "GET", "/api/v1/connections", "")
	if w.Code != 200 || !strings.Contains(w.Body.String(), saved.ID) || strings.Contains(w.Body.String(), "secret-") {
		t.Fatalf("restart/list: %s", w.Body)
	}
	saved.Config.Name = "updated"
	body, _ := json.Marshal(saved)
	w = request(h, "POST", "/api/v1/connections", string(body))
	if w.Code != 200 {
		t.Fatalf("edit: %s", w.Body)
	}
	// Inspect resolution without making a real Kafka connection.
	// Re-open the persisted data through the same authenticated encryption contract.
	vault := readTestVault(t, dir)
	resolved := false
	stub := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Password    string `json:"password"`
			SSHPassword string `json:"sshPassword"`
			Name        string `json:"name"`
			Topic       string `json:"topic"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Fatal(err)
		}
		if req.Password != "kafka-secret-123" || req.SSHPassword != "ssh-secret-456" || req.Name != "updated" || req.Topic != "events" {
			t.Fatalf("resolution: %+v", req)
		}
		resolved = true
	})
	request(vault.wrap(stub), "POST", "/api/v1/topics/list", `{"connectionId":"`+saved.ID+`","password":"override","topic":"events"}`)
	if !resolved {
		t.Fatal("not resolved")
	}
	w = request(h, "DELETE", "/api/v1/connections/"+saved.ID, "")
	if w.Code != 200 {
		t.Fatal(w.Body)
	}
	w = request(h, "POST", "/api/v1/topics/list", `{"connectionId":"`+saved.ID+`"}`)
	if w.Code != 404 {
		t.Fatal(w.Code)
	}
	h, err = NewPersistentHandler(dir)
	if err != nil {
		t.Fatal(err)
	}
	w = request(h, "GET", "/api/v1/connections", "")
	if strings.Contains(w.Body.String(), saved.ID) {
		t.Fatal("deletion not persisted")
	}
	r := httptest.NewRequest("POST", "/api/v1/connections", strings.NewReader(create))
	r.Header.Set("Origin", "https://evil.example")
	w = httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatal("cross origin accepted")
	}
	if err := os.Remove(filepath.Join(dir, "connections.key")); err != nil {
		t.Fatal(err)
	}
	if _, err := NewPersistentHandler(dir); err == nil {
		t.Fatal("missing key silently replaced")
	}
}

func readTestVault(t *testing.T, dir string) *connectionVault {
	t.Helper()
	key, err := os.ReadFile(filepath.Join(dir, "connections.key"))
	if err != nil {
		t.Fatal(err)
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		t.Fatal(err)
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(dir, "connections.enc"))
	if err != nil {
		t.Fatal(err)
	}
	plain, err := aead.Open(nil, data[:aead.NonceSize()], data[aead.NonceSize():], []byte("kafka-tool.connections.v1"))
	if err != nil {
		t.Fatal(err)
	}
	v := &connectionVault{aead: aead}
	if err := json.Unmarshal(plain, &v.items); err != nil {
		t.Fatal(err)
	}
	return v
}
