/* Alert overview admin (docs/bmad/78): diteruskan dari server,
   critical dulu, entri rusak dibuang, overview lama = kosong. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeAlerts, toOverviewModel } from "../src/features/overview/overviewModel.ts";

test("alerts terbaca dari overview, critical diurutkan dulu", () => {
  const model = toOverviewModel({
    totals: { totalUsers: 1 },
    daily: [],
    recentUsers: [],
    alerts: [
      { code: "provider_budget_warning", severity: "warning", message: "Budget 85%", count: 1, window: "hari ini", targetPage: "providers" },
      { code: "auth_token_reuse", severity: "critical", message: "Token reuse", count: 1, window: "24 jam", targetPage: "audit" },
    ],
  });
  assert.equal(model.alerts.length, 2);
  assert.equal(model.alerts[0]!.code, "auth_token_reuse");
  assert.equal(model.alerts[1]!.severity, "warning");
});

test("overview lama tanpa alerts tidak mengarang banner", () => {
  const model = toOverviewModel({ totals: { totalUsers: 1 }, daily: [], recentUsers: [] });
  assert.deepEqual(model.alerts, []);
});

test("entri alert rusak dibuang", () => {
  const alerts = normalizeAlerts([
    { code: "x", severity: "parah", message: "?" },
    null,
    "bukan objek",
    { code: "ok", severity: "warning", message: "Halo", count: 2, window: "1 jam", targetPage: "audit" },
  ]);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]!.code, "ok");
});
