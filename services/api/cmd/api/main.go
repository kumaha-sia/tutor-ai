// Command api serves REST /v1. Subcommands: migrate [down], seed,
// curriculum validate|import [level...] (docs/bmad/43).
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/curriculum"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/httpapi"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/store"
)

func main() {
	args := os.Args[1:]
	// `curriculum validate` is a pure file check (audit 48 K-10a):
	// authors/CI must be able to run it offline, so it dispatches
	// before config load and database connection.
	if len(args) >= 2 && args[0] == "curriculum" && args[1] == "validate" {
		cfg := &platform.Config{CurriculumDir: os.Getenv("CURRICULUM_DIR")}
		if err := runCurriculum(context.Background(), cfg, nil, args[1:]); err != nil {
			log.Fatal(err)
		}
		return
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
		case "curriculum":
			if err := runCurriculum(ctx, cfg, pool, args[1:]); err != nil {
				log.Fatal(err)
			}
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

// runCurriculum validates or imports authored level files from
// CURRICULUM_DIR / content/curriculum. With no level arguments it
// processes every level file present (missing levels are reported
// and skipped); an explicitly named missing/invalid level fails.
func runCurriculum(ctx context.Context, cfg *platform.Config, pool *pgxpool.Pool, args []string) error {
	if len(args) == 0 || (args[0] != "validate" && args[0] != "import") {
		return fmt.Errorf("usage: curriculum validate|import [A1 A2 B1 B2 C1]")
	}
	action := args[0]
	explicit := len(args) > 1
	levels := curriculum.Levels
	if explicit {
		levels = nil
		for _, raw := range args[1:] {
			level := curriculum.NormalizeLevel(raw)
			if level == "" {
				return fmt.Errorf("level tidak valid: %s (harus A1..C1)", raw)
			}
			levels = append(levels, level)
		}
	}
	dir := curriculum.ResolveDir(cfg.CurriculumDir)
	if action == "import" {
		if err := store.Migrate(ctx, pool, "up"); err != nil {
			return fmt.Errorf("migrate: %w", err)
		}
	}
	enc := json.NewEncoder(os.Stdout)
	failed := false
	for _, level := range levels {
		doc, fileName, issues, err := curriculum.LoadFile(dir, level)
		if errors.Is(err, curriculum.ErrFileNotFound) {
			fmt.Fprintf(os.Stderr, "%s: file tidak ada di %s\n", level, dir)
			if explicit {
				failed = true
			}
			continue
		}
		if err != nil {
			return err
		}
		if doc != nil {
			issues = append(issues, curriculum.Validate(doc)...)
		}
		if len(issues) > 0 {
			failed = true
			_ = enc.Encode(map[string]any{"level": level, "file": fileName,
				"valid": false, "issues": issues})
			continue
		}
		if action == "validate" {
			_ = enc.Encode(map[string]any{"level": level, "file": fileName,
				"valid": true, "counts": doc.Counts(), "hash": doc.Hash()})
			continue
		}
		result, err := curriculum.Import(ctx, pool, doc, "", fileName)
		if err != nil {
			return fmt.Errorf("import %s: %w", level, err)
		}
		_ = enc.Encode(result)
	}
	if failed {
		return fmt.Errorf("curriculum %s: ada level yang gagal (lihat output di atas)", action)
	}
	return nil
}
