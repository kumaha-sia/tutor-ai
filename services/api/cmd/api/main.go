// Command api serves REST /v1. Subcommands: migrate [down], seed.
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/httpapi"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/store"
)

func main() {
	cfg, err := platform.LoadConfig()
	if err != nil {
		log.Fatalf("config: %v", err)
	}
	ctx := context.Background()
	pool, err := store.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("database: %v", err)
	}
	defer pool.Close()
	args := os.Args[1:]
	if len(args) > 0 {
		switch args[0] {
		case "migrate":
			dir := "up"
			if len(args) > 1 {
				dir = args[1]
			}
			if dir == "down" && cfg.Env == "production" && os.Getenv("ALLOW_MIGRATE_DOWN") != "1" {
				log.Fatal("migrate down ditolak di production (set ALLOW_MIGRATE_DOWN=1 untuk memaksa)")
			}
			if err := store.Migrate(ctx, pool, dir); err != nil {
				log.Fatalf("migrate %s: %v", dir, err)
			}
			log.Printf("migrate %s ok", dir)
			return
		case "seed":
			if err := store.Seed(ctx, pool); err != nil {
				log.Fatalf("seed: %v", err)
			}
			log.Print("seed ok")
			return
		default:
			log.Fatalf("subcommand tidak dikenal: %s", args[0])
		}
	}
	api := httpapi.New(cfg, pool)
	bgCtx, stopBg := context.WithCancel(ctx)
	defer stopBg()
	go api.StartBackground(bgCtx) // reapers (voice, text budget, outbox, exports)
	srv := &http.Server{
		Addr: cfg.Addr, Handler: api.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    1 << 20,
		// No ReadTimeout/WriteTimeout: voice WebSocket sessions and
		// provider calls legitimately run for minutes; per-handler
		// deadlines (body limits, provider timeouts, session cutoff)
		// bound the work instead.
	}
	errCh := make(chan error, 1)
	go func() { errCh <- srv.ListenAndServe() }()
	log.Printf("lerivo api listening on %s (env=%s)", cfg.Addr, cfg.Env)
	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	select {
	case sig := <-sigCh:
		log.Printf("signal %s: graceful shutdown", sig)
		stopBg()
		shutdownCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			log.Printf("shutdown: %v (forcing close)", err)
			_ = srv.Close()
		}
	case err := <-errCh:
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}
}
