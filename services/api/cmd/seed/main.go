// Command seed loads idempotent seed content + optional bootstrap admin
// from BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD.
package main

import (
	"context"
	"log"
	"os"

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
	if err := store.Migrate(ctx, pool, "up"); err != nil {
		log.Fatalf("migrate: %v", err)
	}
	if err := store.Seed(ctx, pool); err != nil {
		log.Fatalf("seed: %v", err)
	}
	if email, pw := os.Getenv("BOOTSTRAP_ADMIN_EMAIL"), os.Getenv("BOOTSTRAP_ADMIN_PASSWORD"); email != "" || pw != "" {
		if email == "" || len(pw) < 10 {
			log.Fatal("BOOTSTRAP_ADMIN_EMAIL wajib dan BOOTSTRAP_ADMIN_PASSWORD minimal 10 karakter")
		}
		created, err := store.EnsureAdmin(ctx, pool, cfg, email, pw, "Admin LERIVO")
		if err != nil {
			log.Fatalf("bootstrap admin: %v", err)
		}
		log.Printf("bootstrap admin created=%v", created)
	}
	log.Print("seed ok")
}
