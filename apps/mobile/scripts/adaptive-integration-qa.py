#!/usr/bin/env python3
"""Doc 54 adversarial integration QA against a real local backend+PG.
Sequence: age-gate ID/EN pre-login -> register 16+ -> adaptive null
mastery -> save vocab -> due -> review good + idempotent replay +
cross-word key conflict -> again lapse -> lesson complete -> mastery/
recommendation change -> language ID/EN sync (appLanguage + uiLanguage)
-> invalid token/grade/unknown word. Prints PASS/FAIL per check."""
import json, os, sys, urllib.request, urllib.error, uuid

BASE = os.environ.get("LERIVO_API_BASE", "http://127.0.0.1:18099/v1")
fails = []
def req(method, path, token=None, body=None, lang=None, idem=None):
    r = urllib.request.Request(BASE + path, method=method)
    data = None
    if body is not None:
        data = json.dumps(body).encode(); r.add_header("Content-Type", "application/json")
    if token: r.add_header("Authorization", f"Bearer {token}")
    if lang: r.add_header("Accept-Language", lang)
    if idem: r.add_header("Idempotency-Key", idem)
    try:
        with urllib.request.urlopen(r, data=data, timeout=15) as resp:
            return resp.status, json.loads(resp.read() or b"{}")
    except urllib.error.HTTPError as e:
        raw = e.read()
        try: return e.code, json.loads(raw or b"{}")
        except Exception: return e.code, {"raw": raw.decode(errors="replace")}
def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + (f" :: {extra}" if extra and not cond else ""))
    if not cond: fails.append(name)

email = f"qa54-{uuid.uuid4().hex[:8]}@example.com"
# 1. Age gate pre-login follows Accept-Language
c, b = req("POST", "/auth/register", lang="id", body={"name":"Kecil","email":"kecil-"+email,"password":"password-kuat-123","dateOfBirth":"2018-01-01"})
msg_id = b.get("error",{}).get("message","")
check("age-gate ID rejected", c >= 400, f"{c} {b}")
c, b = req("POST", "/auth/register", lang="en", body={"name":"Kid","email":"kid-"+email,"password":"password-kuat-123","dateOfBirth":"2018-01-01"})
msg_en = b.get("error",{}).get("message","")
check("age-gate EN differs from ID", c >= 400 and msg_en and msg_en != msg_id, f"id={msg_id!r} en={msg_en!r}")
print(f"  age-gate ID: {msg_id}\n  age-gate EN: {msg_en}")

# 2. Register 16+ in ID
c, b = req("POST", "/auth/register", lang="id", body={"name":"QA Adaptive","email":email,"password":"password-kuat-123","dateOfBirth":"2000-05-01"})
check("register 16+", c in (200,201) and b.get("accessToken"), f"{c} {b}")
tok = b["accessToken"]

# 3. Adaptive initial: null mastery, ID reason, no due
c, a = req("GET", "/me/adaptive", tok, lang="id")
check("adaptive initial 200", c == 200, f"{c} {a}")
check("mastery all null/no_evidence", len(a["mastery"]) == 7 and all(m["mastery"] is None and m["status"]=="no_evidence" for m in a["mastery"]), str(a["mastery"]))
check("focusSkill null", a["focusSkill"] is None)
rec0 = a["recommendedLesson"]
check("recommended lesson + ID reason", bool(rec0) and bool(rec0["reason"]), str(rec0))
print(f"  rec0: {rec0['lessonId']} reason={rec0['reason']!r} lang={a['language']}")
check("due 0 deck empty", a["dueReviewCount"] == 0 and a["reviewDeck"]["total"] == 0)

# 4. Save two words -> due
c, v = req("GET", "/vocabulary?limit=5", tok)
items = v.get("items", v if isinstance(v, list) else [])
check("vocabulary catalog", c == 200 and len(items) >= 2, f"{c} {str(v)[:200]}")
w1, w2 = items[0]["id"], items[1]["id"]
for w in (w1, w2):
    c, b = req("PUT", f"/me/saved-vocabulary/{w}", tok, body={})
    check(f"save {w}", c in (200,201,204), f"{c} {b}")
c, a = req("GET", "/me/adaptive", tok)
check("due=2 after save", a["dueReviewCount"] == 2 and len(a["dueReviews"]) == 2, str(a["reviewDeck"]))

# 5. Review good + replay + cross-word conflict
key = "qa54-" + uuid.uuid4().hex
c, r = req("POST", f"/me/vocabulary-reviews/{w1}", tok, body={"grade":2}, idem=key)
check("review good interval 2d", c == 200 and r["intervalDays"] == 2 and r["dueReviewCount"] == 1 and not r["replayed"], f"{c} {r}")
c, r2 = req("POST", f"/me/vocabulary-reviews/{w1}", tok, body={"grade":2}, idem=key)
check("replay same key, same schedule", c == 200 and r2["replayed"] and r2["dueAt"] == r["dueAt"], f"{c} {r2}")
c, r3 = req("POST", f"/me/vocabulary-reviews/{w2}", tok, body={"grade":2}, idem=key)
check("same key other word 409", c == 409, f"{c} {r3}")

# 6. Again on w2 -> lapse, +10min
c, r = req("POST", f"/me/vocabulary-reviews/{w2}", tok, body={"grade":0}, idem="qa54-"+uuid.uuid4().hex)
check("again lapse interval 0", c == 200 and r["lapses"] == 1 and r["intervalDays"] == 0 and r["repetitions"] == 0, f"{c} {r}")
c, a = req("GET", "/me/adaptive", tok)
vm = next(m for m in a["mastery"] if m["skill"] == "vocabulary")
check("vocabulary mastery from reviews (75,0 -> ~37)", vm["mastery"] is not None and vm["evidenceBySource"]["review"] == 2, str(vm))
print(f"  vocabulary mastery={vm['mastery']} evidence={vm['evidenceBySource']} focus={a['focusSkill']}")

# 7. Invalid grade / unknown word / not-in-deck localized
c, b = req("POST", f"/me/vocabulary-reviews/{w1}", tok, body={"grade":9})
check("grade 9 -> 400 field error", c == 400 and "grade" in json.dumps(b), f"{c} {b}")
c, b = req("POST", "/me/vocabulary-reviews/v-tidak-ada", tok, body={"grade":2}, lang="id")
check("unknown word 404 ID", c == 404 and "tidak" in b.get("error",{}).get("message","").lower(), f"{c} {b}")
w3 = items[2]["id"] if len(items) > 2 else None
if w3:
    c, b = req("POST", f"/me/vocabulary-reviews/{w3}", tok, body={"grade":2})
    check("not-in-deck 404", c == 404, f"{c} {b}")

# 8. Complete recommended lesson (seed greetings answers if that lesson, else empty answers still records evidence attempt)
answers = [{"questionId":f"q-greet-{i}","value":v} for i,v in enumerate(["0","1","0","0","1"],1)]
c, b = req("POST", f"/me/lessons/{rec0['lessonId']}/complete", tok, body={"answers":answers,"durationSeconds":300}, idem="qa54-"+uuid.uuid4().hex)
check("lesson complete 200", c == 200, f"{c} {b}")
print(f"  complete: passed={b.get('passed')} score={b.get('scorePercent')} xp={b.get('xpEarned')}")
c, a2 = req("GET", "/me/adaptive", tok)
evidenced = [m for m in a2["mastery"] if m["mastery"] is not None]
check("mastery evidence grew after lesson", any(m["evidenceBySource"]["lesson"] > 0 for m in a2["mastery"]), str([(m['skill'],m['mastery'],m['evidenceBySource']) for m in evidenced]))
check("recommendation moved or lessonsCompleted grew",
      a2["lessonsCompleted"] > a["lessonsCompleted"] or (a2["recommendedLesson"] or {}).get("lessonId") != rec0["lessonId"],
      f"completed {a['lessonsCompleted']}->{a2['lessonsCompleted']} rec {(a2['recommendedLesson'] or {}).get('lessonId')}")
print(f"  rec after lesson: {(a2['recommendedLesson'] or {}).get('lessonId')} reason={(a2['recommendedLesson'] or {}).get('reason')!r} completed={a2['lessonsCompleted']}/{a2['lessonsTotal']}")

# 9. Language switch via appLanguage -> adaptive EN + error EN; sync surfaces
c, b = req("PATCH", "/me/preferences", tok, body={"accessibility":{"appLanguage":"en"}})
check("patch appLanguage en", c == 200, f"{c} {b}")
c, a_en = req("GET", "/me/adaptive", tok, lang="id")  # stored pref must beat header
check("adaptive language en (stored beats header)", a_en["language"] == "en", a_en["language"])
print(f"  reason EN: {(a_en['recommendedLesson'] or {}).get('reason')!r}")
c, b = req("POST", "/me/vocabulary-reviews/v-tidak-ada", tok, body={"grade":2})
check("error EN after switch", c == 404 and "not found" in b.get("error",{}).get("message","").lower(), f"{c} {b}")
c, prefs = req("GET", "/me/preferences", tok)
c2, me = req("GET", "/me", tok)
check("pref surfaces synced en", prefs.get("accessibility",{}).get("appLanguage") == "en" and me.get("locale","").startswith("en"), f"{prefs} locale={me.get('locale')}")
# back to ID via uiLanguage surface
c, b = req("PATCH", "/me", tok, body={"uiLanguage":"id"})
check("patch uiLanguage id", c == 200, f"{c} {b}")
c, a_id = req("GET", "/me/adaptive", tok, lang="en")
check("adaptive language id again", a_id["language"] == "id", a_id["language"])
c, prefs = req("GET", "/me/preferences", tok)
check("appLanguage synced back id", prefs.get("accessibility",{}).get("appLanguage") == "id", str(prefs))

# 10. Auth failures
c, b = req("GET", "/me/adaptive", token="token-ngawur")
check("invalid token 401", c == 401, f"{c} {b}")
c, b = req("GET", "/me/adaptive")
check("no token 401", c == 401, f"{c} {b}")
c, b = req("POST", f"/me/vocabulary-reviews/{w1}", token="token-ngawur", body={"grade":2})
check("review invalid token 401", c == 401, f"{c} {b}")

# 11. Unsave removes schedule
c, b = req("DELETE", f"/me/saved-vocabulary/{w2}", tok)
c, a3 = req("GET", "/me/adaptive", tok)
check("unsave shrinks deck", a3["reviewDeck"]["total"] == 1, str(a3["reviewDeck"]))

print(f"\n{'ALL PASS' if not fails else 'FAILURES: '+str(fails)}")
sys.exit(1 if fails else 0)
