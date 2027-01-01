import test from "node:test";
import assert from "node:assert/strict";

import { loadModule } from "./helpers.mjs";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.example/rest";
process.env.NEXT_PUBLIC_SOCURE_DOCV_SDK_URL = "https://sdk.socure.example/docv.js";

const { contentSecurityPolicy } = await loadModule(new URL("../src/lib/security/headers.ts", import.meta.url));
const { default: config } = await loadModule(new URL("../next.config.ts", import.meta.url));
const health = await loadModule(new URL("../src/app/health/route.ts", import.meta.url));

const directive = (csp, name) =>
  csp.split("; ").find((d) => d.startsWith(`${name} `) || d === name) ?? "";

test("every route gets the static security headers", async () => {
  const [rule] = await config.headers();
  const headers = Object.fromEntries(rule.headers.map((h) => [h.key, h.value]));
  assert.equal(rule.source, "/:path*");
  assert.match(headers["Strict-Transport-Security"], /max-age=\d{7,}/);
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.equal(headers["X-Frame-Options"], "DENY");
  assert.ok(headers["Referrer-Policy"]);
  assert.match(headers["Permissions-Policy"], /microphone=\(\)/);
  assert.equal(headers["Cross-Origin-Opener-Policy"], "same-origin");
  assert.equal(config.poweredByHeader, false);
});

test("production CSP has no unsafe-inline or unsafe-eval for scripts and only nonce plus configured origins", () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const csp = contentSecurityPolicy("abc123");
    const script = directive(csp, "script-src");
    assert.doesNotMatch(script, /unsafe-inline|unsafe-eval/);
    assert.match(script, /'nonce-abc123'/);
    assert.match(script, /https:\/\/sdk\.socure\.example/);
    assert.equal(directive(csp, "default-src"), "default-src 'self'");
    assert.equal(directive(csp, "object-src"), "object-src 'none'");
    assert.equal(directive(csp, "frame-ancestors"), "frame-ancestors 'none'");
    assert.equal(directive(csp, "base-uri"), "base-uri 'self'");
    assert.equal(directive(csp, "form-action"), "form-action 'self'");
    const connect = directive(csp, "connect-src");
    assert.match(connect, /https:\/\/project\.supabase\.example/);
    assert.match(connect, /wss:\/\/project\.supabase\.example/);
    assert.doesNotMatch(csp, /\*/);
    assert.match(csp, /upgrade-insecure-requests/);
  } finally {
    process.env.NODE_ENV = previous;
  }
});

test("/health reports liveness and build id and nothing else", async () => {
  process.env.BUILD_ID = "abc1234";
  const res = health.GET();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: "ok", build: "abc1234" });
  assert.equal(res.headers.get("cache-control"), "no-store");
});
