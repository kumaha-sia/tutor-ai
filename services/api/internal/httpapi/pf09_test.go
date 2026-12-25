package httpapi

// PF09 Tutor teks regression:
// S3 conversation XP was +20 per 3-turn chat (farmable to the daily
// message quota); S4 regenerate appended a duplicate tutor reply and
// double-counted corrections; R summary grammar ("1 corrections").

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func pf09CorrectionReply(w http.ResponseWriter, r *http.Request) {
	raw, _ := json.Marshal(map[string]any{
		"candidates": []map[string]any{{"content": map[string]any{
			"parts": []map[string]any{{"text": `{"reply":"Nice try! What next?","correction":"I went to the market.","explanation":"Past form."}`}}}}},
		"usageMetadata": map[string]any{"promptTokenCount": 10, "candidatesTokenCount": 5},
	})
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(raw)
}

func TestPF09RegenerateReplacesReplyAndSummaryGrammar(t *testing.T) {
	_, ts, access, convUser := setupTextTutor(t, pf09CorrectionReply)
	convID := strings.Split(convUser, "|")[0]

	code, body, raw := do(t, ts, "POST", "/v1/conversations/"+convID+"/messages", access,
		map[string]any{"text": "I goed to market."}, map[string]string{"Idempotency-Key": "pf09-m1"})
	if code != 200 {
		t.Fatalf("send = %d %s", code, raw)
	}
	firstReplyID := body["tutorReply"].(map[string]any)["id"].(string)

	code, body, raw = do(t, ts, "POST", "/v1/conversations/"+convID+"/messages", access,
		map[string]any{"text": "I goed to market.", "regenerate": true},
		map[string]string{"Idempotency-Key": "pf09-regen1"})
	if code != 200 {
		t.Fatalf("regenerate = %d %s", code, raw)
	}
	if body["tutorReply"].(map[string]any)["id"].(string) == firstReplyID {
		t.Fatal("regenerate must produce a new reply id")
	}

	code, body, raw = do(t, ts, "GET", "/v1/conversations/"+convID, access, nil, nil)
	if code != 200 {
		t.Fatalf("get = %d %s", code, raw)
	}
	msgs := body["messages"].([]any)
	learners, tutors := 0, 0
	for _, m := range msgs {
		switch m.(map[string]any)["speaker"] {
		case "learner":
			learners++
		case "tutor":
			tutors++
		}
	}
	// Opening line + exactly one reply to the learner turn.
	if learners != 1 || tutors != 2 {
		t.Fatalf("messages learners=%d tutors=%d, want 1/2 (regenerate duplicated?)", learners, tutors)
	}

	code, body, raw = do(t, ts, "POST", "/v1/conversations/"+convID+"/end", access,
		map[string]any{}, map[string]string{"Idempotency-Key": "pf09-end1"})
	if code != 200 {
		t.Fatalf("end = %d %s", code, raw)
	}
	summary := body["summary"].(string)
	if !strings.Contains(summary, "1 learner turn") || !strings.Contains(summary, "1 correction.") {
		t.Fatalf("summary grammar/count wrong: %q", summary)
	}
	if body["corrections"].(float64) != 1 {
		t.Fatalf("corrections = %v, want 1 (regenerate double-counted)", body["corrections"])
	}
}

func TestPF09ConversationXPOncePerDay(t *testing.T) {
	_, ts, access, convUser := setupTextTutor(t, pf09CorrectionReply)
	first := strings.Split(convUser, "|")[0]

	endThreeTurns := func(convID, prefix string) map[string]any {
		for i := 0; i < 3; i++ {
			code, _, raw := do(t, ts, "POST", "/v1/conversations/"+convID+"/messages", access,
				map[string]any{"text": "Message about my week."},
				map[string]string{"Idempotency-Key": prefix + "-m" + string(rune('0'+i))})
			if code != 200 {
				t.Fatalf("send %s/%d = %d %s", prefix, i, code, raw)
			}
		}
		code, body, raw := do(t, ts, "POST", "/v1/conversations/"+convID+"/end", access,
			map[string]any{}, map[string]string{"Idempotency-Key": prefix + "-end"})
		if code != 200 {
			t.Fatalf("end %s = %d %s", prefix, code, raw)
		}
		return body
	}

	if xp := endThreeTurns(first, "pf09a")["xpEarned"].(float64); xp != 20 {
		t.Fatalf("first conversation xp = %v, want 20", xp)
	}

	code, conv, raw := do(t, ts, "POST", "/v1/conversations", access, map[string]any{
		"setup": map[string]any{"modeId": "roleplay", "scenarioId": "s-role-cafe"}},
		map[string]string{"Idempotency-Key": "pf09-second-conv"})
	if code != 201 {
		t.Fatalf("create second = %d %s", code, raw)
	}
	second := endThreeTurns(conv["id"].(string), "pf09b")
	if xp := second["xpEarned"].(float64); xp != 0 {
		t.Fatalf("second same-day conversation xp = %v, want 0 (daily cap)", xp)
	}
	if !strings.Contains(second["summary"].(string), "already awarded") {
		t.Fatalf("second summary must explain zero XP: %q", second["summary"])
	}
}
