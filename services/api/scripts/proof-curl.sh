#!/usr/bin/env bash
# Bukti alur ujung-ke-ujung irisan pertama lewat curl (tanpa mencetak secret).
# Prasyarat: server jalan di $BASE, admin bootstrap sudah dibuat cmd/seed.
set -u
BASE="${BASE:-http://127.0.0.1:18080}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@example.com}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:?isi ADMIN_PASSWORD}"
EMAIL="proof-$(date +%s)@example.com"
PW="kata-sandi-proof-1"
say() { echo "== $*"; }
code() { curl -s -o /tmp/proof-body.json -w '%{http_code}' "$@"; }

say "health";            echo "$(code $BASE/v1/health) $(cat /tmp/proof-body.json)"
say "register"
echo "$(code -X POST $BASE/v1/auth/register -H 'Content-Type: application/json' \
  -d "{\"name\":\"Proof\",\"email\":\"$EMAIL\",\"password\":\"$PW\",\"dateOfBirth\":\"2000-01-01\"}")"
ACCESS=$(jq -r .accessToken /tmp/proof-body.json); USER_ID=$(jq -r .user.id /tmp/proof-body.json)
AUTH="Authorization: Bearer $ACCESS"
say "onboarding selesai"
echo "$(code -X PUT $BASE/v1/me/onboarding -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"displayName":"Proof","goal":"daily","selfLevel":"A1","dailyTargetMinutes":10,"timezone":"Asia/Jakarta","uiLanguage":"id","completed":true}') $(jq -c '{onboardingStatus,xpAwarded}' /tmp/proof-body.json)"
say "katalog (cek answer key tidak bocor)"
code $BASE/v1/lessons/l-a1-greetings -H "$AUTH" >/dev/null
jq -c '{id,title,exercises:(.exercises|length)}' /tmp/proof-body.json
grep -q correctIndex /tmp/proof-body.json && echo "BOCOR: correctIndex" || echo "answer key: tidak ada di payload"
say "attempt + submit 5/5"
code -X POST $BASE/v1/lessons/l-a1-greetings/attempts -H "$AUTH" >/dev/null
ATTEMPT=$(jq -r .attemptId /tmp/proof-body.json)
echo "$(code -X POST $BASE/v1/attempts/$ATTEMPT/submit -H "$AUTH" -H 'Idempotency-Key: proof-submit-1' \
  -H 'Content-Type: application/json' -d '{"answers":[
  {"exerciseId":"q-greet-1","selectedIndex":0},{"exerciseId":"q-greet-2","selectedIndex":1},
  {"exerciseId":"q-greet-3","selectedIndex":0},{"exerciseId":"q-greet-4","selectedIndex":0},
  {"exerciseId":"q-greet-5","selectedIndex":1}]}') $(jq -c '{scorePercent,passed,xpAwarded}' /tmp/proof-body.json)"
say "progress"
code $BASE/v1/me/progress -H "$AUTH" >/dev/null; jq -c '{xp,streakDays,lessonsCompleted,activeToday}' /tmp/proof-body.json
say "subscription free"
code $BASE/v1/me/subscription -H "$AUTH" >/dev/null; jq -c '{planId,quota}' /tmp/proof-body.json
say "reservasi 600 -> kedua ditolak -> heartbeat -> settle 420"
echo "$(code -X POST $BASE/v1/voice/reservations -H "$AUTH" -H 'Idempotency-Key: proof-res-1' \
  -H 'Content-Type: application/json' -d '{"requestedSeconds":600}') $(jq -c '{providerKey,reservedSeconds,status}' /tmp/proof-body.json)"
RES=$(jq -r .id /tmp/proof-body.json)
echo "kedua: $(code -X POST $BASE/v1/voice/reservations -H "$AUTH" -H 'Content-Type: application/json' -d '{}') $(jq -c .error.code /tmp/proof-body.json)"
echo "heartbeat: $(code -X POST $BASE/v1/voice/reservations/$RES/heartbeat -H "$AUTH")"
echo "settle: $(code -X POST $BASE/v1/voice/reservations/$RES/settle -H "$AUTH" \
  -H 'Content-Type: application/json' -d '{"usedSeconds":420}') $(jq -c '{settledSeconds,releasedSeconds,available:.quota.availableSeconds}' /tmp/proof-body.json)"
say "ledger"
code "$BASE/v1/me/quota/ledger?limit=10" -H "$AUTH" >/dev/null
jq -c '[.items[]|{kind,seconds}]' /tmp/proof-body.json
say "admin: login, ubah provider, key ter-mask, grant premium, audit"
code -X POST $BASE/v1/auth/login -H 'Content-Type: application/json' \
  -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"$ADMIN_PASSWORD\"}" >/dev/null
ADMIN=$(jq -r .accessToken /tmp/proof-body.json); AAUTH="Authorization: Bearer $ADMIN"
echo "learner ke admin: $(code $BASE/v1/admin/providers -H "$AUTH")"
echo "put key: $(code -X PUT $BASE/v1/admin/providers/realtime_conversation/gemini_live/api-key -H "$AAUTH" \
  -H 'Content-Type: application/json' -d '{"apiKey":"sk-proof-key-9876"}') $(jq -c . /tmp/proof-body.json)"
code $BASE/v1/admin/providers -H "$AAUTH" >/dev/null
jq -c '.capabilities[]|select(.capability=="realtime_conversation")|.providers[]|{providerKey,priority,apiKeyMasked,budgetWarning}' /tmp/proof-body.json
echo "grant premium: $(code -X POST $BASE/v1/admin/users/$USER_ID/grant-plan -H "$AAUTH" \
  -H 'Content-Type: application/json' -d '{"planId":"premium","until":"2027-01-31T00:00:00Z","reason":"bukti curl"}')"
code $BASE/v1/me/subscription -H "$AUTH" >/dev/null; jq -c '{planId,available:.quota.availableSeconds}' /tmp/proof-body.json
code "$BASE/v1/admin/audit-log?limit=5" -H "$AAUTH" >/dev/null
jq -c '[.items[].action]' /tmp/proof-body.json
grep -q 'sk-proof-key' /tmp/proof-body.json && echo "BOCOR: key di audit" || echo "audit: tanpa secret"
say "selesai"
