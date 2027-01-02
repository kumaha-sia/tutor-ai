package httpapi

// Landing + atribusi UTM first-touch (doc 84): register menyimpan
// utm_source/medium/campaign dari payload attribution, nilai kotor
// dibuang tanpa menggagalkan pendaftaran, dan admin analytics
// mengelompokkan pendaftaran per source/campaign dari data nyata.

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

// Bentuk attribution yang salah (tipe bukan string, field asing
// seperti utmTerm dari klien masa depan, bukan objek) tidak boleh
// menggagalkan decode register: dibuang per field, field valid
// tetap terbaca. Unit murni, jalan tanpa TEST_DATABASE_URL.
func TestAttributionMalformedShapeNeverBlocksDecode(t *testing.T) {
	cases := []struct {
		body                     string
		source, medium, campaign string
	}{
		{`{"name":"x","attribution":{"utmSource":123,"utmCampaign":"launch"}}`, "", "", "launch"},
		{`{"name":"x","attribution":{"utmSource":"threads","utmTerm":"belajar"}}`, "threads", "", ""},
		{`{"name":"x","attribution":"threads"}`, "", "", ""},
		{`{"name":"x","attribution":["threads"]}`, "", "", ""},
		{`{"name":"x","attribution":null}`, "", "", ""},
		{`{"name":"x"}`, "", "", ""},
	}
	for _, tc := range cases {
		var req credentials
		dec := json.NewDecoder(strings.NewReader(tc.body))
		dec.DisallowUnknownFields() // sama dengan decode() server
		if err := dec.Decode(&req); err != nil {
			t.Fatalf("%s: decode tidak boleh gagal karena attribution: %v", tc.body, err)
		}
		source, medium, campaign := req.Attribution.cleaned()
		if source != tc.source || medium != tc.medium || campaign != tc.campaign {
			t.Fatalf("%s: dapat %q/%q/%q, mau %q/%q/%q",
				tc.body, source, medium, campaign, tc.source, tc.medium, tc.campaign)
		}
	}
}

func TestRegisterAttributionStoredAndAnalyticsGrouped(t *testing.T) {
	_, ts := reset(t)

	code, _, raw := do(t, ts, "POST", "/v1/auth/register", "", map[string]any{
		"name": "Utm", "email": "utm@lerivo.test",
		"password": "kata-sandi-kuat-1", "dateOfBirth": "2000-01-01",
		"attribution": map[string]any{
			"utmSource": "threads", "utmMedium": "social", "utmCampaign": "launch",
		},
	}, nil)
	if code != 201 {
		t.Fatalf("register dengan attribution %d: %s", code, raw)
	}
	// Pendaftar langsung tanpa attribution: source kosong jujur.
	register(t, ts, "langsung@lerivo.test")

	var source, medium, campaign string
	if err := testPool.QueryRow(context.Background(),
		`SELECT utm_source,utm_medium,utm_campaign FROM users WHERE email=$1`,
		"utm@lerivo.test").Scan(&source, &medium, &campaign); err != nil {
		t.Fatal(err)
	}
	if source != "threads" || medium != "social" || campaign != "launch" {
		t.Fatalf("utm tersimpan salah: %q %q %q", source, medium, campaign)
	}

	admin := makeAdmin(t, ts)
	code, body, raw := do(t, ts, "GET", "/v1/admin/analytics?days=30", admin, nil, nil)
	if code != 200 {
		t.Fatalf("admin analytics %d: %s", code, raw)
	}
	rows, ok := body["registrationsBySource"].([]any)
	if !ok {
		t.Fatalf("registrationsBySource absen/bukan array: %v", body["registrationsBySource"])
	}
	found := map[string]float64{}
	for _, r := range rows {
		row := r.(map[string]any)
		found[row["source"].(string)+"/"+row["campaign"].(string)] =
			row["registrations"].(float64)
	}
	if found["threads/launch"] != 1 {
		t.Fatalf("grup threads/launch harus 1: %v", found)
	}
	if found["/"] != 1 {
		t.Fatalf("grup langsung (source kosong) harus 1: %v", found)
	}
}

func TestRegisterAttributionDirtyDroppedNotRejected(t *testing.T) {
	_, ts := reset(t)

	code, _, raw := do(t, ts, "POST", "/v1/auth/register", "", map[string]any{
		"name": "Kotor", "email": "kotor@lerivo.test",
		"password": "kata-sandi-kuat-1", "dateOfBirth": "2000-01-01",
		"attribution": map[string]any{
			"utmSource":   "halo dunia <script>",
			"utmMedium":   "a@b.com",
			"utmCampaign": "kampanye-valid",
		},
	}, nil)
	if code != 201 {
		t.Fatalf("attribution kotor tidak boleh menggagalkan register: %d %s", code, raw)
	}
	var source, medium, campaign string
	if err := testPool.QueryRow(context.Background(),
		`SELECT utm_source,utm_medium,utm_campaign FROM users WHERE email=$1`,
		"kotor@lerivo.test").Scan(&source, &medium, &campaign); err != nil {
		t.Fatal(err)
	}
	if source != "" || medium != "" || campaign != "kampanye-valid" {
		t.Fatalf("nilai kotor harus dibuang per field: %q %q %q", source, medium, campaign)
	}
}
