import { test } from "node:test";
import assert from "node:assert/strict";

import { originAllowed, securityHeaders } from "@/lib/security/headers";
import { readStripped } from "./helpers.mjs";

const ENV = { NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.example/x", NEXT_PUBLIC_SITE_URL: "https://portal.example", ALLOWED_ORIGINS: "https://other.example" };

test("the policy is strict: nonce scripts, no inline or eval, no framing", () => {
  const csp = securityHeaders("abc123", ENV)["content-security-policy"];
  assert.match(csp, /script-src 'self' 'nonce-abc123' 'strict-dynamic';/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /connect-src 'self' https:\/\/project\.supabase\.example /);
  assert.doesNotMatch(csp, /unsafe-/);
});

test("writes are accepted only from allow-listed origins", () => {
  for (const ok of [null, "https://app.internal", "https://portal.example", "https://other.example"]) {
    assert.ok(originAllowed(ok, "app.internal", ENV), String(ok));
  }
  for (const bad of ["https://evil.example", "http://portal.example", "null"]) {
    assert.ok(!originAllowed(bad, "app.internal", ENV), bad);
  }
});

test("middleware applies both, and pages render per request", () => {
  const middleware = readStripped(new URL("../src/middleware.ts", import.meta.url));
  assert.match(middleware, /originAllowed\(/);
  assert.match(middleware, /NEXT_PUBLIC_SUPABASE_URL: process\.env\.NEXT_PUBLIC_SUPABASE_URL/);
  assert.match(middleware, /response\.headers\.set\(name, value\)/);
  assert.match(readStripped(new URL("../src/app/layout.tsx", import.meta.url)), /dynamic = "force-dynamic"/);
});
