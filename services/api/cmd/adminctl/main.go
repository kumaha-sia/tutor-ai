// Command adminctl: create-admin (email/password via env, operator only).
package main

import (
	"context"
	"log"
	"os"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/store"
)

func main() {
	if len(os.Args) < 2 || os.Args[1] != "create-admin" {
		log.Fatal("usage: adminctl create-admin (ADMIN_EMAIL, ADMIN_PASSWORD env)")
	}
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
	email, pw := os.Getenv("ADMIN_EMAIL"), os.Getenv("ADMIN_PASSWORD")
	if email == "" || len(pw) < 10 {
		log.Fatal("ADMIN_EMAIL wajib dan ADMIN_PASSWORD minimal 10 karakter")
	}
	created, err := store.EnsureAdmin(ctx, pool, cfg, email, pw, "Admin LERIVO")
	if err != nil {
		log.Fatalf("create-admin: %v", err)
	}
	log.Printf("admin created=%v", created)
}
