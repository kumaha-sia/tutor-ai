// Command fakegemini runs the TEST-ONLY fake Gemini Live server for the
// local dev stack (point GEMINI_LIVE_WS_URL at it). It is not a provider
// and must never run in production.
package main

import (
	"flag"
	"log"
	"net/http"
	"os"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/fakegemini"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:18099", "listen address")
	mode := flag.String("mode", "normal", "normal|fail_setup|interrupt|silent")
	flag.Parse()
	if os.Getenv("APP_ENV") == "production" {
		log.Fatal("fakegemini adalah harness test; menolak jalan di production")
	}
	srv := fakegemini.New(fakegemini.Mode(*mode))
	log.Printf("FAKE gemini live (test harness) listening on %s mode=%s", *addr, *mode)
	log.Fatal(http.ListenAndServe(*addr, srv.Handler()))
}
