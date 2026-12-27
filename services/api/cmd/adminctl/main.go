// Command adminctl: operator-only actions.
//   - create-admin (ADMIN_EMAIL, ADMIN_PASSWORD env)
//   - issue-reset-code <email>   one-time reset code, printed once
//   - issue-verify-code <email>  one-time verify code, printed once
//   - reset-mfa <email>          hapus MFA admin + cabut semua sesi
//     (pemulihan operator, teraudit)
//
// The issue-* commands are the manual recovery path while no SMTP
// mailbox exists (docs/bmad/20 §5.1): the operator delivers the code
// to the user out of band. Codes are hashed at rest and audited
// without the code value.
package main

import (
	"context"
	"fmt"
	"log"
	"os"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/store"
)

func main() {
	if len(os.Args) < 2 {
		log.Fatal("usage: adminctl create-admin | issue-reset-code <email> | issue-verify-code <email> | reset-mfa <email>")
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
	switch os.Args[1] {
	case "create-admin":
		email, pw := os.Getenv("ADMIN_EMAIL"), os.Getenv("ADMIN_PASSWORD")
		if email == "" || len(pw) < 10 {
			log.Fatal("ADMIN_EMAIL wajib dan ADMIN_PASSWORD minimal 10 karakter")
		}
		created, err := store.EnsureAdmin(ctx, pool, cfg, email, pw, "Admin LERIVO")
		if err != nil {
			log.Fatalf("create-admin: %v", err)
		}
		log.Printf("admin created=%v", created)
	case "issue-reset-code", "issue-verify-code":
		if len(os.Args) < 3 {
			log.Fatalf("usage: adminctl %s <email>", os.Args[1])
		}
		if cfg.EncryptionKeyEphemeral {
			// QA 23: with a per-process dev master key the code hash
			// would never match the API process, so the printed code
			// silently never works. Refuse instead of issuing a dud.
			log.Fatal("ENCRYPTION_MASTER_KEY wajib diisi dengan kunci yang sama seperti proses API (mis. dari .env mesin) — tanpa itu kode yang diterbitkan tidak akan pernah cocok")
		}
		kind := "reset"
		if os.Args[1] == "issue-verify-code" {
			kind = "verify"
		}
		code, err := store.IssueAuthCode(ctx, pool, cfg, os.Args[2], kind)
		if err != nil {
			log.Fatalf("%s: %v", os.Args[1], err)
		}
		// Printed exactly once, to the operator terminal only.
		fmt.Printf("%s code for %s: %s\n", kind, os.Args[2], code)
	case "reset-mfa":
		if len(os.Args) < 3 {
			log.Fatal("usage: adminctl reset-mfa <email>")
		}
		found, err := store.ResetAdminMFA(ctx, pool, os.Args[2])
		if err != nil {
			log.Fatalf("reset-mfa: %v", err)
		}
		if !found {
			log.Fatal("reset-mfa: akun tidak ditemukan untuk email itu")
		}
		log.Printf("MFA direset untuk %s; semua sesi dicabut, login ulang tanpa MFA", os.Args[2])
	default:
		log.Fatal("usage: adminctl create-admin | issue-reset-code <email> | issue-verify-code <email> | reset-mfa <email>")
	}
}
