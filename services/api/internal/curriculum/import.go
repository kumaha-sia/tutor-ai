package curriculum

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

// Result reports one import: the authored counts now in the
// database plus what the import retired. Re-importing the same
// file yields the same counts and retires nothing (idempotent).
type Result struct {
	Level       string `json:"level"`
	CourseSlug  string `json:"courseSlug"`
	SourceFile  string `json:"sourceFile"`
	ContentHash string `json:"contentHash"`
	// Version is the published content version this import serves
	// (same version on same-hash re-import, +1 on any change).
	Version                     int    `json:"version"`
	Counts                      Counts `json:"counts"`
	ArchivedLessons             int64  `json:"archivedLessons"`
	RemovedModules              int64  `json:"removedModules"`
	ArchivedVocabulary          int64  `json:"archivedVocabulary"`
	ArchivedPronunciation       int64  `json:"archivedPronunciation"`
	ArchivedAssessmentQuestions int64  `json:"archivedAssessmentQuestions"`
	// ArchivedSeedCourse/ArchivedSeedLessons report the starter
	// seed course retired by this import (A1 only, see below);
	// false/0 on re-import and for other levels.
	ArchivedSeedCourse  bool   `json:"archivedSeedCourse"`
	ArchivedSeedLessons int64  `json:"archivedSeedLessons"`
	AssessmentTypeSlug  string `json:"assessmentTypeSlug"`
}

// SeedCourseSlug is the starter course store.Seed bootstraps on a
// fresh install (keep in sync with internal/store). It serves
// learners only until the real A1 curriculum is imported: an A1
// import under a different course slug archives the seed course
// and its remaining lessons in the same transaction, so the
// authored curriculum replaces the starter instead of sitting
// beside it. Seed() inserts with ON CONFLICT DO NOTHING, so a
// later seed/deploy never resurrects it; progress rows learners
// already earned on seed lessons are untouched.
const SeedCourseSlug = "english-a1-foundations"

// AssessmentTypeSlug is the per-level assessment bank imported from
// a level file (its own questions, not the shared starter bank).
func AssessmentTypeSlug(level string) string {
	return "level-" + strings.ToLower(level)
}

func levelIndex(level string) int {
	for i, l := range Levels {
		if l == level {
			return i
		}
	}
	return 0
}

// objectiveFromBody derives the lesson objective shown in course
// lists from the first non-empty body line (authors write the
// goal first; see content/curriculum/README.md). It is extraction,
// never invented copy.
func objectiveFromBody(body string) string {
	for _, line := range strings.Split(body, "\n") {
		line = strings.TrimSpace(strings.TrimLeft(strings.TrimSpace(line), "#-* "))
		line = strings.ReplaceAll(line, "**", "")
		if line == "" {
			continue
		}
		runes := []rune(line)
		if len(runes) > 140 {
			line = strings.TrimSpace(string(runes[:140]))
		}
		return line
	}
	return ""
}

// courseTopics prefers authored topics; otherwise the module
// titles are the honest topic list (extraction, not invention).
func courseTopics(doc *Document) []string {
	topics := []string{}
	seen := map[string]bool{}
	for _, topic := range doc.Course.Topics {
		topic = strings.TrimSpace(topic)
		if topic != "" && !seen[strings.ToLower(topic)] {
			seen[strings.ToLower(topic)] = true
			topics = append(topics, topic)
		}
	}
	if len(topics) > 0 {
		return topics
	}
	for _, mod := range doc.Modules {
		if title := strings.TrimSpace(mod.Title); title != "" {
			topics = append(topics, title)
		}
	}
	return topics
}

// courseOutcome prefers the authored outcome; otherwise the first
// sentence of the authored description.
func courseOutcome(doc *Document) string {
	if outcome := strings.TrimSpace(doc.Course.Outcome); outcome != "" {
		return outcome
	}
	desc := strings.TrimSpace(doc.Course.Description)
	if i := strings.Index(desc, ". "); i > 0 {
		return desc[:i+1]
	}
	return desc
}

// coursePrerequisites prefers the authored text; otherwise it is
// derived from the level chain the gating enforces.
func coursePrerequisites(doc *Document) string {
	if prereq := strings.TrimSpace(doc.Course.Prerequisites); prereq != "" {
		return prereq
	}
	idx := levelIndex(doc.Level)
	if idx == 0 {
		return "No previous English needed — this is the starting level."
	}
	return fmt.Sprintf("English at %s level (pass the %s assessment or place at %s).",
		Levels[idx-1], Levels[idx-1], doc.Level)
}

// containsWord reports whether word occurs in text (already
// lowercased) on non-alphanumeric boundaries, so "cat" does not
// match "category" but "energy-saving" and "don't" still match.
func containsWord(text, word string) bool {
	for start := 0; start+len(word) <= len(text); {
		i := strings.Index(text[start:], word)
		if i < 0 {
			return false
		}
		i += start
		before := i == 0 || !isWordByte(text[i-1])
		after := i+len(word) == len(text) || !isWordByte(text[i+len(word)])
		if before && after {
			return true
		}
		start = i + 1
	}
	return false
}

func isWordByte(b byte) bool {
	return b >= 'a' && b <= 'z' || b >= '0' && b <= '9'
}

// lessonVocabularyIDs resolves the lesson's vocabulary_ids:
// authored words first (validated against the document), otherwise
// vocabulary words that actually appear in the lesson title, body
// or questions, in vocabulary order, capped at 8.
func lessonVocabularyIDs(doc *Document, lesson Lesson) []string {
	lower := strings.ToLower(doc.Level)
	ids := []string{}
	seen := map[string]bool{}
	add := func(word string) {
		id := "v-" + lower + "-" + Slugify(word)
		if id != "v-"+lower+"-" && !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	if len(lesson.Vocabulary) > 0 {
		for _, word := range lesson.Vocabulary {
			add(strings.TrimSpace(word))
		}
		return ids
	}
	var text strings.Builder
	text.WriteString(lesson.Title)
	text.WriteString("\n")
	text.WriteString(lesson.Body)
	for _, q := range lesson.Questions {
		text.WriteString("\n")
		text.WriteString(q.Prompt)
		for _, opt := range q.Options {
			text.WriteString("\n")
			text.WriteString(opt)
		}
	}
	haystack := strings.ToLower(text.String())
	for _, v := range doc.Vocabulary {
		if len(ids) >= 8 {
			break
		}
		if containsWord(haystack, strings.ToLower(strings.TrimSpace(v.Word))) {
			add(v.Word)
		}
	}
	return ids
}

func lessonDurationMinutes(lesson Lesson) int {
	if lesson.Kind == "writing" && len(lesson.Questions) == 0 {
		return 8
	}
	d := 4 + len(lesson.Questions)
	if d < 5 {
		d = 5
	}
	if d > 15 {
		d = 15
	}
	return d
}

// Import validates doc and publishes it into the catalog tables in
// one transaction as one content version (SECURITY_GATE item 20,
// docs/bmad/82):
//
//   - hash sama dengan impor terakhir level ini -> versi yang sama,
//     baris yang ada dipakai lagi (idempotent, tidak ada mutasi);
//   - hash berubah (atau slug sudah ada tanpa riwayat impor, mis.
//     takeover slug seed) -> versi baru = max(versi ada)+1 untuk
//     semua entitas file ini, versi published lama diarsipkan.
//     Baris versi lama tidak pernah di-update kolom kontennya dan
//     tidak pernah dihapus (trigger migrasi 0032 menolaknya), jadi
//     attempt yang memaku versi lama tetap dinilai dengan kunci
//     yang dilihat learner.
//
// Mapping:
//
//	course      -> courses (level_from/level_to = level; skills
//	               derived from lessons; outcome/topics/
//	               prerequisites from the file, derived from
//	               description/modules/level when absent;
//	               icon/pro_only keep existing values)
//	modules     -> modules, sort_order = file order
//	lessons     -> lessons, sort_order = global file order (the
//	               learning-path lock chain), objective derived
//	               from the first body line, xp_reward 20,
//	               vocabulary_ids from authored lesson vocabulary
//	               (else words appearing in the lesson text);
//	               pro_only keeps its existing value
//	body        -> lesson_blocks "<lesson>-body" (kind writing for
//	               writing lessons, else explanation)
//	questions   -> exercises "<lesson>-q<N>" (correct_index stays
//	               server-only) + question blocks "<lesson>-q<N>-block"
//	vocabulary  -> vocabulary_items id "v-<level>-<word-slug>",
//	               meaning_id -> translation_id (definition,
//	               part_of_speech and related are not in the
//	               authoring schema and keep existing values)
//	pronunciation -> pronunciation_phrases "p-<level>-<N>"
//	assessment  -> assessment_types "level-<level>" +
//	               assessment_questions "aq-<level>-<N>"
//	               (kind multiple-choice, points 10; type flags
//	               affects_path/timed/cooldown/policy keep
//	               existing values)
//
// Rows the file no longer contains are retired by archiving, never
// deleted: lessons/modules of the course, vocabulary, pronunciation
// phrases and assessment questions under the level's reserved slug
// prefixes. Stale exercises/blocks stay attached to their old
// lesson_version and stop serving with it. Saved vocabulary and
// reviews keep resolving by id to the newest version.
//
// Every successful import appends a curriculum_imports row (content
// version + full document snapshot, append-only) and an audit_log
// row (action curriculum.import) in the same transaction.
// actorID may be "" for CLI imports.
func Import(ctx context.Context, pool *pgxpool.Pool, doc *Document, actorID, sourceFile string) (*Result, error) {
	if issues := Validate(doc); len(issues) > 0 {
		return nil, &ValidationError{Issues: issues}
	}
	level := doc.Level
	lower := strings.ToLower(level)
	counts := doc.Counts()
	result := &Result{
		Level:              level,
		CourseSlug:         doc.Course.Slug,
		SourceFile:         sourceFile,
		ContentHash:        doc.Hash(),
		Counts:             counts,
		AssessmentTypeSlug: AssessmentTypeSlug(level),
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	// Serialize concurrent imports (admin double-click, CLI + admin).
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(727002)`); err != nil {
		return nil, err
	}
	exec := func(sql string, args ...any) (int64, error) {
		tag, err := tx.Exec(ctx, sql, args...)
		if err != nil {
			return 0, err
		}
		return tag.RowsAffected(), nil
	}

	authoredLessons := []string{}
	authoredModules := []string{}
	authoredExercises := []string{}
	for _, mod := range doc.Modules {
		authoredModules = append(authoredModules, mod.Slug)
		for _, lesson := range mod.Lessons {
			authoredLessons = append(authoredLessons, lesson.Slug)
			for qi := range lesson.Questions {
				authoredExercises = append(authoredExercises,
					fmt.Sprintf("%s-q%d", lesson.Slug, qi+1))
			}
		}
	}
	authoredVocabulary := []string{}
	for _, v := range doc.Vocabulary {
		authoredVocabulary = append(authoredVocabulary,
			"v-"+lower+"-"+Slugify(v.Word))
	}
	authoredPronunciation := []string{}
	for i := range doc.Pronunciation {
		authoredPronunciation = append(authoredPronunciation,
			fmt.Sprintf("p-%s-%d", lower, i+1))
	}
	authoredAssessment := []string{}
	for i := range doc.Assessment.Questions {
		authoredAssessment = append(authoredAssessment,
			fmt.Sprintf("aq-%s-%d", lower, i+1))
	}

	// Cross-level slug guard: an A2 file must not hijack the A1
	// course or move an A1 lesson. Reorganising within the same
	// level (including taking over seed slugs) stays allowed.
	var existingLevel string
	err = tx.QueryRow(ctx, `SELECT level FROM courses WHERE slug=$1
		ORDER BY version DESC LIMIT 1`, doc.Course.Slug).Scan(&existingLevel)
	if err != nil && err != pgx.ErrNoRows {
		return nil, err
	}
	if err == nil && existingLevel != level {
		return nil, fmt.Errorf("course slug %q sudah dipakai level %s; gunakan slug lain untuk level %s",
			doc.Course.Slug, existingLevel, level)
	}
	var clashSlug, clashLevel string
	err = tx.QueryRow(ctx, `SELECT slug,level FROM lessons
		WHERE slug=ANY($1) AND level<>$2 LIMIT 1`,
		authoredLessons, level).Scan(&clashSlug, &clashLevel)
	if err != nil && err != pgx.ErrNoRows {
		return nil, err
	}
	if err == nil {
		return nil, fmt.Errorf("lesson slug %q sudah dipakai level %s; gunakan slug lain untuk level %s",
			clashSlug, clashLevel, level)
	}
	err = tx.QueryRow(ctx, `SELECT m.slug,c.level FROM modules m
		JOIN courses c ON c.slug=m.course_slug
			AND c.version=(SELECT MAX(version) FROM courses WHERE slug=m.course_slug)
		WHERE m.slug=ANY($1) AND c.level<>$2 LIMIT 1`,
		authoredModules, level).Scan(&clashSlug, &clashLevel)
	if err != nil && err != pgx.ErrNoRows {
		return nil, err
	}
	if err == nil {
		return nil, fmt.Errorf("module slug %q sudah dipakai level %s; gunakan slug lain untuk level %s",
			clashSlug, clashLevel, level)
	}

	// Content version for this import (see header). The newest
	// import row is the highest version; imported_at ties between
	// same-hash re-imports do not matter because they share version
	// and hash.
	var lastHash string
	var lastVersion int
	err = tx.QueryRow(ctx, `SELECT content_hash,version FROM curriculum_imports
		WHERE level=$1 ORDER BY version DESC, imported_at DESC LIMIT 1`,
		level).Scan(&lastHash, &lastVersion)
	if err != nil && err != pgx.ErrNoRows {
		return nil, err
	}
	var maxExisting int
	if err := tx.QueryRow(ctx, `SELECT GREATEST(
		COALESCE((SELECT MAX(version) FROM courses WHERE slug=$1),0),
		COALESCE((SELECT MAX(version) FROM modules WHERE slug=ANY($2)),0),
		COALESCE((SELECT MAX(version) FROM lessons WHERE slug=ANY($3)),0),
		COALESCE((SELECT MAX(version) FROM exercises WHERE slug=ANY($4)),0),
		COALESCE((SELECT MAX(version) FROM vocabulary_items WHERE id=ANY($5)),0),
		COALESCE((SELECT MAX(version) FROM pronunciation_phrases WHERE slug=ANY($6)),0),
		COALESCE((SELECT MAX(version) FROM assessment_types WHERE slug=$7),0),
		COALESCE((SELECT MAX(version) FROM assessment_questions WHERE slug=ANY($8)),0))`,
		doc.Course.Slug, authoredModules, authoredLessons, authoredExercises,
		authoredVocabulary, authoredPronunciation, result.AssessmentTypeSlug,
		authoredAssessment).Scan(&maxExisting); err != nil {
		return nil, err
	}
	version := lastVersion
	if lastHash != result.ContentHash || maxExisting != lastVersion {
		version = maxExisting
		if lastVersion > version {
			version = lastVersion
		}
		version++
	}
	result.Version = version

	// Operational values the authoring file does not carry are
	// copied from the newest existing row into the new version;
	// the old row itself is never mutated.
	courseIcon, courseProOnly := "book-outline", false
	_ = tx.QueryRow(ctx, `SELECT icon,pro_only FROM courses WHERE slug=$1
		ORDER BY version DESC LIMIT 1`, doc.Course.Slug).
		Scan(&courseIcon, &courseProOnly)
	lessonProOnly := map[string]bool{}
	{
		rows, err := tx.Query(ctx, `SELECT DISTINCT ON (slug) slug,pro_only
			FROM lessons WHERE slug=ANY($1) ORDER BY slug,version DESC`,
			authoredLessons)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var slug string
			var pro bool
			if err := rows.Scan(&slug, &pro); err != nil {
				rows.Close()
				return nil, err
			}
			lessonProOnly[slug] = pro
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return nil, err
		}
	}
	type vocabKept struct {
		partOfSpeech, definition string
		related                  []byte
	}
	vocabKeptByID := map[string]vocabKept{}
	{
		rows, err := tx.Query(ctx, `SELECT DISTINCT ON (id) id,part_of_speech,
			definition,related FROM vocabulary_items WHERE id=ANY($1)
			ORDER BY id,version DESC`, authoredVocabulary)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var id string
			var kept vocabKept
			if err := rows.Scan(&id, &kept.partOfSpeech, &kept.definition,
				&kept.related); err != nil {
				rows.Close()
				return nil, err
			}
			vocabKeptByID[id] = kept
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return nil, err
		}
	}
	typeAffectsPath, typeTimed, typeCooldown := false, false, 0
	typeRetakePolicy := "Retake any time."
	_ = tx.QueryRow(ctx, `SELECT affects_path,timed,retake_cooldown_hours,
		retake_policy FROM assessment_types WHERE slug=$1
		ORDER BY version DESC LIMIT 1`, result.AssessmentTypeSlug).
		Scan(&typeAffectsPath, &typeTimed, &typeCooldown, &typeRetakePolicy)

	// Archive superseded published versions first: the partial
	// unique indexes allow exactly one published row per slug, and
	// the whole import is one transaction, so learners never see
	// the intermediate state.
	for _, archive := range []struct {
		sql  string
		args []any
	}{
		{`UPDATE courses SET status='archived' WHERE slug=$1
			AND version<$2 AND status='published'`,
			[]any{doc.Course.Slug, version}},
		{`UPDATE modules SET status='archived' WHERE slug=ANY($1)
			AND version<$2 AND status='published'`,
			[]any{authoredModules, version}},
		{`UPDATE lessons SET status='archived' WHERE slug=ANY($1)
			AND version<$2 AND status='published'`,
			[]any{authoredLessons, version}},
		{`UPDATE vocabulary_items SET status='archived' WHERE id=ANY($1)
			AND version<$2 AND status='published'`,
			[]any{authoredVocabulary, version}},
		{`UPDATE pronunciation_phrases SET status='archived' WHERE slug=ANY($1)
			AND version<$2 AND status='published'`,
			[]any{authoredPronunciation, version}},
		{`UPDATE assessment_types SET status='archived' WHERE slug=$1
			AND version<$2 AND status='published'`,
			[]any{result.AssessmentTypeSlug, version}},
		{`UPDATE assessment_questions SET status='archived' WHERE slug=ANY($1)
			AND version<$2 AND status='published'`,
			[]any{authoredAssessment, version}},
	} {
		if _, err := exec(archive.sql, archive.args...); err != nil {
			return nil, fmt.Errorf("archive superseded: %w", err)
		}
	}

	skills := []string{}
	seenSkill := map[string]bool{}
	for _, mod := range doc.Modules {
		for _, lesson := range mod.Lessons {
			if !seenSkill[lesson.Skill] {
				seenSkill[lesson.Skill] = true
				skills = append(skills, lesson.Skill)
			}
		}
	}
	skillsJSON, _ := json.Marshal(skills)
	topicsJSON, _ := json.Marshal(courseTopics(doc))
	if _, err := exec(`INSERT INTO courses(slug,version,title,level,description,
		outcome,level_from,level_to,topics,skills,icon,pro_only,prerequisites,status)
		VALUES($1,$2,$3,$4,$5,$6,$4,$4,$7,$8,$9,$10,$11,'published')
		ON CONFLICT (slug,version) DO UPDATE SET status='published'`,
		doc.Course.Slug, version, doc.Course.Title, level, doc.Course.Description,
		courseOutcome(doc), topicsJSON, skillsJSON, courseIcon, courseProOnly,
		coursePrerequisites(doc)); err != nil {
		return nil, fmt.Errorf("course: %w", err)
	}

	sortOrder := 0
	for mi, mod := range doc.Modules {
		if _, err := exec(`INSERT INTO modules(slug,version,course_slug,title,sort_order,status)
			VALUES($1,$2,$3,$4,$5,'published')
			ON CONFLICT (slug,version) DO UPDATE SET status='published'`,
			mod.Slug, version, doc.Course.Slug, mod.Title, mi+1); err != nil {
			return nil, fmt.Errorf("module %s: %w", mod.Slug, err)
		}
		for _, lesson := range mod.Lessons {
			sortOrder++
			vocabIDsJSON, _ := json.Marshal(lessonVocabularyIDs(doc, lesson))
			if _, err := exec(`INSERT INTO lessons(slug,version,course_slug,module_slug,title,
				objective,level,sort_order,kind,skill,duration_minutes,xp_reward,
				vocabulary_ids,pro_only,status)
				VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,20,$12,$13,'published')
				ON CONFLICT (slug,version) DO UPDATE SET status='published'`,
				lesson.Slug, version, doc.Course.Slug, mod.Slug, lesson.Title,
				objectiveFromBody(lesson.Body), level, sortOrder,
				lesson.Kind, lesson.Skill, lessonDurationMinutes(lesson),
				vocabIDsJSON, lessonProOnly[lesson.Slug]); err != nil {
				return nil, fmt.Errorf("lesson %s: %w", lesson.Slug, err)
			}

			blockKind := "explanation"
			if lesson.Kind == "writing" {
				blockKind = "writing"
			}
			if _, err := exec(`INSERT INTO lesson_blocks(slug,lesson_slug,lesson_version,kind,title,body,sort_order)
				VALUES($1,$2,$3,$4,$5,$6,1)
				ON CONFLICT (slug,lesson_slug,lesson_version) DO NOTHING`,
				lesson.Slug+"-body", lesson.Slug, version, blockKind,
				lesson.Title, lesson.Body); err != nil {
				return nil, fmt.Errorf("lesson body block %s: %w", lesson.Slug, err)
			}
			for qi, q := range lesson.Questions {
				exSlug := fmt.Sprintf("%s-q%d", lesson.Slug, qi+1)
				options, _ := json.Marshal(q.Options)
				if _, err := exec(`INSERT INTO exercises(slug,version,lesson_slug,lesson_version,
					prompt,options,correct_index,explanation,sort_order)
					VALUES($1,$2,$3,$2,$4,$5,$6,$7,$8)
					ON CONFLICT (slug,version) DO NOTHING`,
					exSlug, version, lesson.Slug, q.Prompt, options,
					*q.CorrectIndex, q.Explanation, qi+1); err != nil {
					return nil, fmt.Errorf("exercise %s: %w", exSlug, err)
				}
				if _, err := exec(`INSERT INTO lesson_blocks(slug,lesson_slug,lesson_version,kind,title,body,exercise_slug,sort_order)
					VALUES($1,$2,$3,'question',$4,'',$5,$6)
					ON CONFLICT (slug,lesson_slug,lesson_version) DO NOTHING`,
					exSlug+"-block", lesson.Slug, version,
					fmt.Sprintf("Question %d", qi+1), exSlug, qi+2); err != nil {
					return nil, fmt.Errorf("question block %s: %w", exSlug, err)
				}
			}
		}
	}

	for _, v := range doc.Vocabulary {
		id := "v-" + lower + "-" + Slugify(v.Word)
		kept := vocabKeptByID[id]
		related := kept.related
		if len(related) == 0 {
			related = []byte("[]")
		}
		if _, err := exec(`INSERT INTO vocabulary_items(id,version,word,part_of_speech,phonetic,
			definition,example,translation_id,related,level,status)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'published')
			ON CONFLICT (id,version) DO UPDATE SET status='published'`,
			id, version, strings.TrimSpace(v.Word), kept.partOfSpeech,
			v.Phonetic, kept.definition, v.Example, v.MeaningID, related,
			level); err != nil {
			return nil, fmt.Errorf("vocabulary %s: %w", v.Word, err)
		}
	}
	if result.ArchivedVocabulary, err = exec(`UPDATE vocabulary_items
		SET status='archived' WHERE id LIKE $1 AND id <> ALL($2)
		AND status='published'`,
		"v-"+lower+"-%", authoredVocabulary); err != nil {
		return nil, fmt.Errorf("archive vocabulary: %w", err)
	}

	for i, p := range doc.Pronunciation {
		slug := fmt.Sprintf("p-%s-%d", lower, i+1)
		if _, err := exec(`INSERT INTO pronunciation_phrases(slug,version,phrase,focus,level,sort_order,status)
			VALUES($1,$2,$3,$4,$5,$6,'published')
			ON CONFLICT (slug,version) DO UPDATE SET status='published'`,
			slug, version, p.Phrase, p.Focus, level,
			(levelIndex(level)+1)*100+i+1); err != nil {
			return nil, fmt.Errorf("pronunciation %s: %w", slug, err)
		}
	}
	if result.ArchivedPronunciation, err = exec(`UPDATE pronunciation_phrases
		SET status='archived' WHERE slug LIKE $1 AND slug <> ALL($2)
		AND status='published'`,
		"p-"+lower+"-%", authoredPronunciation); err != nil {
		return nil, fmt.Errorf("archive pronunciation: %w", err)
	}

	assessSkills := []string{}
	seenAssessSkill := map[string]bool{}
	for _, q := range doc.Assessment.Questions {
		if !seenAssessSkill[q.Skill] {
			seenAssessSkill[q.Skill] = true
			assessSkills = append(assessSkills, q.Skill)
		}
	}
	assessSkillsJSON, _ := json.Marshal(assessSkills)
	duration := len(doc.Assessment.Questions)
	if duration < 5 {
		duration = 5
	}
	if _, err := exec(`INSERT INTO assessment_types(slug,version,title,description,duration_minutes,
		skills,affects_path,timed,retake_cooldown_hours,retake_policy,sort_order,status)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'published')
		ON CONFLICT (slug,version) DO UPDATE SET status='published'`,
		result.AssessmentTypeSlug, version, doc.Assessment.Title,
		"Assessment level "+level, duration, assessSkillsJSON,
		typeAffectsPath, typeTimed, typeCooldown, typeRetakePolicy,
		10+levelIndex(level)); err != nil {
		return nil, fmt.Errorf("assessment type: %w", err)
	}
	for i, q := range doc.Assessment.Questions {
		slug := fmt.Sprintf("aq-%s-%d", lower, i+1)
		options, _ := json.Marshal(q.Options)
		if _, err := exec(`INSERT INTO assessment_questions(slug,version,type_slugs,kind,skill,
			prompt,options,correct_index,explanation,points,sort_order,status)
			VALUES($1,$2,ARRAY[$3],'multiple-choice',$4,$5,$6,$7,$8,10,$9,'published')
			ON CONFLICT (slug,version) DO UPDATE SET status='published'`,
			slug, version, result.AssessmentTypeSlug, q.Skill, q.Prompt,
			options, *q.CorrectIndex, q.Explanation, i+1); err != nil {
			return nil, fmt.Errorf("assessment question %s: %w", slug, err)
		}
	}
	if result.ArchivedAssessmentQuestions, err = exec(`UPDATE assessment_questions
		SET status='archived' WHERE slug LIKE $1 AND slug <> ALL($2)
		AND status='published'`,
		"aq-"+lower+"-%", authoredAssessment); err != nil {
		return nil, fmt.Errorf("archive assessment questions: %w", err)
	}

	// Retire course content the file no longer contains (archive,
	// never delete: pinned attempts and history keep resolving).
	if result.ArchivedLessons, err = exec(`UPDATE lessons SET status='archived'
		WHERE course_slug=$1 AND slug <> ALL($2) AND status='published'`,
		doc.Course.Slug, authoredLessons); err != nil {
		return nil, fmt.Errorf("archive lessons: %w", err)
	}
	if result.RemovedModules, err = exec(`UPDATE modules SET status='archived'
		WHERE course_slug=$1 AND slug <> ALL($2) AND status='published'`,
		doc.Course.Slug, authoredModules); err != nil {
		return nil, fmt.Errorf("archive modules: %w", err)
	}

	// The real A1 curriculum replaces the starter seed course
	// (docs/bmad/44): archive it and its remaining lessons so
	// learners only see authored content. Only A1 triggers this —
	// importing B2 first must not empty the A1 catalog — and an
	// A1 file that reuses the seed slug already took the course
	// over above, so there is nothing to retire.
	if level == "A1" && doc.Course.Slug != SeedCourseSlug {
		if result.ArchivedSeedLessons, err = exec(`UPDATE lessons
			SET status='archived'
			WHERE course_slug=$1 AND status='published'`,
			SeedCourseSlug); err != nil {
			return nil, fmt.Errorf("archive seed lessons: %w", err)
		}
		var archived int64
		if archived, err = exec(`UPDATE courses SET status='archived'
			WHERE slug=$1 AND status='published'`,
			SeedCourseSlug); err != nil {
			return nil, fmt.Errorf("archive seed course: %w", err)
		}
		result.ArchivedSeedCourse = archived > 0
	}

	countsJSON, _ := json.Marshal(counts)
	documentJSON, _ := json.Marshal(doc)
	var actor any
	if actorID != "" {
		actor = actorID
	}
	if _, err := exec(`INSERT INTO curriculum_imports(id,level,course_slug,source_file,
		content_hash,counts,actor_id,version,document)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
		platform.NewUUID(), level, doc.Course.Slug, sourceFile,
		result.ContentHash, countsJSON, actor, version, documentJSON); err != nil {
		return nil, fmt.Errorf("import record: %w", err)
	}
	detail, _ := json.Marshal(map[string]any{
		"sourceFile": sourceFile, "contentHash": result.ContentHash,
		"version": version, "counts": counts,
		"archivedLessons":             result.ArchivedLessons,
		"removedModules":              result.RemovedModules,
		"archivedVocabulary":          result.ArchivedVocabulary,
		"archivedPronunciation":       result.ArchivedPronunciation,
		"archivedAssessmentQuestions": result.ArchivedAssessmentQuestions,
		"archivedSeedCourse":          result.ArchivedSeedCourse,
		"archivedSeedLessons":         result.ArchivedSeedLessons,
	})
	if _, err := exec(`INSERT INTO audit_log(id,actor_id,action,target,detail)
		VALUES($1,$2,'curriculum.import',$3,$4)`,
		platform.NewUUID(), actor, level+"/"+doc.Course.Slug, detail); err != nil {
		return nil, fmt.Errorf("audit: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return result, nil
}

// FileStatus is the authored-file side of one level's status.
type FileStatus struct {
	Exists     bool    `json:"exists"`
	Name       string  `json:"name,omitempty"`
	Valid      bool    `json:"valid"`
	IssueCount int     `json:"issueCount"`
	Issues     []Issue `json:"issues"`
	Counts     *Counts `json:"counts,omitempty"`
	Hash       string  `json:"hash,omitempty"`
}

// DatabaseStatus is what learners can actually reach for a level.
type DatabaseStatus struct {
	CourseSlugs         []string `json:"courseSlugs"`
	Lessons             int      `json:"lessons"`
	Questions           int      `json:"questions"`
	Vocabulary          int      `json:"vocabulary"`
	Pronunciation       int      `json:"pronunciation"`
	AssessmentTypeSlug  string   `json:"assessmentTypeSlug"`
	AssessmentTypeReady bool     `json:"assessmentTypeReady"`
	AssessmentQuestions int      `json:"assessmentQuestions"`
}

// LastImport is the newest curriculum_imports row for a level.
type LastImport struct {
	SourceFile  string    `json:"sourceFile"`
	ContentHash string    `json:"contentHash"`
	Version     int       `json:"version"`
	Counts      Counts    `json:"counts"`
	ImportedAt  time.Time `json:"importedAt"`
}

// LevelStatus joins file, database and last-import state. InSync is
// true only when the file on disk is valid and its hash equals the
// last imported hash.
type LevelStatus struct {
	Level      string         `json:"level"`
	File       FileStatus     `json:"file"`
	Database   DatabaseStatus `json:"database"`
	LastImport *LastImport    `json:"lastImport"`
	InSync     bool           `json:"inSync"`
}

const maxStatusIssues = 50

// Status reports every level A1..C1 against the files in dir.
func Status(ctx context.Context, pool *pgxpool.Pool, dir string) ([]LevelStatus, error) {
	out := make([]LevelStatus, 0, len(Levels))
	for _, level := range Levels {
		st := LevelStatus{Level: level}
		st.File.Issues = []Issue{}
		doc, name, issues, err := LoadFile(dir, level)
		switch {
		case err == ErrFileNotFound:
			// Exists=false, Valid=false: reported, not hidden.
		case err != nil:
			return nil, err
		default:
			st.File.Exists = true
			st.File.Name = name
			if doc != nil {
				issues = append(issues, Validate(doc)...)
				counts := doc.Counts()
				st.File.Counts = &counts
				st.File.Hash = doc.Hash()
			}
			if issues == nil {
				issues = []Issue{}
			}
			st.File.IssueCount = len(issues)
			st.File.Valid = len(issues) == 0
			if len(issues) > maxStatusIssues {
				issues = issues[:maxStatusIssues]
			}
			st.File.Issues = issues
		}

		db := DatabaseStatus{CourseSlugs: []string{}, AssessmentTypeSlug: AssessmentTypeSlug(level)}
		rows, err := pool.Query(ctx, `SELECT DISTINCT slug FROM courses
			WHERE level=$1 AND status='published' ORDER BY slug`, level)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var slug string
			if err := rows.Scan(&slug); err != nil {
				rows.Close()
				return nil, err
			}
			db.CourseSlugs = append(db.CourseSlugs, slug)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return nil, err
		}
		if err := pool.QueryRow(ctx, `SELECT
			(SELECT COUNT(*) FROM lessons WHERE level=$1 AND status='published'),
			(SELECT COUNT(*) FROM exercises e JOIN lessons l
			   ON l.slug=e.lesson_slug AND l.version=e.lesson_version
			 WHERE l.level=$1 AND l.status='published'),
			(SELECT COUNT(*) FROM vocabulary_items WHERE level=$1 AND status='published'),
			(SELECT COUNT(*) FROM pronunciation_phrases WHERE level=$1 AND status='published'),
			(SELECT COUNT(*) FROM assessment_questions
			 WHERE $2=ANY(type_slugs) AND status='published'),
			EXISTS(SELECT 1 FROM assessment_types WHERE slug=$2 AND status='published')`,
			level, db.AssessmentTypeSlug).
			Scan(&db.Lessons, &db.Questions, &db.Vocabulary, &db.Pronunciation,
				&db.AssessmentQuestions, &db.AssessmentTypeReady); err != nil {
			return nil, err
		}
		st.Database = db

		var last LastImport
		var countsRaw []byte
		err = pool.QueryRow(ctx, `SELECT source_file,content_hash,version,counts,imported_at
			FROM curriculum_imports WHERE level=$1
			ORDER BY version DESC, imported_at DESC LIMIT 1`, level).
			Scan(&last.SourceFile, &last.ContentHash, &last.Version, &countsRaw, &last.ImportedAt)
		if err != nil && err != pgx.ErrNoRows {
			return nil, err
		}
		if err == nil {
			_ = json.Unmarshal(countsRaw, &last.Counts)
			st.LastImport = &last
			// InSync is hash AND live row counts (audit 48 K-11):
			// rows deleted by hand from the DB must not still
			// report in-sync. Vocabulary is >= because vocabulary
			// rows are never archived on import (renamed words
			// leave orphans by design), so only a shortfall is
			// drift there.
			st.InSync = st.File.Valid && st.File.Hash == last.ContentHash &&
				st.File.Counts != nil &&
				db.Lessons == st.File.Counts.Lessons &&
				db.Questions == st.File.Counts.Questions &&
				db.Pronunciation == st.File.Counts.Pronunciation &&
				db.AssessmentQuestions == st.File.Counts.AssessmentQuestions &&
				db.Vocabulary >= st.File.Counts.Vocabulary &&
				db.AssessmentTypeReady
		}
		out = append(out, st)
	}
	return out, nil
}
