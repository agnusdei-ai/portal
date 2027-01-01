import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Each prefetch of /login counts against the 10-per-minute auth bucket in middleware,
// so ordinary page views locked anonymous visitors out of sign-in.
test("the anonymous Sign in link does not prefetch /login", () => {
  const src = readFileSync("src/components/site-header.tsx", "utf8");
  const link = src.match(/<Link[^>]*href="\/login"[^>]*>/);
  assert.ok(link, "Sign in link not found");
  assert.match(link[0], /prefetch=\{false\}/);
});
