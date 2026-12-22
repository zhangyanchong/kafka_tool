package server

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"kafka-tool/backend/server/model"
)

type savedConnection struct {
	ID              string                  `json:"id"`
	Config          model.ConnectionRequest `json:"config"`
	BrokerCount     int                     `json:"brokerCount"`
	LastConnectedAt string                  `json:"lastConnectedAt"`
	HasPassword     bool                    `json:"hasPassword"`
	HasSSHPassword  bool                    `json:"hasSSHPassword"`
}

type connectionVault struct {
	onConnectionsChanged func()
	mu                   sync.Mutex
	path                 string
	aead                 cipher.AEAD
	items                []savedConnection
}

// NewPersistentHandler enables shared encrypted profiles for the web server.
// The data directory and key must be backed up together and kept private.
func NewPersistentHandler(dir string) (http.Handler, error) {
	return newPersistentHandler(dir, false)
}

// NewDesktopPersistentHandler also accepts imports from older desktop releases.
func NewDesktopPersistentHandler(dir string) (http.Handler, error) {
	return newPersistentHandler(dir, true)
}

func newPersistentHandler(dir string, allowImport bool) (http.Handler, error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	keyPath := filepath.Join(dir, "connections.key")
	key, err := os.ReadFile(keyPath)
	if os.IsNotExist(err) {
		// Never replace a missing key when encrypted data already exists.
		if _, e := os.Stat(filepath.Join(dir, "connections.enc")); !os.IsNotExist(e) {
			return nil, fmt.Errorf("连接加密密钥丢失，请恢复备份")
		}
		key = make([]byte, 32)
		if _, err = rand.Read(key); err != nil {
			return nil, err
		}
		f, e := os.OpenFile(keyPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if e != nil {
			return nil, e
		}
		_, err = f.Write(key)
		closeErr := f.Close()
		if err != nil {
			return nil, err
		}
		if closeErr != nil {
			return nil, closeErr
		}
	} else if err != nil {
		return nil, err
	}
	if err := os.Chmod(keyPath, 0600); err != nil {
		return nil, err
	}
	if len(key) != 32 {
		return nil, fmt.Errorf("连接加密密钥长度不正确，需要 32 字节")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	v := &connectionVault{path: filepath.Join(dir, "connections.enc"), aead: aead, items: []savedConnection{}}
	data, err := os.ReadFile(v.path)
	if err == nil {
		if len(data) < aead.NonceSize() {
			return nil, fmt.Errorf("连接配置文件损坏")
		}
		plain, e := aead.Open(nil, data[:aead.NonceSize()], data[aead.NonceSize():], []byte("kafka-tool.connections.v1"))
		if e != nil {
			return nil, fmt.Errorf("无法解密连接配置，请检查密钥和备份")
		}
		if err := json.Unmarshal(plain, &v.items); err != nil {
			return nil, err
		}
	} else if !os.IsNotExist(err) {
		return nil, err
	}
	lag, err := newLagMonitor(dir, v)
	if err != nil {
		return nil, err
	}
	cluster := newClusterMonitor(dir, v)
	return &persistentHandler{Handler: v.wrapWithImport(cluster.wrap(lag.wrap(NewHandler())), allowImport), lag: lag, cluster: cluster}, nil
}

type persistentHandler struct {
	http.Handler
	lag     *lagMonitor
	cluster *clusterMonitor
}

func (h *persistentHandler) Close() error {
	h.cluster.Close()
	return h.lag.Close()
}

func (v *connectionVault) persist(items []savedConnection) error {
	plain, err := json.Marshal(items)
	if err != nil {
		return err
	}
	nonce := make([]byte, v.aead.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return err
	}
	data := v.aead.Seal(nonce, nonce, plain, []byte("kafka-tool.connections.v1"))
	f, err := os.CreateTemp(filepath.Dir(v.path), ".connections-*")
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
	return os.Rename(f.Name(), v.path)
}

func profileJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}
func publicConnection(c savedConnection) savedConnection {
	c.HasPassword = c.Config.Password != ""
	c.HasSSHPassword = c.Config.SSHPassword != ""
	c.Config.Password = ""
	c.Config.SSHPassword = ""
	return c
}
func (v *connectionVault) wrap(next http.Handler) http.Handler {
	return v.wrapWithImport(next, false)
}

func (v *connectionVault) wrapWithImport(next http.Handler, allowImport bool) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fail := func(code int, msg string) { profileJSON(w, code, map[string]string{"message": msg}) }
		// Reject cross-site browser writes to shared profiles and Kafka operations.
		if r.Method != "GET" && r.Method != "OPTIONS" {
			if origin := r.Header.Get("Origin"); origin != "" && origin != "http://"+r.Host && origin != "https://"+r.Host && !allowedDevelopmentOrigin(origin, r.Host) {
				fail(403, "不允许跨站请求")
				return
			}
		}
		if r.URL.Path == "/api/v1/connections" {
			v.mu.Lock()
			defer v.mu.Unlock()
			if r.Method == "GET" {
				items := make([]savedConnection, 0, len(v.items))
				for _, c := range v.items {
					items = append(items, publicConnection(c))
				}
				profileJSON(w, 200, map[string]any{"items": items})
				return
			}
			if r.Method != "POST" {
				fail(405, "不支持的请求方法")
				return
			}
			var request struct {
				savedConnection
				LegacyID string `json:"legacyId"`
			}
			if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&request); err != nil {
				fail(400, "配置格式不正确")
				return
			}
			c := request.savedConnection
			importing := request.LegacyID != ""
			index := -1
			if importing {
				if !allowImport || c.ID != "" || len(request.LegacyID) > 128 {
					fail(400, "旧版连接标识不正确")
					return
				}
				c.ID = "legacy-" + base64.RawURLEncoding.EncodeToString([]byte(request.LegacyID))
				for _, existing := range v.items {
					if existing.ID == c.ID {
						profileJSON(w, 200, publicConnection(existing))
						return
					}
				}
			} else if c.ID != "" {
				for i, old := range v.items {
					if old.ID == c.ID {
						index = i
						if c.Config.Password == "" {
							c.Config.Password = old.Config.Password
						}
						if c.Config.SSHPassword == "" {
							c.Config.SSHPassword = old.Config.SSHPassword
						}
						break
					}
				}
				if index < 0 {
					fail(404, "集群配置不存在，请刷新列表")
					return
				}
			} else {
				id := make([]byte, 16)
				if _, err := rand.Read(id); err != nil {
					fail(500, "生成配置标识失败")
					return
				}
				c.ID = hex.EncodeToString(id)
			}
			validate := model.ValidateConnection
			if importing {
				validate = model.ValidateConnectionProfile
			}
			if err := validate(c.Config); err != nil {
				fail(400, err.Error())
				return
			}
			if !importing {
				c.LastConnectedAt = time.Now().UTC().Format(time.RFC3339)
			}
			items := append([]savedConnection{}, v.items...)
			if index < 0 {
				items = append(items, c)
			} else {
				items[index] = c
			}
			if err := v.persist(items); err != nil {
				fail(500, "保存集群配置失败")
				return
			}
			v.items = items
			if v.onConnectionsChanged != nil {
				go v.onConnectionsChanged()
			}
			profileJSON(w, 200, publicConnection(c))
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/v1/connections/") && r.Method == "DELETE" {
			id := strings.TrimPrefix(r.URL.Path, "/api/v1/connections/")
			v.mu.Lock()
			defer v.mu.Unlock()
			items := make([]savedConnection, 0, len(v.items))
			found := false
			for _, c := range v.items {
				if c.ID == id {
					found = true
				} else {
					items = append(items, c)
				}
			}
			if !found {
				fail(404, "集群配置不存在")
				return
			}
			if err := v.persist(items); err != nil {
				fail(500, "删除集群配置失败")
				return
			}
			v.items = items
			if v.onConnectionsChanged != nil {
				go v.onConnectionsChanged()
			}
			profileJSON(w, 200, map[string]bool{"success": true})
			return
		}
		if r.Method == "POST" && strings.HasPrefix(r.URL.Path, "/api/v1/") {
			data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<20))
			if err != nil {
				fail(413, "请求内容过大")
				return
			}
			var body map[string]json.RawMessage
			if json.Unmarshal(data, &body) == nil {
				var id string
				_ = json.Unmarshal(body["connectionId"], &id)
				if id != "" {
					v.mu.Lock()
					var config *model.ConnectionRequest
					for _, c := range v.items {
						if c.ID == id {
							copy := c.Config
							config = &copy
							break
						}
					}
					v.mu.Unlock()
					if config == nil {
						fail(404, "集群配置不存在，请刷新列表")
						return
					}
					if r.URL.Path == "/api/v1/connections/test" {
						// Editing uses submitted fields, retaining only blank stored secrets.
						var submitted model.ConnectionRequest
						if err := json.Unmarshal(data, &submitted); err != nil {
							fail(400, "配置格式不正确")
							return
						}
						if submitted.Password == "" {
							submitted.Password = config.Password
						}
						if submitted.SSHPassword == "" {
							submitted.SSHPassword = config.SSHPassword
						}
						config = &submitted
					}
					raw, _ := json.Marshal(config)
					var fields map[string]json.RawMessage
					_ = json.Unmarshal(raw, &fields)
					for k, value := range fields {
						body[k] = value
					}
					delete(body, "connectionId")
					data, _ = json.Marshal(body)
				}
			}
			r.Body = io.NopCloser(bytes.NewReader(data))
			r.ContentLength = int64(len(data))
		}
		next.ServeHTTP(w, r)
	})
}

// Vite may forward the backend Host while retaining the browser Origin.
// Allow its two loopback URLs only when the backend Host is also loopback.
func allowedDevelopmentOrigin(origin, host string) bool {
	if origin != "http://localhost:5173" && origin != "http://127.0.0.1:5173" {
		return false
	}
	hostname, _, err := net.SplitHostPort(host)
	if err != nil {
		hostname = host
	}
	if hostname == "localhost" {
		return true
	}
	ip := net.ParseIP(hostname)
	return ip != nil && ip.IsLoopback()
}
