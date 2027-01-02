/* Tes model murni analitik admin (docs/bmad/63, 66): konversi funnel
   dengan denominator jujur, retensi suppressed, normalisasi daily,
   event/push aggregates, dan label/status provider push.
   Jalankan: npm test (node --test, type-stripping Node >= 22.6). */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  eventRows,
  funnelStages,
  isAnalyticsEmpty,
  normalizeDaily,
  pctText,
  pushKindRows,
  pushStatusRows,
  ratio,
  registrationSourceRows,
  retentionDisplay,
} from "../src/domain/analytics.ts";
import { capLabel, providerLabel, providerStatus } from "../src/domain/providers.ts";
import type { AnalyticsResponse, Provider } from "../src/domain/types.ts";

function sample(over: Partial<AnalyticsResponse> = {}): AnalyticsResponse {
  return {
    generatedAt: "2026-12-26T03:00:00Z",
    days: 30,
    funnel: {
      registered: 200, onboardingCompleted: 150, lessonCompleted: 90,
      voiceCompleted: 60, premiumPaid: 20, premiumActive: 18,
    },
    retention: {
      d1: { eligible: 180, retained: 72, rate: 0.4, suppressed: false },
      d7: { eligible: 120, retained: 30, rate: null, suppressed: false },
      d30: { eligible: 4, retained: 1, rate: 0.25, suppressed: true },
    },
    events: [
      { eventName: "lesson_completed", count: 300, users: 90 },
      { eventName: "app_opened", count: 900, users: 190 },
      { eventName: "paywall_viewed", count: 100, users: 55 },
    ],
    daily: [
      { date: "2026-12-25", registered: 8, activeUsers: 40, lessonCompleted: 22, voiceCompleted: 11, premiumPaid: 1 },
      { date: "2026-12-24", registered: 6, activeUsers: 35, lessonCompleted: 18, voiceCompleted: 9, premiumPaid: 0 },
    ],
    push: {
      devices: 140, activeDevices: 121,
      deliveriesByStatus: { sent: 500, skipped: 40, failed: 12, weird_status: 3 },
      byKind: { daily_reminder: 420, streak_at_risk: 80, review_due: 55 },
    },
    ...over,
  };
}

test("ratio: denominator nol/tidak valid = null, bukan NaN/Infinity", () => {
  assert.equal(ratio(5, 0), null);
  assert.equal(ratio(0, 0), null);
  assert.equal(ratio(5, Number.NaN), null);
  assert.equal(ratio(1, 4), 0.25);
  assert.equal(ratio(-3, 10), 0);
});

test("pctText: null jadi —, format id-ID satu desimal seperlunya", () => {
  assert.equal(pctText(null), "—");
  assert.equal(pctText(undefined), "—");
  assert.equal(pctText(0), "0%");
  assert.equal(pctText(0.425), "42,5%");
  assert.equal(pctText(1.5), "150%");
});

test("funnel: konversi antar tahap + dari terdaftar, bar relatif terbesar", () => {
  const stages = funnelStages(sample().funnel);
  assert.deepEqual(stages.map((s) => s.count), [200, 150, 90, 60, 20, 18]);
  assert.equal(stages[0]?.fromPrev, null);
  assert.equal(stages[0]?.ofRegistered, 1);
  assert.equal(stages[1]?.fromPrev, 0.75);
  assert.equal(stages[2]?.ofRegistered, 0.45);
  assert.equal(stages[5]?.fromPrev, 0.9);
  assert.equal(stages[0]?.barPct, 100);
  assert.equal(stages[5]?.barPct, 9);
});

test("funnel nol semua: tidak ada persen karangan, bar 0", () => {
  const stages = funnelStages({
    registered: 0, onboardingCompleted: 0, lessonCompleted: 0,
    voiceCompleted: 0, premiumPaid: 0, premiumActive: 0,
  });
  for (const s of stages) {
    assert.equal(s.ofRegistered, null);
    assert.equal(s.barPct, 0);
  }
  assert.equal(stages[1]?.fromPrev, null);
});

test("funnel historis: tahap lanjut > awal tampil apa adanya, bar di-clamp", () => {
  const stages = funnelStages({
    registered: 10, onboardingCompleted: 8, lessonCompleted: 25,
    voiceCompleted: 5, premiumPaid: 0, premiumActive: 3,
  });
  assert.equal(stages[2]?.fromPrev, 25 / 8);
  assert.equal(stages[2]?.barPct, 100);
  /* premiumPaid 0 -> premiumActive tidak punya denominator. */
  assert.equal(stages[5]?.fromPrev, null);
  assert.equal(stages[5]?.ofRegistered, 0.3);
});

test("funnel nilai rusak dinormalisasi, bukan NaN", () => {
  const stages = funnelStages({
    registered: Number.NaN, onboardingCompleted: -4, lessonCompleted: 3,
    voiceCompleted: 0, premiumPaid: 0, premiumActive: 0,
  } as AnalyticsResponse["funnel"]);
  assert.deepEqual(stages.map((s) => s.count), [0, 0, 3, 0, 0, 0]);
  assert.equal(stages[2]?.ofRegistered, null);
});

test("retensi: ok memakai rate server, absen dihitung dari eligible", () => {
  const [d1, d7] = retentionDisplay(sample().retention);
  assert.equal(d1?.state, "ok");
  assert.equal(d1?.rate, 0.4);
  assert.equal(d7?.state, "ok");
  assert.equal(d7?.rate, 0.25);
});

test("retensi suppressed: rate tidak pernah diteruskan walau server mengirim", () => {
  const d30 = retentionDisplay(sample().retention)[2];
  assert.equal(d30?.state, "suppressed");
  assert.equal(d30?.rate, null);
  assert.equal(d30?.eligible, 4);
});

test("retensi eligible 0 = empty, bukan 0%", () => {
  const [d1] = retentionDisplay({
    d1: { eligible: 0, retained: 0, rate: 0, suppressed: false },
    d7: { eligible: 0, retained: 0, suppressed: false },
    d30: { eligible: 0, retained: 0, suppressed: false },
  });
  assert.equal(d1?.state, "empty");
  assert.equal(d1?.rate, null);
});

test("event rows: urut desc, share dari total, nol aman", () => {
  const rows = eventRows(sample().events);
  assert.deepEqual(rows.map((r) => r.eventName),
    ["app_opened", "lesson_completed", "paywall_viewed"]);
  assert.equal(rows[0]?.share, 900 / 1300);
  assert.equal(rows[0]?.barPct, 100);
  assert.deepEqual(eventRows([]), []);
  assert.deepEqual(eventRows(undefined), []);
  const zeros = eventRows([{ eventName: "x", count: 0, users: 0 }]);
  assert.equal(zeros[0]?.share, null);
  assert.equal(zeros[0]?.barPct, 0);
});

test("daily: urut naik, duplikat digabung, tanggal rusak dibuang, gap tidak dikarang", () => {
  const model = normalizeDaily([
    { date: "2026-12-26", registered: 2, activeUsers: 10, lessonCompleted: 3, voiceCompleted: 1, premiumPaid: 0 },
    { date: "2026-12-24", registered: 6, activeUsers: 35, lessonCompleted: 18, voiceCompleted: 9, premiumPaid: 0 },
    { date: "2026-12-24", registered: 1, activeUsers: 2, lessonCompleted: 0, voiceCompleted: 0, premiumPaid: 1 },
    { date: "bukan-tanggal", registered: 99, activeUsers: 99, lessonCompleted: 99, voiceCompleted: 99, premiumPaid: 99 },
    { date: "2026-12-25", registered: -5, activeUsers: Number.NaN, lessonCompleted: 4, voiceCompleted: 0, premiumPaid: 0 },
  ]);
  assert.deepEqual(model.rows.map((r) => r.date),
    ["2026-12-24", "2026-12-25", "2026-12-26"]);
  assert.equal(model.rows[0]?.registered, 7);
  assert.equal(model.rows[0]?.premiumPaid, 1);
  assert.equal(model.rows[1]?.registered, 0);
  assert.equal(model.rows[1]?.activeUsers, 0);
  assert.equal(model.totals.activeUsers, 47);
  assert.equal(model.max.activeUsers, 37);
  assert.equal(model.allZero, false);
});

test("daily kosong / semua nol = allZero", () => {
  assert.equal(normalizeDaily([]).allZero, true);
  assert.equal(normalizeDaily(undefined).allZero, true);
  assert.equal(normalizeDaily([
    { date: "2026-12-26", registered: 0, activeUsers: 0, lessonCompleted: 0, voiceCompleted: 0, premiumPaid: 0 },
  ]).allZero, true);
});

test("push rows: label dikenal diterjemahkan, tak dikenal apa adanya, share jujur", () => {
  const rows = pushStatusRows(sample().push.deliveriesByStatus);
  assert.deepEqual(rows.map((r) => r.key), ["sent", "skipped", "failed", "weird_status"]);
  assert.equal(rows[0]?.label, "Terkirim ke penyedia");
  assert.equal(rows[3]?.label, "weird_status");
  assert.equal(rows[0]?.share, 500 / 555);
  const kinds = pushKindRows(sample().push.byKind);
  assert.equal(kinds[0]?.label, "Pengingat harian");
  assert.deepEqual(pushStatusRows({}), []);
  assert.deepEqual(pushKindRows(undefined), []);
  assert.equal(pushStatusRows({ sent: 0 })[0]?.share, null);
});

test("isAnalyticsEmpty: sampel nyata false, semua nol true", () => {
  assert.equal(isAnalyticsEmpty(sample()), false);
  assert.equal(isAnalyticsEmpty(null), true);
  assert.equal(isAnalyticsEmpty(sample({
    funnel: {
      registered: 0, onboardingCompleted: 0, lessonCompleted: 0,
      voiceCompleted: 0, premiumPaid: 0, premiumActive: 0,
    },
    events: [],
    daily: [
      { date: "2026-12-26", registered: 0, activeUsers: 0, lessonCompleted: 0, voiceCompleted: 0, premiumPaid: 0 },
    ],
    push: { devices: 0, activeDevices: 0, deliveriesByStatus: {}, byKind: {} },
  })), true);
  /* Push saja yang hidup = tidak kosong. */
  assert.equal(isAnalyticsEmpty(sample({
    funnel: {
      registered: 0, onboardingCompleted: 0, lessonCompleted: 0,
      voiceCompleted: 0, premiumPaid: 0, premiumActive: 0,
    },
    events: [], daily: [],
  })), false);
});

test("label provider push + status jujur", () => {
  assert.equal(capLabel("push_notifications"), "Notifikasi push");
  assert.equal(providerLabel("expo_push"), "Expo Push");
  assert.equal(providerLabel("fcm"), "Firebase Cloud Messaging (FCM)");

  const base: Provider = { providerKey: "expo_push", priority: 1, enabled: true };
  assert.deepEqual(
    providerStatus("push_notifications", { ...base, enabled: false, ready: true }),
    { text: "Nonaktif / kill switch", cls: "bad" },
  );
  assert.deepEqual(
    providerStatus("push_notifications", { ...base, ready: true, adapterRegistered: true, apiKeyConfigured: true }),
    { text: "Siap", cls: "ok" },
  );
  assert.deepEqual(
    providerStatus("push_notifications", { ...base, ready: false, adapterRegistered: false, apiKeyConfigured: true }),
    { text: "Adapter belum dibangun", cls: "warn" },
  );
  assert.deepEqual(
    providerStatus("push_notifications", { ...base, ready: false, adapterRegistered: true, apiKeyConfigured: false }),
    { text: "Kredensial belum diatur", cls: "warn" },
  );
  /* Capability lain tidak berubah labelnya. */
  assert.deepEqual(
    providerStatus("tts", { ...base, ready: false, adapterRegistered: true, apiKeyConfigured: false }),
    { text: "API key belum diatur", cls: "warn" },
  );
});

test("pendaftaran per source UTM: label jujur + share dari total (doc 84)", () => {
  const rows = registrationSourceRows([
    { source: "", medium: "", campaign: "", registrations: 3 },
    { source: "threads", medium: "social", campaign: "launch", registrations: 1 },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.label, "Langsung / tanpa UTM");
  assert.equal(rows[0]?.count, 3);
  assert.equal(rows[0]?.share, 0.75);
  assert.equal(rows[1]?.label, "threads / social / launch");
  assert.equal(rows[1]?.share, 0.25);
  assert.deepEqual(registrationSourceRows(undefined), []);
  assert.deepEqual(registrationSourceRows([]), []);
});
