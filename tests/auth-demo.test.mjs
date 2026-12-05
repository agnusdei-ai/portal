import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEMO_ACCOUNTS,
  demoAccount,
  demoEnabled,
  enabledProviders,
} from "../src/lib/auth/demo.mjs";

test("demo sign-in is off unless DEMO_MODE is exactly 1", () => {
  for (const v of [undefined, "", "0", "true", "yes"]) {
    assert.equal(demoEnabled({ DEMO_MODE: v }), false);
    assert.equal(demoAccount("parent", { DEMO_MODE: v }), null);
  }
  assert.equal(demoAccount("parent", { DEMO_MODE: "1" }).key, "parent");
});

test("only the seeded synthetic accounts are reachable", () => {
  const on = { DEMO_MODE: "1" };
  assert.equal(demoAccount("admin", on), null);
  assert.equal(demoAccount("demo-parent@example.invalid", on), null);
  for (const a of DEMO_ACCOUNTS) assert.match(a.email, /@example\.invalid$/);
  const seed = readFileSync("supabase/demo-seed.sql", "utf8");
  for (const a of DEMO_ACCOUNTS) assert.ok(seed.includes(a.email), a.email);
});

test("provider list: unset is all, otherwise explicit", () => {
  assert.deepEqual(enabledProviders({}), ["google", "azure", "github"]);
  assert.deepEqual(enabledProviders({ AUTH_PROVIDERS: "none" }), []);
  assert.deepEqual(enabledProviders({ AUTH_PROVIDERS: "" }), []);
  assert.deepEqual(enabledProviders({ AUTH_PROVIDERS: "github, bogus" }), ["github"]);
});

test("the demo action is gated and uses no client-supplied email", () => {
  const src = readFileSync("src/app/login/demo-actions.ts", "utf8");
  assert.match(src, /demoAccount\(/);
  assert.doesNotMatch(src, /formData\.get\("email"\)/);
});
