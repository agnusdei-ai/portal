import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

import { NextRequest } from "next/server";

import { loadModule } from "./helpers.mjs";

// A stand-in Supabase: it answers the one call the middleware makes for a
// signed-in visitor. Requests with no session cookie never reach it.
const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated" };
const fake = createServer((req, res) => {
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(req.url?.startsWith("/auth/v1/user") ? user : {}));
});
await new Promise((resolve) => fake.listen(0, "127.0.0.1", resolve));
after(() => fake.close());

process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${fake.address().port}`;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";

const { middleware, config } = await loadModule(new URL("../src/middleware.ts", import.meta.url));

const nonceOf = (csp) => /'nonce-([^']+)'/.exec(csp)?.[1];
const request = (path, cookies = "") =>
  new NextRequest(`http://localhost${path}`, { headers: cookies ? { cookie: cookies } : {} });

// supabase-ssr reads the session from a cookie named after the URL's first host label.
const session = Buffer.from(
  JSON.stringify({
    access_token: "a.b.c",
    refresh_token: "r",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user,
  }),
).toString("base64url");
const signedIn = (extra = "") => `sb-127-auth-token=base64-${session}${extra}`;

test("a page request forwards the nonce to Next and gets the CSP with the same nonce", async () => {
  const res = await middleware(request("/docs"));
  const csp = res.headers.get("content-security-policy");
  assert.ok(nonceOf(csp));
  // Next stamps its scripts from the CSP on the forwarded request.
  assert.equal(res.headers.get("x-middleware-request-content-security-policy"), csp);
});

test("every request gets a fresh nonce", async () => {
  const [a, b] = [await middleware(request("/docs")), await middleware(request("/docs"))];
  assert.notEqual(nonceOf(a.headers.get("content-security-policy")), nonceOf(b.headers.get("content-security-policy")));
});

test("the sign-in redirect carries the CSP", async () => {
  const res = await middleware(request("/portal"));
  assert.equal(res.status, 307);
  assert.equal(new URL(res.headers.get("location")).pathname, "/login");
  assert.ok(nonceOf(res.headers.get("content-security-policy")));
});

test("the idle sign-out redirect carries the CSP", async () => {
  const stale = `; adx_seen=${Date.now() - 31 * 60 * 1000}`;
  const res = await middleware(request("/portal", signedIn(stale)));
  assert.equal(res.status, 307);
  assert.equal(new URL(res.headers.get("location")).pathname, "/auth/idle");
  assert.ok(nonceOf(res.headers.get("content-security-policy")));
});

test("the 429 throttle response carries the CSP", async () => {
  let last;
  for (let i = 0; i < 21; i++) last = await middleware(request("/api/search?q=x"));
  assert.equal(last.status, 429);
  assert.ok(nonceOf(last.headers.get("content-security-policy")));
});

test("the matcher skips /health and static assets but not pages", () => {
  const re = new RegExp(`^${config.matcher[0]}$`);
  for (const path of ["/health", "/_next/static/a.js", "/favicon.ico", "/logo.png"]) {
    assert.equal(re.test(path), false, path);
  }
  for (const path of ["/", "/docs", "/healthy", "/portal/inbox"]) {
    assert.equal(re.test(path), true, path);
  }
});
