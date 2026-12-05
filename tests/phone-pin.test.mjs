import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { normalizePhone, normalizePin, phoneEnabled } from "../src/lib/auth/phone.mjs";

test("phone sign-in is off unless PHONE_PIN=1", () => {
  assert.equal(phoneEnabled({}), false);
  assert.equal(phoneEnabled({ PHONE_PIN: "true" }), false);
  assert.equal(phoneEnabled({ PHONE_PIN: "1" }), true);
});

test("numbers become E.164, and junk is refused", () => {
  assert.equal(normalizePhone("512 555 0123"), "+15125550123");
  assert.equal(normalizePhone("(512) 555-0123"), "+15125550123");
  assert.equal(normalizePhone("1-512-555-0123"), "+15125550123");
  assert.equal(normalizePhone("+44 20 7946 0958"), "+442079460958");
  for (const bad of ["", "555", "512 555 012", "+1", "abc", null, undefined, "+1234567890123456"]) {
    assert.equal(normalizePhone(bad), null, String(bad));
  }
});

test("the PIN is exactly six digits", () => {
  assert.equal(normalizePin("123456"), "123456");
  assert.equal(normalizePin("123 456"), "123456");
  for (const bad of ["12345", "1234567", "12345a", "", null]) assert.equal(normalizePin(bad), null, String(bad));
});

test("the phone actions refuse unless enabled, and route through the MFA gate", () => {
  const src = readFileSync(new URL("../src/app/login/phone-actions.ts", import.meta.url), "utf8");
  assert.equal((src.match(/phoneEnabled\(process\.env\)/g) ?? []).length, 2);
  assert.match(src, /challengeRequired\(await mfaSessionState/);
  assert.match(src, /safeNext\(/);
  assert.doesNotMatch(src, /createAdminClient/);
});

test("adding a phone needs a signed-in user, the flag, and the phone_change PIN check", () => {
  const src = readFileSync(new URL("../src/app/portal/settings/phone-actions.ts", import.meta.url), "utf8");
  assert.equal((src.match(/phoneEnabled\(process\.env\)/g) ?? []).length, 2);
  assert.match(src, /auth\.getUser\(\)/);
  assert.match(src, /type: "phone_change"/);
  assert.doesNotMatch(src, /createAdminClient/);
});
