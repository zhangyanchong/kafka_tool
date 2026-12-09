//go:build web

package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"kafka-tool/backend/server"
)

func TestParseConfig(t *testing.T) {
	c, err := parseConfig(nil, io.Discard)
	if err != nil || c.host != "0.0.0.0" || c.port != 8080 {
		t.Fatalf("defaults: %+v, %v", c, err)
	}
	c, err = parseConfig([]string{"--host", "127.0.0.1", "--port", "9090"}, io.Discard)
	if err != nil || c.host != "127.0.0.1" || c.port != 9090 {
		t.Fatalf("custom: %+v, %v", c, err)
	}
	for _, args := range [][]string{{"--port", "0"}, {"--port", "65536"}, {"--port", "abc"}, {"--host", ""}, {"unexpected"}} {
		if _, err := parseConfig(args, io.Discard); err == nil {
			t.Errorf("accepted invalid args: %v", args)
		}
	}
}

func TestWebAndExistingAPIRouting(t *testing.T) {
	frontend := fstest.MapFS{
		"index.html":    &fstest.MapFile{Data: []byte("<html>Kafka Tool</html>")},
		"assets/app.js": &fstest.MapFile{Data: []byte("console.log('loaded')")},
	}
	handler := newWebHandler(frontend, server.NewHandler())
	for _, tc := range []struct {
		path     string
		status   int
		contains string
	}{
		{"/", 200, "<html>Kafka Tool</html>"},
		{"/assets/app.js", 200, "console.log('loaded')"},
		{"/assets/missing.js", 404, ""},
		{"/api/v1/health", 200, ""},
		{"/api/v1/missing", 404, ""},
		{"/api", 404, ""},
	} {
		t.Run(tc.path, func(t *testing.T) {
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, httptest.NewRequest(http.MethodGet, tc.path, nil))
			if w.Code != tc.status || !strings.Contains(w.Body.String(), tc.contains) {
				t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
			}
			if strings.HasPrefix(tc.path, "/api") && strings.Contains(w.Body.String(), "<html>") {
				t.Fatal("API returned frontend HTML")
			}
		})
	}
}
