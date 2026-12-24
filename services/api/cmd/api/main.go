// Command api serves REST /v1. Subcommands: migrate [down], seed.
package main

import (
	"context"
	"log"
	"net/http"
	"os"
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
	go api.StartBackground(ctx) // voice-session reaper (orphans, unused tokens)
	srv := &http.Server{
		Addr: cfg.Addr, Handler: api.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
	}
	log.Printf("lerivo api listening on %s (env=%s)", cfg.Addr, cfg.Env)
	log.Fatal(srv.ListenAndServe())
}
