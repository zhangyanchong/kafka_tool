package controller

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLagHandlerRejectsInvalidSelectionBeforeConnecting(t *testing.T) {
	handler := NewLagHandler()
	for _, body := range []string{`{"brokers":["localhost:9092"],"groups":[]}`, `{"brokers":["localhost:9092"],"groups":[" "]}`, `{"groups":["g"]}`} {
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest("POST", "/api/v1/metrics/consumer-lag", strings.NewReader(body))
		handler(recorder, request)
		if recorder.Code != 400 {
			t.Fatalf("invalid selection status %d: %s", recorder.Code, recorder.Body.String())
		}
	}
}
