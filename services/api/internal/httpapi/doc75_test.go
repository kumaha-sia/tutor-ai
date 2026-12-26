package httpapi

// Doc 75 (kacamata pengguna 72 P0-3/P1-7): migrasi 0028 menyelaraskan
// legal/FAQ dengan checkout Midtrans dan menambah milestone hari
// pertama. Tes statis menjaga guard idempotennya; tes integrasi
// membuktikan DB lama ter-upgrade dan menjalankan ulang tidak
// mengubah apa pun (termasuk tidak menimpa edit operator).

import (
	"context"
	"strings"
	"testing"

	"github.com/kumaha-sia/tutor-ai/services/api/migrations"
)

const migration0028 = "0028_legal_faq_checkout_milestone_hari_pertama.sql"

func migrationUpSection(t *testing.T, name string) string {
	t.Helper()
	raw, err := migrations.FS.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}
	parts := strings.Split(string(raw), "-- +goose Up")
	if len(parts) < 2 {
		t.Fatalf("%s: tidak ada section Up", name)
	}
	up := parts[1]
	if i := strings.Index(up, "-- +goose Down"); i >= 0 {
		up = up[:i]
	}
	return up
}

func TestMigration0028Guards(t *testing.T) {
	up := migrationUpSection(t, migration0028)
	for _, want := range []string{
		"version='0.2'",
		"WHERE doc='terms' AND version='0.1-draft'",
		"WHERE doc='privacy' AND version='0.1-draft'",
		"checkout is not yet available", // guard FAQ lama (LIKE)
		"ON CONFLICT (slug) DO NOTHING",
		"'m-first-lesson'",
		"'m-first-conversation'",
		"Rp49.000",
		"Midtrans",
	} {
		if !strings.Contains(up, want) {
			t.Errorf("migrasi 0028 Up tidak mengandung %q", want)
		}
	}
	// Copy basi tidak boleh jadi isi baru: frasa checkout-belum-ada
	// hanya boleh muncul di guard LIKE, bukan di jawaban/teks legal.
	if strings.Contains(up, "checkout pembayaran belum tersedia") {
		t.Error("legal baru masih menyatakan checkout belum tersedia")
	}
	if strings.Contains(up, "Paket berbayar saat ini hanya diberikan manual") {
		t.Error("legal baru masih menyatakan paket hanya manual")
	}
}

func TestMigration0028OldDatabaseIdempotent(t *testing.T) {
	reset(t)
	ctx := context.Background()
	up := migrationUpSection(t, migration0028)

	// Simulasikan DB lama pra-0028: legal draft 0.1, FAQ basi,
	// belum ada FAQ pembayaran / milestone hari pertama.
	stmts := []string{
		`UPDATE legal_documents SET version='0.1-draft', title='Terms of Service (draft)',
		   body='DRAFT checkout pembayaran belum tersedia' WHERE doc='terms'`,
		`UPDATE legal_documents SET version='0.1-draft', title='Privacy Policy (draft)',
		   body='DRAFT' WHERE doc='privacy'`,
		`UPDATE faqs SET answer='there is no automatic renewal charge while checkout is not yet available'
		   WHERE slug='f5'`,
		`DELETE FROM faqs WHERE slug='f8'`,
		`DELETE FROM milestones WHERE slug IN ('m-first-lesson','m-first-conversation')`,
	}
	for _, q := range stmts {
		if _, err := testPool.Exec(ctx, q); err != nil {
			t.Fatal(err)
		}
	}

	// Jalankan Up dua kali: hasil akhir harus sama (idempoten).
	for run := 0; run < 2; run++ {
		if _, err := testPool.Exec(ctx, up); err != nil {
			t.Fatalf("run %d: %v", run, err)
		}
	}

	var version, body string
	if err := testPool.QueryRow(ctx,
		`SELECT version, body FROM legal_documents WHERE doc='terms'`).Scan(&version, &body); err != nil {
		t.Fatal(err)
	}
	if version != "0.2" || !strings.Contains(body, "Rp49.000") ||
		!strings.Contains(body, "Midtrans") ||
		strings.Contains(body, "checkout pembayaran belum tersedia") {
		t.Fatalf("legal terms tidak ter-upgrade jujur: version=%s body=%.120s", version, body)
	}
	if err := testPool.QueryRow(ctx,
		`SELECT version, body FROM legal_documents WHERE doc='privacy'`).Scan(&version, &body); err != nil {
		t.Fatal(err)
	}
	if version != "0.2" || !strings.Contains(body, "Midtrans") {
		t.Fatalf("legal privacy tidak ter-upgrade: version=%s", version)
	}

	var f5, f8 string
	if err := testPool.QueryRow(ctx, `SELECT answer FROM faqs WHERE slug='f5'`).Scan(&f5); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(f5, "checkout is not yet available") ||
		!strings.Contains(f5, "does not renew automatically") {
		t.Fatalf("FAQ f5 masih basi: %s", f5)
	}
	if err := testPool.QueryRow(ctx, `SELECT answer FROM faqs WHERE slug='f8'`).Scan(&f8); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(f8, "Rp49.000") || !strings.Contains(f8, "Midtrans") ||
		!strings.Contains(f8, "QRIS") {
		t.Fatalf("FAQ f8 tidak jujur soal checkout: %s", f8)
	}

	var firstDay int
	if err := testPool.QueryRow(ctx,
		`SELECT COUNT(*) FROM milestones
		 WHERE slug IN ('m-first-lesson','m-first-conversation') AND target=1`).Scan(&firstDay); err != nil {
		t.Fatal(err)
	}
	if firstDay != 2 {
		t.Fatalf("milestone hari pertama = %d, mau 2", firstDay)
	}

	// Edit operator tidak ditimpa menjalankan ulang migrasi.
	if _, err := testPool.Exec(ctx,
		`UPDATE legal_documents SET version='9.9-custom', body='teks operator' WHERE doc='terms'`); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx, up); err != nil {
		t.Fatal(err)
	}
	if err := testPool.QueryRow(ctx,
		`SELECT version, body FROM legal_documents WHERE doc='terms'`).Scan(&version, &body); err != nil {
		t.Fatal(err)
	}
	if version != "9.9-custom" || body != "teks operator" {
		t.Fatalf("edit operator tertimpa migrasi: %s / %s", version, body)
	}
}
