package httpapi

// PF11 Vocabulary regression: unsave of an unknown word silently
// succeeded (200) while save of the same word was 404.

import "testing"

func TestPF11SavedVocabularyUnknownWord404BothWays(t *testing.T) {
	_, ts := reset(t)
	access, _, _ := register(t, ts, "pf11@example.com")
	code, _, raw := do(t, ts, "PUT", "/v1/me/saved-vocabulary/v-tidak-ada", access, map[string]any{}, nil)
	if code != 404 {
		t.Fatalf("save unknown = %d, want 404 (%s)", code, raw)
	}
	code, _, raw = do(t, ts, "DELETE", "/v1/me/saved-vocabulary/v-tidak-ada", access, nil, nil)
	if code != 404 {
		t.Fatalf("unsave unknown = %d, want 404 (%s)", code, raw)
	}
	// Save/unsave a real word stays idempotent.
	for i := 0; i < 2; i++ {
		code, _, raw = do(t, ts, "PUT", "/v1/me/saved-vocabulary/v-bill", access, map[string]any{}, nil)
		if code != 200 {
			t.Fatalf("save bill #%d = %d (%s)", i, code, raw)
		}
	}
	for i := 0; i < 2; i++ {
		code, _, raw = do(t, ts, "DELETE", "/v1/me/saved-vocabulary/v-bill", access, nil, nil)
		if code != 200 {
			t.Fatalf("unsave bill #%d = %d (%s)", i, code, raw)
		}
	}
}
