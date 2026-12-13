import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { isPublished, RELEASE_CATALOG } from "@/lib/releases/catalog";

const page = readFileSync("src/app/portal/releases/page.tsx", "utf8");

test("no artifact exists without a recorded approval for this catalog version", () => {
  const artifacts = RELEASE_CATALOG.products.flatMap((p) => p.platforms.flatMap((pl) => pl.artifacts));
  if (artifacts.length > 0) {
    assert.ok(isPublished(RELEASE_CATALOG), "artifacts listed but the catalog is not approved");
  }
  for (const a of artifacts) {
    assert.match(a.url, /^https:\/\//);
    assert.match(a.sha256, /^[0-9a-f]{64}$/);
  }
});

test("an approval for another catalog version does not publish this one", () => {
  const stale = { ...RELEASE_CATALOG, approval: { ref: "x", approvedBy: "x", approvedAt: "x", catalogVersion: "0.0.0" } };
  assert.equal(isPublished(stale), false);
  assert.equal(isPublished({ ...RELEASE_CATALOG, approval: null }), false);
});

test("the compatibility record pins a commit for every repository it reconciles", () => {
  for (const sha of Object.values(RELEASE_CATALOG.compatibility.pins)) {
    assert.match(sha, /^[0-9a-f]{7,40}$/);
  }
});

test("the page is informational: no form, button, tracking, or readiness claim", () => {
  assert.doesNotMatch(page, /<form|<button|onClick|fetch\(|analytics/i);
  assert.doesNotMatch(page, /release-ready|production-ready|now available/i);
  assert.match(page, /Installing one\s+never signs you into the other/);
});

test("the catalog adds no download link beyond what the approval allows", () => {
  const messaging = readFileSync("src/app/portal/messaging/page.tsx", "utf8");
  assert.doesNotMatch(messaging, /https:\/\/[^"\n]*locuto/i);
});
