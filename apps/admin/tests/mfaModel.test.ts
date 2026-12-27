/* Tes model murni MFA admin + pesan errornya: gerbang layar kode,
   format secret/kode pemulihan, pemetaan kode error server ke
   Bahasa Indonesia (termasuk kunci 429 dengan lockedUntil). */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  groupSecret, needsMfaVerification, normalizeMfaCode, recoveryCodesFileText,
} from "../src/domain/mfa.ts";
import { lockedUntilOf, mfaErrorMessage } from "../src/features/security/mfaErrors.ts";

test("layar kode hanya bila MFA aktif dan sesi belum terverifikasi", () => {
  assert.equal(needsMfaVerification(null), false);
  assert.equal(needsMfaVerification({}), false); // backend lama tanpa field
  assert.equal(
    needsMfaVerification({ mfaEnabled: false, mfaRequired: false, mfaSessionVerified: false }),
    false,
  );
  assert.equal(
    needsMfaVerification({ mfaEnabled: true, mfaRequired: true, mfaSessionVerified: false }),
    true,
  );
  assert.equal(
    needsMfaVerification({ mfaEnabled: true, mfaRequired: false, mfaSessionVerified: true }),
    false,
  );
  /* mfaRequired server saja cukup; verified absen saat aktif = belum. */
  assert.equal(needsMfaVerification({ mfaRequired: true }), true);
  assert.equal(needsMfaVerification({ mfaEnabled: true }), true);
});

test("secret dikelompokkan 4-4 untuk ketik manual", () => {
  assert.equal(groupSecret("jbswy3dpeb3w64tmmqqq"), "JBSW Y3DP EB3W 64TM MQQQ");
  assert.equal(groupSecret("JBSW Y3DP"), "JBSW Y3DP");
  assert.equal(groupSecret(""), "");
});

test("kode dinormalisasi tanpa spasi, tanda hubung dipertahankan", () => {
  assert.equal(normalizeMfaCode(" 123 456 "), "123456");
  assert.equal(normalizeMfaCode(" abcd-efgh "), "abcd-efgh");
});

test("file kode pemulihan memuat semua kode dan peringatan sekali pakai", () => {
  const codes = ["AAAA-BBBB-CCCC-DDDD", "EEEE-FFFF-GGGG-HHHH"];
  const text = recoveryCodesFileText(codes, new Date("2026-12-27T03:00:00Z"));
  assert.match(text, /Kode pemulihan MFA Admin LERIVO/);
  assert.match(text, /hanya bisa dipakai sekali/);
  for (const c of codes) assert.ok(text.includes(c));
});

test("pesan error MFA Bahasa Indonesia per kode server", () => {
  assert.match(
    mfaErrorMessage({ status: 401, code: "INVALID_MFA_CODE" }, "verify"),
    /Kode salah atau sudah kedaluwarsa/,
  );
  assert.equal(
    mfaErrorMessage({ status: 401, code: "INVALID_CREDENTIALS" }, "enroll"),
    "Kata sandi salah.",
  );
  assert.match(
    mfaErrorMessage({ status: 409, code: "CONFLICT" }, "enroll"),
    /MFA sudah aktif/,
  );
  assert.match(
    mfaErrorMessage({ status: 422, code: "UNPROCESSABLE" }, "enroll-confirm"),
    /Pendaftaran MFA sudah kedaluwarsa/,
  );
  assert.match(
    mfaErrorMessage({ status: 422, code: "UNPROCESSABLE" }, "verify"),
    /MFA belum aktif/,
  );
  assert.match(
    mfaErrorMessage({ status: 403, code: "MFA_REQUIRED" }, "disable"),
    /belum terverifikasi MFA/,
  );
});

test("429 MFA_LOCKED menampilkan waktu kunci dari details.lockedUntil", () => {
  const err = {
    status: 429,
    code: "MFA_LOCKED",
    details: { lockedUntil: "2026-12-27T03:15:00Z" },
  };
  assert.equal(lockedUntilOf(err), "2026-12-27T03:15:00Z");
  assert.match(mfaErrorMessage(err, "verify"), /terkunci sampai/);
  assert.equal(lockedUntilOf(new Error("lain")), null);
  assert.match(
    mfaErrorMessage({ status: 429, code: "MFA_LOCKED" }, "verify"),
    /terkunci sementara/,
  );
});

test("error tak dikenal diteruskan apa adanya", () => {
  assert.equal(mfaErrorMessage(new Error("server sibuk"), "verify"), "server sibuk");
});
