// Package store owns the PostgreSQL pool, migration runner and seed.
// Seed content proves the catalog pipeline; it is NOT the final
// curriculum (docs/bmad/01-prd-irisan-vertikal.md §4.3, open decision #3).
package store

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"math/big"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
	"github.com/kumaha-sia/tutor-ai/services/api/migrations"
)

func Open(ctx context.Context, url string) (*pgxpool.Pool, error) {
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		return nil, err
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, err
	}
	return pool, nil
}

func migrationFiles() ([]string, error) {
	entries, err := migrations.FS.ReadDir(".")
	if err != nil {
		return nil, err
	}
	var names []string
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), ".sql") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	return names, nil
}

func section(sql, marker string) string {
	parts := strings.Split(sql, marker)
	if len(parts) < 2 {
		return ""
	}
	rest := parts[1]
	if i := strings.Index(rest, "-- +goose"); i >= 0 {
		rest = rest[:i]
	}
	return rest
}

// Migrate applies pending migrations (dir="up") or rolls back the last
// applied one (dir="down"). Each migration runs in one transaction.
func Migrate(ctx context.Context, pool *pgxpool.Pool, dir string) error {
	// Serialize concurrent migrators (two instances booting together)
	// on a session advisory lock held by one dedicated connection.
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()
	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock(727001)`); err != nil {
		return err
	}
	defer conn.Exec(ctx, `SELECT pg_advisory_unlock(727001)`)
	if _, err := pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations
		(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`); err != nil {
		return err
	}
	names, err := migrationFiles()
	if err != nil {
		return err
	}
	if dir == "down" {
		var last string
		err := pool.QueryRow(ctx, `SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1`).Scan(&last)
		if err == pgx.ErrNoRows {
			return nil
		} else if err != nil {
			return err
		}
		raw, err := migrations.FS.ReadFile(last)
		if err != nil {
			return err
		}
		tx, err := pool.Begin(ctx)
		if err != nil {
			return err
		}
		defer tx.Rollback(ctx)
		if _, err := tx.Exec(ctx, section(string(raw), "-- +goose Down")); err != nil {
			return fmt.Errorf("down %s: %w", last, err)
		}
		if _, err := tx.Exec(ctx, `DELETE FROM schema_migrations WHERE name=$1`, last); err != nil {
			return err
		}
		return tx.Commit(ctx)
	}
	for _, name := range names {
		var done bool
		if err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE name=$1)`, name).Scan(&done); err != nil {
			return err
		}
		if done {
			continue
		}
		raw, err := migrations.FS.ReadFile(name)
		if err != nil {
			return err
		}
		tx, err := pool.Begin(ctx)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, section(string(raw), "-- +goose Up")); err != nil {
			tx.Rollback(ctx)
			return fmt.Errorf("up %s: %w", name, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO schema_migrations(name) VALUES($1)`, name); err != nil {
			tx.Rollback(ctx)
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
	}
	return nil
}

type exercise struct {
	slug, prompt string
	options      []string
	correct      int
	explanation  string
}
type lesson struct {
	slug, module, title, objective string
	exercises                      []exercise
}

var seedLessons = []lesson{
	{"l-a1-greetings", "m-a1-hello", "Saying hello", "Greet people and say your name.", []exercise{
		{"q-greet-1", "Choose the best greeting in the morning.", []string{"Good morning!", "Good night!", "See you tomorrow!"}, 0, "We say 'Good morning' before noon."},
		{"q-greet-2", "___ name is Sari.", []string{"Me", "My", "I"}, 1, "'My' shows possession: My name is Sari."},
		{"q-greet-3", "How do you answer 'How are you?'", []string{"I am fine, thank you.", "I am Sari.", "It is Monday."}, 0, "'How are you?' asks about feelings."},
		{"q-greet-4", "Nice to ___ you.", []string{"meet", "meets", "meeting"}, 0, "The fixed phrase is 'Nice to meet you'."},
		{"q-greet-5", "Which is a polite goodbye?", []string{"Go away.", "Goodbye, see you soon.", "What is this?"}, 1, "'Goodbye, see you soon' is polite."},
	}},
	{"l-a1-introduce", "m-a1-hello", "Introducing yourself", "Say where you are from and what you do.", []exercise{
		{"q-intro-1", "I ___ from Indonesia.", []string{"is", "am", "are"}, 1, "Use 'am' with I."},
		{"q-intro-2", "She ___ a teacher.", []string{"is", "am", "be"}, 0, "Use 'is' with she."},
		{"q-intro-3", "Where ___ you live?", []string{"does", "do", "is"}, 1, "Use 'do' with you."},
		{"q-intro-4", "I work ___ a bank.", []string{"in", "on", "at school"}, 0, "We work 'in' a bank/office."},
		{"q-intro-5", "Choose the correct sentence.", []string{"I am student.", "I am a student.", "I student am."}, 1, "Jobs need 'a': I am a student."},
	}},
	{"l-a1-numbers", "m-a1-hello", "Numbers and age", "Say your age and phone number.", []exercise{
		{"q-num-1", "How old ___ you?", []string{"is", "are", "am"}, 1, "'How old are you?'"},
		{"q-num-2", "I am twenty-___ years old. (23)", []string{"three", "third", "thirteen"}, 0, "23 = twenty-three."},
		{"q-num-3", "Which number is 15?", []string{"fifty", "fifteen", "five"}, 1, "15 = fifteen; 50 = fifty."},
		{"q-num-4", "My phone number ___ 0812.", []string{"is", "are", "am"}, 0, "'Number' is singular: is."},
		{"q-num-5", "Ten plus five is ___.", []string{"fifteen", "fifty", "five"}, 0, "10 + 5 = 15, fifteen."},
	}},
	{"l-a1-family", "m-a1-daily", "My family", "Talk about your family.", []exercise{
		{"q-fam-1", "My mother's brother is my ___.", []string{"uncle", "aunt", "cousin"}, 0, "Mother's brother = uncle."},
		{"q-fam-2", "I have two ___.", []string{"sister", "sisters", "sister's"}, 1, "Plural after two: sisters."},
		{"q-fam-3", "___ is my father. (pointing at a man)", []string{"She", "He", "It"}, 1, "Use 'he' for a man."},
		{"q-fam-4", "My parents ___ in Jakarta.", []string{"lives", "live", "living"}, 1, "Plural subject: live."},
		{"q-fam-5", "Choose the correct sentence.", []string{"Her name is Ani.", "She name is Ani.", "Hers name is Ani."}, 0, "Possessive adjective: her name."},
	}},
	{"l-a1-routine", "m-a1-daily", "Daily routine", "Describe your day with present simple.", []exercise{
		{"q-rtn-1", "I ___ up at six every day.", []string{"get", "gets", "getting"}, 0, "Present simple with I: get."},
		{"q-rtn-2", "She ___ breakfast at seven.", []string{"eat", "eats", "eating"}, 1, "He/she + verb-s: eats."},
		{"q-rtn-3", "We go to work ___ bus.", []string{"by", "with", "on bus"}, 0, "Transport: by bus."},
		{"q-rtn-4", "I don't ___ coffee at night.", []string{"drinks", "drink", "drinking"}, 1, "After don't, base verb: drink."},
		{"q-rtn-5", "___ time do you sleep?", []string{"What", "Where", "Who"}, 0, "'What time' asks about time."},
	}},
	{"l-a1-food", "m-a1-daily", "Food and drink", "Order food politely.", []exercise{
		{"q-food-1", "___ I have a coffee, please?", []string{"Could", "Am", "Is"}, 0, "'Could I have...?' is polite."},
		{"q-food-2", "I would like ___ rice.", []string{"some", "a", "an"}, 0, "'Some' with uncountable rice."},
		{"q-food-3", "How ___ is it?", []string{"many", "much", "old"}, 1, "Price: How much is it?"},
		{"q-food-4", "She doesn't like ___.", []string{"spicy food", "spice foods", "a spicy"}, 0, "General likes: spicy food."},
		{"q-food-5", "Choose the polite answer to 'Thank you'.", []string{"You're welcome.", "Yes, please.", "Here you are."}, 0, "Answer thanks with 'You're welcome'."},
	}},
	// PF10-T1: a real writing lesson (no MCQ exercises; the writing
	// block below is the task). Without it the editor was unreachable.
	{"l-a1-write-day", "m-a1-daily", "Write about your day", "Write simple sentences about your daily routine.", nil},
}

// Seed is idempotent: running it twice yields identical catalog/plan rows
// and never overwrites admin-changed provider configuration.
// Seed bootstraps plans/providers and the starter course
// english-a1-foundations (curriculum.SeedCourseSlug). Inserts are
// ON CONFLICT DO NOTHING: once the real A1 curriculum import
// archives the starter course, re-running Seed (every deploy)
// never resurrects it into the learner catalog.
func Seed(ctx context.Context, pool *pgxpool.Pool) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	// IDR pricing (audit 47 H6): Rp49.000/month, Rp399.000/year.
	// price_minor for IDR is whole rupiah (no sen).
	plans := []struct {
		slug, name, interval string
		seconds              int
		price                int64
	}{
		{"free", "Free", "free", 1200, 0},
		{"premium", "Premium Monthly", "month", 18000, 49000},
		{"premium-annual", "Premium Annual", "year", 18000, 399000},
	}
	for _, p := range plans {
		if _, err := tx.Exec(ctx, `INSERT INTO plans(slug,name,voice_seconds,price_minor,currency,billing_interval)
			VALUES($1,$2,$3,$4,'IDR',$5) ON CONFLICT (slug) DO NOTHING`,
			p.slug, p.name, p.seconds, p.price, p.interval); err != nil {
			return err
		}
	}
	// Gemini model/voice are the proven Live values (spike evidence,
	// docs/bmad/08 §8). Seed never overwrites admin configuration, so an
	// existing install still needs the model/voice set via the admin API.
	// Fallback/pronunciation/TTS providers seed disabled: admin
	// enables each only after entering its encrypted key (and, for
	// Cartesia, a voice id), so budget/quota is never reserved for
	// an unconfigured service.
	providers := []struct {
		cap, key, model, voice string
		prio                   int
		cost, budget           int64
		onBudget               string
		enabled                bool
	}{
		{"realtime_conversation", "gemini_live", "gemini-2.5-flash-native-audio-latest", "Kore", 1, 13000, 50000000, "fallback", true},
		{"realtime_conversation", "openai_realtime_mini", "gpt-realtime-2.1-mini", "marin", 2, 35000, 20000000, "reject", false},
		// Deepgram Voice Agent: tambahan untuk testing memakai free
		// credit (~$200 ≈ 2.666 menit @ $0,075/menit riset 23 Des).
		// Model = "<think provider>/<llm>", voice = model TTS Deepgram.
		// Seed disabled prioritas 3; admin enable + key untuk memakai.
		{"realtime_conversation", "deepgram_voice_agent", "open_ai/gpt-4o-mini", "flux-kit-en", 3, 75000, 20000000, "reject", false},
		{"pronunciation_assessment", "azure_pronunciation", "southeastasia", "", 1, 22000, 10000000, "reject", false},
		{"tts_material", "cartesia_tts", "sonic-3.6", "", 1, 30000, 10000000, "reject", false},
		// text_generation: cost is the per-request estimate (ADR-5).
		{"text_generation", "gemini_text", "gemini-2.5-flash", "", 1, 2000, 5000000, "reject", true},
	}
	for _, p := range providers {
		if _, err := tx.Exec(ctx, `INSERT INTO provider_configs
			(capability,provider_key,priority,model,voice,cost_per_minute_micro_usd,daily_budget_micro_usd,on_budget_exceeded,enabled)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
			p.cap, p.key, p.prio, p.model, p.voice, p.cost, p.budget, p.onBudget, p.enabled); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO courses(slug,version,title,level,description,
		outcome,level_from,level_to,topics,skills,icon,pro_only,prerequisites)
		VALUES('english-a1-foundations',1,'English A1 Foundations','A1',
		'Start from zero: greetings, introductions, numbers, family, daily routines, ordering food, and writing about your day — short lessons with instant feedback.',
		'Greet people, introduce yourself, and handle daily basics.','A1','A1',
		'["Daily life","Introductions"]','["grammar","vocabulary","speaking","writing"]',
		'chatbubbles-outline',false,'None — start here if you are new to English.')
		ON CONFLICT DO NOTHING`); err != nil {
		return err
	}
	// Existing installs seeded the old dev-facing description; replace
	// exactly that legacy copy (never admin-edited text).
	if _, err := tx.Exec(ctx, `UPDATE courses SET
		description='Start from zero: greetings, introductions, numbers, family, daily routines, ordering food, and writing about your day — short lessons with instant feedback.',
		prerequisites='None — start here if you are new to English.'
		WHERE slug='english-a1-foundations'
		AND description='Seed course proving the catalog pipeline; not the final curriculum.'`); err != nil {
		return err
	}
	for i, m := range []struct{ slug, title string }{
		{"m-a1-hello", "Hello and introductions"}, {"m-a1-daily", "Daily life"},
	} {
		if _, err := tx.Exec(ctx, `INSERT INTO modules(slug,version,course_slug,title,sort_order)
			VALUES($1,1,'english-a1-foundations',$2,$3) ON CONFLICT DO NOTHING`, m.slug, m.title, i+1); err != nil {
			return err
		}
	}
	lessonMeta := map[string]struct {
		kind, skill string
		duration    int
		vocab       string
	}{
		"l-a1-greetings": {"grammar", "grammar", 5, `["v-polite"]`},
		"l-a1-introduce": {"speaking", "speaking", 6, `["v-confident"]`},
		"l-a1-numbers":   {"vocabulary", "vocabulary", 5, `["v-schedule"]`},
		"l-a1-family":    {"vocabulary", "vocabulary", 5, `["v-journey"]`},
		"l-a1-routine":   {"grammar", "grammar", 6, `["v-improve","v-schedule"]`},
		"l-a1-food":      {"speaking", "speaking", 6, `["v-menu","v-order","v-bill","v-delicious"]`},
		"l-a1-write-day": {"writing", "writing", 8, `[]`},
	}
	for i, l := range seedLessons {
		meta := lessonMeta[l.slug]
		if _, err := tx.Exec(ctx, `INSERT INTO lessons(slug,version,course_slug,module_slug,title,objective,level,sort_order,
			kind,skill,duration_minutes,xp_reward,vocabulary_ids)
			VALUES($1,1,'english-a1-foundations',$2,$3,$4,'A1',$5,$6,$7,$8,20,$9) ON CONFLICT DO NOTHING`,
			l.slug, l.module, l.title, l.objective, i+1,
			meta.kind, meta.skill, meta.duration, meta.vocab); err != nil {
			return err
		}
		for j, e := range l.exercises {
			opts, _ := json.Marshal(e.options)
			if _, err := tx.Exec(ctx, `INSERT INTO exercises(slug,version,lesson_slug,lesson_version,prompt,options,correct_index,explanation,sort_order)
				VALUES($1,1,$2,1,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
				e.slug, l.slug, e.prompt, opts, e.correct, e.explanation, j+1); err != nil {
				return err
			}
		}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO lesson_blocks(slug,lesson_slug,lesson_version,kind,title,body,sort_order)
		VALUES('b-write-day','l-a1-write-day',1,'writing','Your writing task',$1,1)
		ON CONFLICT (slug,lesson_slug,lesson_version) DO NOTHING`,
		"Write 40–60 words about your day. What time do you get up? What do you do in the morning, in the afternoon, and in the evening? Use simple sentences, for example: “I get up at six. I eat breakfast with my family.”"); err != nil {
		return err
	}
	// Tutor catalogue (docs/bmad/04 §6): the same starter modes/scenarios
	// the mobile demo seed carries, now served by the API so API-mode D1/D2
	// can reach a voice session. Starter content, not final curriculum.
	modes := []struct {
		slug, title, desc, icon, defScenario string
		proOnly                              bool
	}{
		{"free-talk", "Free Talk", "Open conversation on any topic you like.", "chatbubbles-outline", "s-free-day", false},
		{"roleplay", "Roleplay", "Act out real situations with a clear goal.", "people-outline", "s-role-cafe", false},
		{"pronunciation", "Pronunciation", "Practise phrases for clarity and confidence.", "mic-outline", "s-pron-phrases", false},
		{"interview", "Interview Practice", "Answer common job interview questions.", "briefcase-outline", "s-interview-1", true},
		{"travel", "Travel English", "Airports, hotels, and getting around.", "airplane-outline", "s-travel-hotel", false},
		{"workplace", "Workplace English", "Meetings, updates, and small talk at work.", "business-outline", "s-work-meeting", true},
	}
	for i, m := range modes {
		if _, err := tx.Exec(ctx, `INSERT INTO tutor_modes(slug,title,description,icon,pro_only,default_scenario_slug,sort_order)
			VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
			m.slug, m.title, m.desc, m.icon, m.proOnly, m.defScenario, i+1); err != nil {
			return err
		}
	}
	scenarios := []struct {
		slug, mode, title, context, learner, tutor, objective, opening, level string
		hints                                                                 []string
	}{
		{"s-free-day", "free-talk", "Talk about your week", "A relaxed chat with your tutor.", "Yourself", "Friendly tutor",
			"Speak for two minutes about your week using past and future forms.",
			"Hi! How has your week been so far?", "B1",
			[]string{"Start with one highlight.", "Use “because” to add reasons."}},
		{"s-role-cafe", "roleplay", "Ordering at a café", "You are at a busy café in London.", "Customer", "Barista",
			"Order a drink and a snack, ask about ingredients, and pay politely.",
			"Good morning! What can I get for you today?", "A2",
			[]string{"“Could I have…?” is polite.", "Ask: “Does it contain nuts?”"}},
		{"s-pron-phrases", "pronunciation", "Clear everyday phrases", "Short phrases for clarity, not accent.", "Learner", "Pronunciation coach",
			"Say each phrase clearly with natural stress.",
			"Let’s practise clear phrases together. Repeat after me.", "A2",
			[]string{"Stress the important words.", "Slow is fine — clarity first."}},
		{"s-interview-1", "interview", "Tell me about yourself", "First minutes of a job interview.", "Candidate", "Interviewer",
			"Give a structured 60-second introduction: present, past, future.",
			"Thanks for coming in. To start, tell me about yourself.", "B1",
			[]string{"Present role → experience → why this job."}},
		{"s-travel-hotel", "travel", "Checking in at a hotel", "Evening arrival at a city hotel.", "Guest", "Receptionist",
			"Check in, confirm breakfast time, and ask about late checkout.",
			"Good evening, welcome! Do you have a reservation with us?", "A2",
			[]string{"“I have a reservation under…”"}},
		{"s-work-meeting", "workplace", "Weekly team meeting", "Your team reviews progress and blockers.", "Team member", "Team lead",
			"Give a status update and raise one blocker politely.",
			"Morning. Could you share your update for this week?", "B1",
			[]string{"Done → next → blocker."}},
	}
	for i, sc := range scenarios {
		hints, _ := json.Marshal(sc.hints)
		if _, err := tx.Exec(ctx, `INSERT INTO tutor_scenarios
			(slug,mode_slug,title,context,learner_role,tutor_role,objective,hints,opening_line,level,sort_order)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING`,
			sc.slug, sc.mode, sc.title, sc.context, sc.learner, sc.tutor, sc.objective,
			hints, sc.opening, sc.level, i+1); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// EnsureAdmin creates the bootstrap admin if absent (env/CLI only; there
// is no public endpoint that can create an admin).
func EnsureAdmin(ctx context.Context, pool *pgxpool.Pool, cfg *platform.Config, email, password, name string) (bool, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	var existingRole string
	err := pool.QueryRow(ctx, `SELECT role FROM users WHERE email=$1`, email).Scan(&existingRole)
	if err == nil {
		// Operator explicitly ran bootstrap for this email: promote an
		// existing learner instead of silently leaving them unprivileged.
		if existingRole != "admin" {
			if _, err := pool.Exec(ctx, `UPDATE users SET role='admin' WHERE email=$1`, email); err != nil {
				return false, err
			}
		}
		return false, nil
	} else if err != pgx.ErrNoRows {
		return false, err
	}
	hash, err := cfg.HashPassword(password)
	if err != nil {
		return false, err
	}
	id := platform.NewUUID()
	tx, err := pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `INSERT INTO users(id,email,password_hash,name,role) VALUES($1,$2,$3,$4,'admin')`,
		id, email, hash, name); err != nil {
		return false, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO learner_profiles(user_id,display_name) VALUES($1,$2)`, id, name); err != nil {
		return false, err
	}
	return true, tx.Commit(ctx)
}

// IssueAuthCode is the operator manual-recovery path (docs/bmad/20
// §5.1): creates a one-time verify/reset code for an account and
// returns the plaintext exactly once for adminctl to print. The DB
// stores only the HMAC hash; the audit log records the act, never
// the code. No email is queued — the operator delivers it out of band.
func IssueAuthCode(ctx context.Context, pool *pgxpool.Pool, cfg *platform.Config, email, kind string) (string, error) {
	if kind != "verify" && kind != "reset" {
		return "", fmt.Errorf("kind harus verify atau reset")
	}
	email = strings.ToLower(strings.TrimSpace(email))
	tx, err := pool.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	var userID string
	if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE email=$1`, email).Scan(&userID); err != nil {
		return "", fmt.Errorf("akun tidak ditemukan untuk email itu")
	}
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return "", err
	}
	code := fmt.Sprintf("%06d", n.Int64())
	if _, err := tx.Exec(ctx, `UPDATE auth_codes SET used_at=now()
		WHERE user_id=$1 AND kind=$2 AND used_at IS NULL`, userID, kind); err != nil {
		return "", err
	}
	ttl := "15 minutes"
	if kind == "reset" {
		ttl = "30 minutes"
	}
	if _, err := tx.Exec(ctx, `INSERT INTO auth_codes(id,user_id,kind,code_hash,expires_at)
		VALUES($1,$2,$3,$4,now()+$5::interval)`, platform.NewUUID(), userID, kind,
		cfg.HashAuthCode(userID, kind, code), ttl); err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_log(id,actor_id,action,target,detail)
		VALUES($1,NULL,'admin.issue_code',$2,$3)`, platform.NewUUID(), userID,
		`{"kind":"`+kind+`","via":"adminctl"}`); err != nil {
		return "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return "", err
	}
	return code, nil
}

// ResetAdminMFA is the operator recovery path for a locked-out
// admin (lost authenticator + recovery codes): it deletes the MFA
// enrollment + recovery codes, revokes every session of the
// account (forcing a fresh login without MFA), and audits the act
// without any secret. Returns false when no such account exists.
func ResetAdminMFA(ctx context.Context, pool *pgxpool.Pool, email string) (bool, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	tx, err := pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)
	var userID string
	if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE email=$1 FOR UPDATE`, email).Scan(&userID); err != nil {
		if err == pgx.ErrNoRows {
			return false, nil
		}
		return false, err
	}
	for _, stmt := range []string{
		`DELETE FROM mfa_recovery_codes WHERE user_id=$1`,
		`DELETE FROM admin_mfa WHERE user_id=$1`,
		`UPDATE refresh_tokens SET revoked_at=now()
			WHERE session_id IN (SELECT id FROM auth_sessions WHERE user_id=$1)`,
		`UPDATE auth_sessions SET revoked_at=now(),revoke_reason='mfa_reset',mfa_verified_at=NULL
			WHERE user_id=$1 AND revoked_at IS NULL`,
	} {
		if _, err := tx.Exec(ctx, stmt, userID); err != nil {
			return false, err
		}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO audit_log(id,actor_id,action,target,detail)
		VALUES($1,NULL,'admin_mfa.reset',$2,'{"via":"adminctl"}')`,
		platform.NewUUID(), userID); err != nil {
		return false, err
	}
	return true, tx.Commit(ctx)
}
