package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

func corsHandler(env string, origins []string) http.Handler {
	s := &Server{cfg: &platform.Config{Env: env, CORSAllowedOrigins: origins}}
	return s.Handler()
}

func TestCORSPreflightDevLocalhost(t *testing.T) {
	req := httptest.NewRequest(http.MethodOptions, "/v1/auth/login", nil)
	req.Header.Set("Origin", "http://127.0.0.1:18081")
	req.Header.Set("Access-Control-Request-Method", "POST")
	req.Header.Set("Access-Control-Request-Headers", "content-type,authorization")
	rec := httptest.NewRecorder()
	corsHandler("dev", nil).ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("preflight dev: %d", rec.Code)
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "http://127.0.0.1:18081" {
		t.Fatalf("ACAO = %q", got)
	}
	if !strings.Contains(rec.Header().Get("Access-Control-Allow-Headers"), "Authorization") {
		t.Fatal("Allow-Headers tanpa Authorization")
	}
}

func TestCORSProductionAllowlistOnly(t *testing.T) {
	h := corsHandler("production", []string{"https://app.lerivo.example"})
	for origin, want := range map[string]string{
		"https://app.lerivo.example": "https://app.lerivo.example",
		"http://localhost:8081":      "",
		"https://evil.example":       "",
	} {
		req := httptest.NewRequest(http.MethodOptions, "/v1/auth/login", nil)
		req.Header.Set("Origin", origin)
		req.Header.Set("Access-Control-Request-Method", "POST")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if got := rec.Header().Get("Access-Control-Allow-Origin"); got != want {
			t.Fatalf("origin %s: ACAO %q, mau %q", origin, got, want)
		}
	}
}

func TestUnknownRouteErrorEnvelope(t *testing.T) {
	// /v1/me/preferences used to be the unknown-route example; it is a
	// real route since the bootstrap audit (2026-12-24).
	req := httptest.NewRequest(http.MethodGet, "/v1/rute-yang-tidak-ada", nil)
	req.Header.Set("Origin", "http://localhost:8081")
	rec := httptest.NewRecorder()
	corsHandler("dev", nil).ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("unknown route: %d", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
		t.Fatalf("Content-Type %q", ct)
	}
	if !strings.Contains(rec.Body.String(), `"code":"NOT_FOUND"`) ||
		!strings.Contains(rec.Body.String(), `"requestId"`) {
		t.Fatalf("body bukan envelope: %s", rec.Body.String())
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "http://localhost:8081" {
		t.Fatalf("ACAO di respons error = %q", got)
	}
}

func TestWrongMethodErrorEnvelope(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/v1/health", nil)
	rec := httptest.NewRecorder()
	corsHandler("dev", nil).ServeHTTP(rec, req)
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("wrong method: %d", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), `"code":"METHOD_NOT_ALLOWED"`) {
		t.Fatalf("body bukan envelope: %s", rec.Body.String())
	}
}
