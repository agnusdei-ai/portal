import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { isPublished, releaseSetDigest, RELEASE_CATALOG } from "@/lib/releases/catalog";

const page = readFileSync("src/app/portal/releases/page.tsx", "utf8");
const clone = () => structuredClone(RELEASE_CATALOG);

const ARTIFACT = {
  file: "locuto-android.apk",
  url: "https://example.test/locuto-android.apk",
  sha256: "a".repeat(64),
  channel: "independent-build",
  signingIdentityRef: "locuto-android-release-key",
  evidenceRef: "release-evidence/v1/artifact-sha256.txt",
};

/** A fully prepared release set, approved last, as the process requires. */
function approvedSet() {
  const c = clone();
  c.products[1].release = { id: "v1", sourceRevision: "abcdef1" };
  c.products[1].platforms[0].artifacts.push({ ...ARTIFACT });
  c.approval = {
    ref: "approval-1",
    approvedBy: "approver",
    approvedAt: "2026-01-01",
    releaseSetDigest: releaseSetDigest(c),
    ownerAuthorizationRefs: { locuto: "owner-auth-1" },
  };
  return c;
}

test("the shipped catalog lists no artifact and is not published", () => {
  const artifacts = RELEASE_CATALOG.products.flatMap((p) => p.platforms.flatMap((pl) => pl.artifacts));
  assert.equal(artifacts.length, 0);
  assert.equal(isPublished(RELEASE_CATALOG), false);
});

test("an approval over the exact release set publishes it", () => {
  const c = approvedSet();
  assert.equal(isPublished(c), true);
  assert.match(c.products[1].platforms[0].artifacts[0].sha256, /^[0-9a-f]{64}$/);
});

test("changing any approved field invalidates approval even when the catalog version is unchanged", () => {
  const mutations = {
    url: (c) => (c.products[1].platforms[0].artifacts[0].url = "https://example.test/other.apk"),
    digest: (c) => (c.products[1].platforms[0].artifacts[0].sha256 = "b".repeat(64)),
    channel: (c) => (c.products[1].platforms[0].artifacts[0].channel = "play"),
    signingIdentity: (c) => (c.products[1].platforms[0].artifacts[0].signingIdentityRef = "other"),
    evidence: (c) => (c.products[1].platforms[0].artifacts[0].evidenceRef = "other"),
    revision: (c) => (c.products[1].release.sourceRevision = "1234567"),
    releaseId: (c) => (c.products[1].release.id = "v2"),
    platform: (c) => c.products[1].platforms.push({ os: "Fire OS", guidance: "x", artifacts: [] }),
    compatibilityPin: (c) => (c.compatibility.pins.bede = "0000000"),
    connectorClaim: (c) => (c.compatibility.link.interoperabilityEvidenceRef = "claimed"),
    guidance: (c) => (c.products[1].platforms[0].guidance = "changed"),
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    const c = approvedSet();
    mutate(c);
    assert.equal(c.catalogVersion, RELEASE_CATALOG.catalogVersion);
    assert.equal(isPublished(c), false, `${name} change kept the approval valid`);
  }
});

test("approval metadata cannot authorize different artifacts and a missing owner authorization holds publication", () => {
  const c = approvedSet();
  const before = releaseSetDigest(c);
  c.approval.approvedBy = "someone else";
  assert.equal(releaseSetDigest(c), before);
  assert.equal(isPublished(c), true);
  c.approval.ownerAuthorizationRefs = {};
  assert.equal(isPublished(c), false);
});

test("the compatibility record pins a commit for every repository it reconciles", () => {
  for (const sha of Object.values(RELEASE_CATALOG.compatibility.pins)) {
    assert.match(sha, /^[0-9a-f]{7,40}$/);
  }
});

test("the page is informational: no form, button, tracking, readiness claim, or connector availability claim", () => {
  assert.doesNotMatch(page, /<form|<button|onClick|fetch\(|analytics/i);
  assert.doesNotMatch(page, /release-ready|production-ready|now available/i);
  assert.match(page, /not available for real use/);
  assert.match(page, /Installing one\s+never signs you into the other/);
  assert.match(page, /never installed or downloaded/);
  assert.match(page, /only after you sign in/);
  assert.equal(RELEASE_CATALOG.compatibility.link.defaultState, "off");
});

test("the messaging page gains no download link", () => {
  const messaging = readFileSync("src/app/portal/messaging/page.tsx", "utf8");
  assert.doesNotMatch(messaging, /https:\/\/[^"\n]*locuto/i);
});
