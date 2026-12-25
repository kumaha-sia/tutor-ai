/* Tes timeout fetch admin (audit 47 M9). Jalankan: npm test. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FetchTimeoutError, withTimeout } from "../src/infrastructure/api/timeout.ts";
import {
  providerFormFrom,
  providerFormSyncDecision,
} from "../src/domain/providers.ts";
import type { Provider } from "../src/domain/types.ts";

test("withTimeout meneruskan hasil yang selesai sebelum batas", async () => {
  assert.equal(await withTimeout(1000, async () => 42), 42);
});

test("withTimeout membatalkan fn yang menggantung dan melempar FetchTimeoutError", async () => {
  await assert.rejects(
    withTimeout(10, (signal) =>
      new Promise<never>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")));
      }),
    ),
    (err: unknown) => err instanceof FetchTimeoutError && err.timeoutMs === 10,
  );
});

test("withTimeout meneruskan error bukan-timeout apa adanya", async () => {
  await assert.rejects(
    withTimeout(1000, async () => { throw new Error("jaringan putus"); }),
    /jaringan putus/,
  );
});

const base: Provider = {
  providerKey: "gemini_live", priority: 1, enabled: true, model: "m1",
  voice: "Kore", costPerMinuteMicroUsd: 13000, dailyBudgetMicroUsd: 5000000,
  onBudgetExceeded: "fallback",
};

test("form provider sinkron ke nilai server bila tidak ada edit lokal", () => {
  const baseline = providerFormFrom(base);
  const server = providerFormFrom({ ...base, model: "m2" });
  assert.equal(
    providerFormSyncDecision({ baseline, current: baseline, server }),
    "sync",
  );
});

test("form provider tidak menimpa edit lokal saat server berubah", () => {
  const baseline = providerFormFrom(base);
  const current = { ...baseline, model: "editanku" };
  const server = providerFormFrom({ ...base, model: "dari-admin-lain" });
  assert.equal(
    providerFormSyncDecision({ baseline, current, server }),
    "keep-dirty-server-changed",
  );
});

test("form provider sinkron sesudah simpan (server = edit lokal)", () => {
  const baseline = providerFormFrom(base);
  const current = { ...baseline, model: "baru" };
  const server = providerFormFrom({ ...base, model: "baru" });
  assert.equal(
    providerFormSyncDecision({ baseline, current, server }),
    "sync",
  );
});
