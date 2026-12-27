/* Pendapatan overview admin (S6): revenue*Minor dari payment_orders
   harus sampai ke model KPI, bukan hilang di pemetaan. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { toOverviewModel } from "../src/features/overview/overviewModel.ts";

test("revenue 7d/hari ini terbaca dari totals overview", () => {
  const model = toOverviewModel({
    totals: {
      totalUsers: 10, premiumUsers: 2,
      revenueTodayMinor: 49000, revenue7dMinor: 147000,
      revenueTotalMinor: 196000, revenueCurrency: "IDR",
    },
    daily: [],
    recentUsers: [],
  });
  assert.equal(model.revenueTodayMinor, 49000);
  assert.equal(model.revenue7Minor, 147000);
  assert.equal(model.premiumUsers, 2);
});

test("overview lama tanpa revenue tidak mengarang angka", () => {
  const model = toOverviewModel({ totals: { totalUsers: 1 }, daily: [], recentUsers: [] });
  assert.equal(model.revenue7Minor, undefined);
  assert.equal(model.revenueTodayMinor, undefined);
});

test("trialUsers terbaca dari totals, terpisah dari Premium berbayar", () => {
  const model = toOverviewModel({
    totals: { totalUsers: 10, premiumUsers: 2, trialUsers: 3 },
    daily: [],
    recentUsers: [],
  });
  assert.equal(model.trialUsers, 3);
  assert.equal(model.premiumUsers, 2);
  const lama = toOverviewModel({ totals: { totalUsers: 1 }, daily: [], recentUsers: [] });
  assert.equal(lama.trialUsers, undefined);
});
