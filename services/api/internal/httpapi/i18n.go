package httpapi

// i18n pesan backend (docs/bmad/52): pesan error/sukses yang
// menghadap learner tersedia dalam Bahasa Indonesia dan Inggris.
// Bahasa Inggris adalah teks sumber di call site (msgid ala
// gettext); katalog di bawah memetakan msgid -> Bahasa Indonesia
// dan diterapkan di batas writeErr, jadi kontrak error code,
// status, dan bentuk JSON tidak berubah — hanya `message` dan
// `details.fields` yang mengikuti bahasa.
//
// Urutan penentuan bahasa:
//  1. preferensi tersimpan pengguna terautentikasi:
//     preferences.accessibility.appLanguage, lalu
//     learner_profiles.ui_language, lalu users.locale
//     (default kolomnya 'id-ID', jadi pengguna baru = Indonesia);
//  2. header Accept-Language (id/en, menghormati q-value) —
//     jalur utama untuk request belum login (register/login);
//  3. default "id" (produk Indonesia-first).
//
// Pesan yang belum ada di katalog jatuh kembali ke teks Inggris
// sumbernya, tidak pernah kosong/rusak. Tambahkan entri katalog
// setiap menambah pesan learner baru; tes katalog menjaga pesan
// utama tetap ter-cover.

import (
	"context"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

const (
	langID = "id"
	langEN = "en"
)

// normalizeLang maps a stored locale / language tag ("id-ID",
// "en-US", "id", "en") to a served language, or "" when unknown.
func normalizeLang(tag string) string {
	tag = strings.ToLower(strings.TrimSpace(tag))
	if tag == "" {
		return ""
	}
	primary, _, _ := strings.Cut(tag, "-")
	switch primary {
	case "id", "in": // "in" is the legacy ISO code for Indonesian
		return langID
	case "en":
		return langEN
	}
	return ""
}

// acceptLanguage picks the best served language from an
// Accept-Language header value, honouring q-values.
func acceptLanguage(header string) string {
	type cand struct {
		lang string
		q    float64
		ord  int
	}
	var cands []cand
	for i, part := range strings.Split(header, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		tag, params, _ := strings.Cut(part, ";")
		lang := normalizeLang(tag)
		if lang == "" {
			continue
		}
		q := 1.0
		for _, p := range strings.Split(params, ";") {
			p = strings.TrimSpace(p)
			if strings.HasPrefix(p, "q=") {
				if v, err := strconv.ParseFloat(strings.TrimPrefix(p, "q="), 64); err == nil {
					q = v
				}
			}
		}
		if q <= 0 {
			continue
		}
		cands = append(cands, cand{lang, q, i})
	}
	if len(cands) == 0 {
		return ""
	}
	sort.SliceStable(cands, func(i, j int) bool {
		if cands[i].q != cands[j].q {
			return cands[i].q > cands[j].q
		}
		return cands[i].ord < cands[j].ord
	})
	return cands[0].lang
}

// requestLang resolves the response language for r: the stored
// preference captured by auth() into the context wins, then
// Accept-Language, then the Indonesian default.
func requestLang(r *http.Request) string {
	if r != nil {
		if v, ok := r.Context().Value(ctxLang).(string); ok && v != "" {
			return v
		}
		if lang := acceptLanguage(r.Header.Get("Accept-Language")); lang != "" {
			return lang
		}
	}
	return langID
}

// storedLang resolves the three stored preference sources in
// precedence order (see file header).
func storedLang(appLanguage, uiLanguage, locale string) string {
	for _, v := range []string{appLanguage, uiLanguage, locale} {
		if lang := normalizeLang(v); lang != "" {
			return lang
		}
	}
	return ""
}

// translate renders an English source message in lang. Unknown
// messages pass through unchanged (English fallback).
func translate(lang, msg string) string {
	if lang != langID || msg == "" {
		return msg
	}
	if id, ok := messageCatalogID[msg]; ok {
		return id
	}
	for _, p := range messagePatternsID {
		if m := p.re.FindStringSubmatch(msg); m != nil {
			return p.re.ReplaceAllString(msg, p.template)
		}
	}
	return msg
}

// translateDetails localizes details.fields values in place-copy;
// other detail keys (ids, codes) are never touched.
func translateDetails(lang string, details map[string]any) map[string]any {
	if lang != langID || details == nil {
		return details
	}
	fields, ok := details["fields"].(map[string]any)
	if !ok {
		return details
	}
	out := make(map[string]any, len(details))
	for k, v := range details {
		out[k] = v
	}
	newFields := make(map[string]any, len(fields))
	for k, v := range fields {
		if s, ok := v.(string); ok {
			newFields[k] = translate(lang, s)
		} else {
			newFields[k] = v
		}
	}
	out["fields"] = newFields
	return out
}

type messagePattern struct {
	re       *regexp.Regexp
	template string
}

// Dynamic learner messages (dates, titles) translated by pattern.
var messagePatternsID = []messagePattern{
	{regexp.MustCompile(`^Milestone reached: (.+)$`), "Pencapaian diraih: $1"},
	{regexp.MustCompile(`^You reached the (.+) milestone\. Keep going!$`),
		"Kamu mencapai pencapaian $1. Terus semangat!"},
	{regexp.MustCompile(`^Your (.+) plan is active until (\d{4}-\d{2}-\d{2})\.$`),
		"Paket $1 kamu aktif sampai $2."},
	{regexp.MustCompile(`^Premium stays active until (\d{4}-\d{2}-\d{2}), then you return to Free\.$`),
		"Premium tetap aktif sampai $1, setelah itu kamu kembali ke Free."},
	{regexp.MustCompile(`^Your Premium plan continues until (\d{4}-\d{2}-\d{2})\.$`),
		"Paket Premium kamu berlanjut sampai $1."},
	{regexp.MustCompile(`^Curriculum file for level (.+)$`), "File kurikulum untuk level $1"},
	{regexp.MustCompile(`^No curriculum file for level (.+)$`),
		"Tidak ada file kurikulum untuk level $1"},
	{regexp.MustCompile(`^Based on (\d+) scored activities$`),
		"Berdasarkan $1 aktivitas bernilai"},
	{regexp.MustCompile(`^Practised (\d+) times — no scored evidence yet$`),
		"Sudah berlatih $1 kali — belum ada bukti bernilai"},
	{regexp.MustCompile(`^You have a (\d+)-day streak\. A short lesson today keeps it alive\.$`),
		"Streak kamu sudah $1 hari. Pelajaran singkat hari ini menjaganya tetap hidup."},
	{regexp.MustCompile(`^(\d+) words are ready to review\.$`),
		"$1 kata siap untuk di-review."},
}

// messageCatalogID: English source message -> Bahasa Indonesia.
// Covers learner-facing error messages, validation field messages
// and notification title/body text (audit docs/bmad/52). Admin-only
// operator messages are included where they share a string with a
// learner surface; purely internal admin strings may fall back to
// English.
var messageCatalogID = map[string]string{
	// Envelope / generic
	"Endpoint not found":                         "Endpoint tidak ditemukan",
	"Method not allowed for this endpoint":       "Metode tidak diizinkan untuk endpoint ini",
	"Not found":                                  "Tidak ditemukan",
	"Internal error":                             "Terjadi kesalahan internal",
	"Database unreachable":                       "Database tidak dapat dijangkau",
	"Validation failed":                          "Validasi gagal",
	"Invalid request body":                       "Isi permintaan tidak valid",
	"Request body must be a single JSON object":  "Isi permintaan harus berupa satu objek JSON",
	"Request body could not be read":             "Isi permintaan tidak dapat dibaca",
	"Content-Type must be application/json":      "Content-Type harus application/json",
	"Invalid cursor":                             "Kursor tidak valid",
	"limit must be an integer between 1 and 100": "limit harus bilangan bulat antara 1 dan 100",
	"Too many requests":                          "Terlalu banyak permintaan",
	"Too many attempts":                          "Terlalu banyak percobaan",
	"Admin only":                                 "Khusus admin",
	"Too many admin requests":                    "Terlalu banyak permintaan admin",
	"Origin not allowed":                         "Origin tidak diizinkan",

	// Auth / account
	"Token is invalid or has expired":                                                   "Token tidak valid atau sudah kedaluwarsa",
	"This session was revoked":                                                          "Sesi ini telah dicabut",
	"Email or password is incorrect":                                                    "Email atau kata sandi salah",
	"Password is incorrect":                                                             "Kata sandi salah",
	"Current password is incorrect":                                                     "Kata sandi saat ini salah",
	"An account with this email already exists":                                         "Akun dengan email ini sudah ada",
	"Refresh token is invalid":                                                          "Token refresh tidak valid",
	"Refresh token has expired or was revoked":                                          "Token refresh sudah kedaluwarsa atau dicabut",
	"An old refresh token was reused; all sessions were revoked":                        "Token refresh lama dipakai ulang; semua sesi dicabut",
	"That code is invalid or has expired":                                               "Kode tersebut tidak valid atau sudah kedaluwarsa",
	"Wait before requesting a new code (max 5 per day)":                                 "Tunggu sebelum meminta kode baru (maksimal 5 per hari)",
	"Email delivery is not configured yet; ask the operator for a manual recovery code": "Pengiriman email belum dikonfigurasi; minta kode pemulihan manual ke operator",
	"The current session cannot be revoked here; use sign out":                          "Sesi saat ini tidak dapat dicabut dari sini; gunakan keluar (sign out)",
	"Session not found":                                                                 "Sesi tidak ditemukan",
	"Password or reauth token is invalid":                                               "Kata sandi atau token reauth tidak valid",
	"Password or reauth token is invalid; account was not deleted":                      "Kata sandi atau token reauth tidak valid; akun tidak dihapus",
	"At most one data export per day":                                                   "Maksimal satu ekspor data per hari",
	"Download token is required":                                                        "Token unduhan wajib diisi",
	"Download link already used or expired":                                             "Tautan unduhan sudah dipakai atau kedaluwarsa",
	"Too many support messages":                                                         "Terlalu banyak pesan dukungan",
	"Report target not found":                                                           "Target laporan tidak ditemukan",
	"targetId is required":                                                              "targetId wajib diisi",

	// Validation fields
	"Enter your name (plain text, no < or >)":            "Masukkan namamu (teks biasa, tanpa < atau >)",
	"Name is too long":                                   "Nama terlalu panjang",
	"Device name is too long":                            "Nama perangkat terlalu panjang",
	"Enter a valid email address":                        "Masukkan alamat email yang valid",
	"Email is required":                                  "Email wajib diisi",
	"Code is required":                                   "Kode wajib diisi",
	"Password must be at least 10 characters":            "Kata sandi harus minimal 10 karakter",
	"Password must be at most 128 characters":            "Kata sandi maksimal 128 karakter",
	"Password cannot be only spaces":                     "Kata sandi tidak boleh hanya spasi",
	"Enter your date of birth (you must be 16 or older)": "Masukkan tanggal lahirmu (kamu harus berusia 16 tahun atau lebih)",
	"Date of birth must be YYYY-MM-DD":                   "Tanggal lahir harus berformat YYYY-MM-DD",
	"Date of birth cannot be in the future":              "Tanggal lahir tidak boleh di masa depan",
	"You must be 16 or older to use LERIVO":              "Kamu harus berusia 16 tahun atau lebih untuk memakai LERIVO",
	"Enter a valid date of birth":                        "Masukkan tanggal lahir yang valid",
	"Locale must look like id-ID or en":                  "Locale harus seperti id-ID atau en",
	"selfLevel must be a valid CEFR level":               "selfLevel harus level CEFR yang valid",
	"Unknown experience level":                           "Level pengalaman tidak dikenal",
	"Daily target must be 1-600 minutes":                 "Target harian harus 1-600 menit",
	"Timezone must be a valid IANA name":                 "Zona waktu harus nama IANA yang valid",
	"Must be enabled or later":                           "Harus enabled atau later",
	"Must be allowed or text-only":                       "Harus allowed atau text-only",
	"Too many goals":                                     "Terlalu banyak tujuan",
	"Too many interests":                                 "Terlalu banyak minat",
	"Items must be at most 80 characters":                "Item maksimal 80 karakter",
	"Goal is too long":                                   "Tujuan terlalu panjang",
	"Onboarding is incomplete: goals, experience, and daily target must be valid": "Onboarding belum lengkap: tujuan, pengalaman, dan target harian harus valid",
	"Message is required":                       "Pesan wajib diisi",
	"Message is too long (max 4000 characters)": "Pesan terlalu panjang (maksimal 4000 karakter)",
	"Confirmation is required (confirm: true)":  "Konfirmasi wajib diisi (confirm: true)",
	"Draft is too long":                         "Draf terlalu panjang",
	"Invalid step":                              "Langkah tidak valid",
	"Invalid value":                             "Nilai tidak valid",
	"Text is required":                          "Teks wajib diisi",
	"Text is too long (max 2000 characters)":    "Teks terlalu panjang (maksimal 2000 karakter)",
	"Prompt is too long":                        "Prompt terlalu panjang",
	"Too long":                                  "Terlalu panjang",
	"Must be 0-120":                             "Harus 0-120",
	"Must be a CEFR level":                      "Harus level CEFR",
	"Unknown mode":                              "Mode tidak dikenal",
	"Unknown scenario":                          "Skenario tidak dikenal",
	"Unknown assessment type":                   "Tipe asesmen tidak dikenal",
	"Invalid option index":                      "Indeks pilihan tidak valid",
	"selectedIndex is out of range":             "selectedIndex di luar jangkauan",
	"Invalid answer value":                      "Nilai jawaban tidak valid",
	// Preferences validation
	"Unknown preference key":                "Kunci preferensi tidak dikenal",
	"Unknown key":                           "Kunci tidak dikenal",
	"Must be an object":                     "Harus berupa objek",
	"Must be a boolean":                     "Harus berupa boolean",
	"Must be light, dark, or system":        "Harus light, dark, atau system",
	"Must be en or id":                      "Harus en atau id",
	"Must be gentle, balanced, or detailed": "Harus gentle, balanced, atau detailed",
	"Must be HH:MM (24h)":                   "Harus HH:MM (24 jam)",
	"Must be a number between 0.8 and 1.6":  "Harus angka antara 0.8 dan 1.6",
	"Must be a number between 0.5 and 2":    "Harus angka antara 0.5 dan 2",
	"Must be a list of at most 20 topics":   "Harus daftar maksimal 20 topik",
	"Topics must be short strings":          "Topik harus teks pendek",
	"Must be a short string":                "Harus teks pendek",
	"Unknown retention value":               "Nilai retensi tidak dikenal",
	"Must be between 1 and 600":             "Harus antara 1 dan 600",

	// Lessons / catalog / vocabulary
	"Complete the previous lesson to unlock this one":                    "Selesaikan pelajaran sebelumnya untuk membuka pelajaran ini",
	"This lesson is Premium only":                                        "Pelajaran ini khusus Premium",
	"This tutor mode is Premium only":                                    "Mode tutor ini khusus Premium",
	"Vocabulary not found":                                               "Kosakata tidak ditemukan",
	"Vocabulary is not in your saved deck":                               "Kosakata ini tidak ada di dek tersimpanmu",
	"Idempotency-Key was already used for a different vocabulary review": "Idempotency-Key sudah dipakai untuk review kosakata lain",
	"Grade must be an integer between 0 and 3":                           "Nilai review harus bilangan bulat antara 0 dan 3",
	"Answer for a question outside this lesson":                          "Jawaban untuk pertanyaan di luar pelajaran ini",
	"Answer for a question outside this attempt":                         "Jawaban untuk pertanyaan di luar percobaan ini",
	"This attempt has already been scored":                               "Percobaan ini sudah dinilai",
	"This attempt is already closed":                                     "Percobaan ini sudah ditutup",
	"This attempt is already closed; start a new attempt":                "Percobaan ini sudah ditutup; mulai percobaan baru",
	"This lesson has no writing editor":                                  "Pelajaran ini tidak memiliki editor menulis",
	"Write at least 10 words before submitting this writing lesson":      "Tulis minimal 10 kata sebelum mengumpulkan pelajaran menulis ini",
	"Scenario not found":                                                 "Skenario tidak ditemukan",

	// Assessment
	"No questions are available for this assessment yet":                          "Belum ada pertanyaan untuk asesmen ini",
	"Review is available after submitting":                                        "Ulasan tersedia setelah pengumpulan",
	"This assessment is still in its retake cooldown":                             "Asesmen ini masih dalam masa tunggu pengulangan",
	"The assessment deadline has passed; answers can no longer be saved":          "Batas waktu asesmen sudah lewat; jawaban tidak dapat lagi disimpan",
	"The assessment deadline has passed; this attempt was closed without a score": "Batas waktu asesmen sudah lewat; percobaan ini ditutup tanpa nilai",
	"Idempotency-Key was already used for a different assessment type":            "Idempotency-Key sudah dipakai untuk tipe asesmen lain",

	// Subscription
	"Payment gateway is not configured yet":                                                   "Gateway pembayaran belum dikonfigurasi",
	"Payment gateway could not create the checkout":                                           "Gateway pembayaran gagal membuat checkout",
	"Payment gateway could not process the refund":                                            "Gateway pembayaran gagal memproses refund",
	"Invalid payment signature":                                                               "Tanda tangan pembayaran tidak valid",
	"Payment amount does not match the order":                                                 "Nominal pembayaran tidak cocok dengan order",
	"Only a paid order can be refunded":                                                       "Hanya order yang sudah dibayar yang bisa di-refund",
	"The free plan needs no checkout":                                                         "Plan gratis tidak perlu checkout",
	"Premium refunded":                                                                        "Premium di-refund",
	"Your payment was refunded and Premium access from that order has ended.":                 "Pembayaranmu di-refund dan akses Premium dari order itu berakhir.",
	"Payments are processed on the web via Midtrans (QRIS, e-wallet, virtual account, card).": "Pembayaran diproses di web via Midtrans (QRIS, e-wallet, virtual account, kartu).",
	"No invoices yet.":                                                                        "Belum ada invoice.",
	"No paid subscription to cancel":                                                          "Tidak ada langganan berbayar untuk dibatalkan",
	"No cancelled subscription to resume":                                                     "Tidak ada langganan yang dibatalkan untuk dilanjutkan",
	"Store subscriptions are resumed in the store":                                            "Langganan store dilanjutkan lewat store",

	// Voice / quota / tutor
	"Voice quota for this period is used up":                                           "Kuota suara periode ini sudah habis",
	"Today's quota for this feature is used up":                                        "Kuota fitur ini untuk hari ini sudah habis",
	"The voice tutor is not available yet (provider disabled or not configured)":       "Tutor suara belum tersedia (provider nonaktif atau belum dikonfigurasi)",
	"Voice provider is currently disabled":                                             "Provider suara sedang nonaktif",
	"Recording consent is required before your first voice session":                    "Persetujuan perekaman wajib sebelum sesi suara pertamamu",
	"AI processing consent is required before your first text tutor session":           "Persetujuan pemrosesan AI wajib sebelum sesi tutor teks pertamamu",
	"AI text features are not available yet (provider not configured)":                 "Fitur teks AI belum tersedia (provider belum dikonfigurasi)",
	"The AI response could not be read; please try again":                              "Respons AI tidak dapat dibaca; silakan coba lagi",
	"The daily AI text budget is reached; try again tomorrow — lessons stay available": "Anggaran teks AI harian tercapai; coba lagi besok — pelajaran tetap tersedia",
	"The daily provider budget is reached and no fallback is within budget":            "Anggaran harian provider tercapai dan tidak ada cadangan dalam anggaran",
	"This capability is disabled by the admin (kill switch)":                           "Kemampuan ini dinonaktifkan oleh admin (kill switch)",
	"This capability is not available yet (no provider adapter)":                       "Kemampuan ini belum tersedia (belum ada adapter provider)",
	"This capability is not configured with a priced provider and daily budget":        "Kemampuan ini belum dikonfigurasi dengan provider berbayar dan anggaran harian",
	"Another session is still active":                                                  "Sesi lain masih aktif",
	"Another reservation is still active":                                              "Reservasi lain masih aktif",
	"Reservation is already closed":                                                    "Reservasi sudah ditutup",
	"Reservation not found":                                                            "Reservasi tidak ditemukan",
	"Heartbeat TTL passed; reservation closed":                                         "TTL heartbeat lewat; reservasi ditutup",
	"Concurrent voice session limit reached; try again shortly":                        "Batas sesi suara bersamaan tercapai; coba lagi sebentar lagi",
	"Too many session requests":                                                        "Terlalu banyak permintaan sesi",
	"Too many connection attempts":                                                     "Terlalu banyak percobaan koneksi",
	"Max 20 messages per minute":                                                       "Maksimal 20 pesan per menit",
	"A request with this Idempotency-Key is already in progress":                       "Permintaan dengan Idempotency-Key ini sedang diproses",
	"Idempotency-Key is required":                                                      "Idempotency-Key wajib diisi",
	"Idempotency-Key is too long":                                                      "Idempotency-Key terlalu panjang",
	"This conversation has ended":                                                      "Percakapan ini sudah berakhir",
	"No learner message to regenerate yet":                                             "Belum ada pesan learner untuk dibuat ulang",
	"Text must be 10-500 words for feedback":                                           "Teks harus 10-500 kata untuk umpan balik",
	"Session token is required":                                                        "Token sesi wajib diisi",
	"Session token already used":                                                       "Token sesi sudah dipakai",
	"Session token is invalid, expired, or already used":                               "Token sesi tidak valid, kedaluwarsa, atau sudah dipakai",
	"Live session heartbeat is held by the server over the stream connection":          "Heartbeat sesi langsung dipegang server lewat koneksi stream",
	"Live sessions are settled by the server from active duration, not client claims":  "Sesi langsung diselesaikan server dari durasi aktif, bukan klaim klien",
	"requestedSeconds must not be negative":                                            "requestedSeconds tidak boleh negatif",
	"usedSeconds must not be negative":                                                 "usedSeconds tidak boleh negatif",
	"Unknown accent":                                                                   "Aksen tidak dikenal",
	"Unknown capability":                                                               "Kemampuan tidak dikenal",
	"Unknown consent kind":                                                             "Jenis persetujuan tidak dikenal",
	"Unknown correction style":                                                         "Gaya koreksi tidak dikenal",
	"Unknown session style":                                                            "Gaya sesi tidak dikenal",
	"Unknown voice persona":                                                            "Persona suara tidak dikenal",
	"difficulty must be a CEFR level":                                                  "difficulty harus level CEFR",
	"policyVersion does not match the current policy":                                  "policyVersion tidak sesuai kebijakan saat ini",
	"Invalid webhook payload":                                                          "Payload webhook tidak valid",
	"Invalid webhook signature":                                                        "Tanda tangan webhook tidak valid",
	"Webhook provider does not match the reservation provider":                         "Provider webhook tidak sesuai provider reservasi",

	// Success / note strings localized at construction or via catalog
	"Open answers are rubric-scored (length + linking words), not AI-judged.":                             "Jawaban terbuka dinilai dengan rubrik (panjang + kata penghubung), bukan dinilai AI.",
	"No invoices yet: premium is currently granted manually and there is no automatic billing.":           "Belum ada tagihan: premium saat ini diberikan manual dan belum ada penagihan otomatis.",
	"Placement: retake 14 days after submitting (abandoning never locks you out); skill checks any time.": "Placement: ulangi 14 hari setelah mengumpulkan (meninggalkan tes tidak pernah mengunci aksesmu); cek keterampilan kapan saja.",
	"Cancel in the store subscription page; the final status comes from the store webhook.":               "Batalkan lewat halaman langganan store; status final dari webhook store.",
	"Voice tutor unavailable; this session does not use quota":                                            "Tutor suara tidak tersedia; sesi ini tidak memakai kuota",
	"Unknown device": "Perangkat tidak dikenal",

	// Notifications (title/body at creation, recipient language)
	"Welcome to LERIVO": "Selamat datang di LERIVO",
	"Your account is ready. Take your first lesson whenever you are ready.": "Akunmu sudah siap. Ambil pelajaran pertamamu kapan pun kamu siap.",
	"Time for today's English":                                              "Waktunya Bahasa Inggris hari ini",
	"A short lesson keeps your streak alive.":                               "Pelajaran singkat menjaga streak-mu tetap hidup.",
	"Your data export is ready":                                             "Ekspor datamu sudah siap",
	"Download it within 7 days from Privacy and data. The link works once.": "Unduh dalam 7 hari dari menu Privasi dan data. Tautannya hanya bekerja sekali.",
	"Premium activated":                                                     "Premium aktif",
	"Subscription cancelled":                                                "Langganan dibatalkan",
	"Subscription resumed":                                                  "Langganan dilanjutkan",
	"Your streak is at risk":                                                "Streak kamu terancam putus",
	"Vocabulary review due":                                                 "Waktunya review kosakata",
	"Request body is too large":                                             "Isi permintaan terlalu besar",
	"Analytics consent is required":                                         "Consent analitik diperlukan",
	"A valid push token is required":                                        "Token push yang valid wajib diisi",
	"Expo tokens must use provider expo":                                    "Token Expo harus memakai provider expo",
	"Native tokens must use provider fcm":                                   "Token native harus memakai provider fcm",
	"Must be ios or android":                                                "Harus ios atau android",
	"Must be granted, denied, or undetermined":                              "Harus granted, denied, atau undetermined",
	"Must contain between 1 and 50 events":                                  "Harus berisi 1 sampai 50 event",
	"Unknown analytics event":                                               "Event analitik tidak dikenal",
	"A short idempotency key is required":                                   "Idempotency key pendek wajib diisi",
	"Unknown analytics property":                                            "Property analitik tidak dikenal",
	"Must be a short structured value":                                      "Harus berupa nilai terstruktur pendek",
	"days must be an integer between 1 and 365":                             "days harus bilangan bulat antara 1 dan 365",
}

// syncAppLanguage mirrors the UI language into
// user_preferences.accessibility.appLanguage (docs/bmad/52), so
// PATCH /me {locale|uiLanguage} and PATCH /me/preferences
// {accessibility:{appLanguage}} are the same stored preference.
func syncAppLanguage(ctx context.Context, tx pgx.Tx, userID, lang string) error {
	_, err := tx.Exec(ctx, `INSERT INTO user_preferences(user_id,prefs)
		VALUES($1, jsonb_build_object('accessibility',
			jsonb_build_object('appLanguage',$2::text)))
		ON CONFLICT (user_id) DO UPDATE SET
			prefs = jsonb_set(
				jsonb_set(user_preferences.prefs,'{accessibility}',
					COALESCE(user_preferences.prefs->'accessibility','{}'::jsonb)),
				'{accessibility,appLanguage}', to_jsonb($2::text)),
			updated_at=now()`, userID, lang)
	return err
}
