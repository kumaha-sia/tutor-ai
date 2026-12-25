/* Tes resolusi API base admin (doc 41 Tahap 0).
   Jalankan: npm test  (node --test, type-stripping bawaan Node >= 22.6). */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isAllowedOverrideTarget,
  normalizeApiBase,
  resolveApiBase,
} from "../src/infrastructure/api/apiBase.ts";

test("produksi mengabaikan ?api= ke server asing", () => {
  const r = resolveApiBase({
    overrideAllowed: false,
    fromQuery: "https://evil.example.com",
    stored: null,
  });
  assert.deepEqual(r, { base: "", store: null, clearStored: false });
});

test("produksi membuang override sessionStorage lama", () => {
  const r = resolveApiBase({
    overrideAllowed: false,
    fromQuery: null,
    stored: "https://evil.example.com",
  });
  assert.deepEqual(r, { base: "", store: null, clearStored: true });
});

test("produksi juga mengabaikan ?api= localhost (same-origin selalu)", () => {
  const r = resolveApiBase({
    overrideAllowed: false,
    fromQuery: "http://localhost:8080",
    stored: "http://localhost:8080",
  });
  assert.equal(r.base, "");
  assert.equal(r.clearStored, true);
});

test("dev menerima ?api= localhost dan menyimpannya", () => {
  const r = resolveApiBase({
    overrideAllowed: true,
    fromQuery: "http://localhost:8080/",
    stored: null,
  });
  assert.deepEqual(r, { base: "http://localhost:8080", store: "http://localhost:8080", clearStored: false });
});

test("dev menolak ?api= non-localhost, jatuh ke tersimpan yang sah", () => {
  const r = resolveApiBase({
    overrideAllowed: true,
    fromQuery: "https://evil.example.com",
    stored: "http://127.0.0.1:9000",
  });
  assert.equal(r.base, "http://127.0.0.1:9000");
  assert.equal(r.store, null);
});

test("dev membuang tersimpan non-localhost", () => {
  const r = resolveApiBase({
    overrideAllowed: true,
    fromQuery: null,
    stored: "https://evil.example.com",
  });
  assert.deepEqual(r, { base: "", store: null, clearStored: true });
});

test("normalize menolak skema non-http dan kredensial tertanam", () => {
  assert.equal(normalizeApiBase("javascript:alert(1)"), null);
  assert.equal(normalizeApiBase("http://user:pass@localhost:8080"), null);
  assert.equal(normalizeApiBase("http://localhost:8080/?x=1"), null);
  assert.equal(normalizeApiBase(""), "");
  assert.equal(normalizeApiBase("http://[::1]:8080/"), "http://[::1]:8080");
});

test("target override: kosong/localhost saja", () => {
  assert.equal(isAllowedOverrideTarget(""), true);
  assert.equal(isAllowedOverrideTarget("http://foo.localhost:8080"), true);
  assert.equal(isAllowedOverrideTarget("https://api.lerivo.app"), false);
  assert.equal(isAllowedOverrideTarget("bukan-url"), false);
});
