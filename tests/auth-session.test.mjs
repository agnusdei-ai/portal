import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server.js";

import { dbHarness } from "./helpers.mjs";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
const { middleware } = await import("../src/middleware.ts");
const { GET: callback } = await import("../src/app/auth/callback/route.ts");

test("anonymous protected requests return to login with their destination", async () => {
  const response = await middleware(new NextRequest("https://portal.example/portal/settings?tab=security"));
  const target = new URL(response.headers.get("location"));
  assert.equal(target.pathname, "/login");
  assert.equal(target.searchParams.get("next"), "/portal/settings?tab=security");
});

test("canceled callbacks return safely to login", async () => {
  for (const next of ["/portal/settings", "/\\evil.example"]) {
    const url = new URL("https://portal.example/auth/callback");
    url.searchParams.set("error", "access_denied");
    url.searchParams.set("next", next);
    const response = await callback(new NextRequest(url));
    const target = new URL(response.headers.get("location"));
    assert.equal(target.origin, url.origin);
    assert.equal(target.pathname, "/login");
    assert.equal(target.searchParams.get("error"), "sign_in");
    assert.equal(target.searchParams.get("next"), next === "/portal/settings" ? next : "/portal");
  }
});

test("mock Supabase session reaches idle sign-out without a redirect loop", async () => {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const id = "11111111-1111-1111-1111-111111111111";
  const token = `${encode({ alg: "none" })}.${encode({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600 })}.signature`;
  const session = { access_token: token, refresh_token: "mock-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user: { id } };
  const cookie = `sb-example-auth-token=base64-${encode(session)}; adx_seen=${Date.now() - 31 * 60 * 1000}`;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ id, aud: "authenticated", app_metadata: {}, user_metadata: {} });
  try {
    const response = await middleware(new NextRequest("https://portal.example/portal", { headers: { cookie } }));
    assert.equal(new URL(response.headers.get("location")).pathname, "/auth/idle");
    const idle = await middleware(new NextRequest("https://portal.example/auth/idle", { headers: { cookie } }));
    assert.equal(idle.headers.get("location"), null);
    assert.equal(idle.cookies.get("adx_seen"), undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("mock Supabase refresh cookies survive a redirect and failed refresh requires login", async () => {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const id = "11111111-1111-1111-1111-111111111111";
  const token = (exp) => `${encode({ alg: "none" })}.${encode({ sub: id, exp })}.signature`;
  const now = Math.floor(Date.now() / 1000);
  const session = { access_token: token(now - 60), refresh_token: "mock-refresh", expires_at: now - 60, token_type: "bearer", user: { id } };
  const cookie = `sb-example-auth-token=base64-${encode(session)}; adx_seen=${Date.now() - 31 * 60 * 1000}`;
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (input) => String(input).includes("/token?")
      ? Response.json({ ...session, access_token: token(now + 3600), refresh_token: "mock-refreshed", expires_in: 3600, expires_at: now + 3600 })
      : Response.json({ id, aud: "authenticated", app_metadata: {}, user_metadata: {} });
    const refreshed = await middleware(new NextRequest("https://portal.example/portal", { headers: { cookie } }));
    assert.equal(new URL(refreshed.headers.get("location")).pathname, "/auth/idle");
    assert.ok(refreshed.cookies.get("sb-example-auth-token"));

    globalThis.fetch = async () => Response.json({ error: "invalid_grant", error_description: "expired" }, { status: 400 });
    const expired = await middleware(new NextRequest("https://portal.example/portal", { headers: { cookie } }));
    assert.equal(new URL(expired.headers.get("location")).pathname, "/login");
    assert.ok(expired.cookies.get("sb-example-auth-token"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

const db = dbHarness("auth_identity_test");
test("account access follows the authenticated user ID, not an email or provider claim", {
  skip: db.ready() ? false : "no local postgres; set TEST_DATABASE_URL",
}, (t) => {
  db.bootstrap();
  t.after(() => db.admin("drop database if exists auth_identity_test with (force)"));
  const owner = "11111111-1111-1111-1111-111111111111";
  const other = "22222222-2222-2222-2222-222222222222";
  db.psql(`insert into auth.users (id, email) values ('${owner}', 'owner@example.test'), ('${other}', 'other@example.test');
    insert into public.accounts (owner_user_id) values ('${owner}');`);
  const count = (sub, provider) => db.psql(`set role authenticated;
    set request.jwt.claims = '${JSON.stringify({ sub, email: "owner@example.test", app_metadata: { provider } })}';
    select count(*) from public.accounts;`).trim().split("\n").pop();
  assert.equal(count(owner, "google"), "1");
  assert.equal(count(owner, "email"), "1");
  assert.equal(count(other, "google"), "0");
  assert.equal(count(other, "email"), "0");
  assert.equal(db.asUser(other, `update public.accounts set owner_user_id = '${other}' where owner_user_id = '${owner}' returning id;`), "UPDATE 0");
  assert.equal(count(owner, "email"), "1");
});
