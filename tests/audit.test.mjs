import { test } from "node:test";
import assert from "node:assert/strict";
import { validateAudit } from "../tools/audit.mjs";

const id = "GHSA-abcd-efgh-1234";
const entry = { id, package: "example", fix_version: null, reason: "No compatible fix", added: "2026-10-10" };
const direct = { via: [{ name: "example", url: `https://github.com/advisories/${id}`, severity: "critical" }] };
const report = (vulnerabilities) => ({
  auditReportVersion: 2,
  vulnerabilities,
  metadata: { vulnerabilities: { total: Object.keys(vulnerabilities).length } },
});

test("validates and identifies advisory exceptions, including dependent findings", () => {
  const findings = report({ example: direct, parent: { via: ["example"] } });
  assert.deepEqual(validateAudit({ npm: [entry] }, findings, 1), [`Recorded exception: ${id} (example, critical)`]);
  assert.deepEqual(validateAudit({ npm: [] }, findings, 1), [`Unlisted finding: ${id} (example, critical)`]);
  const info = { via: [{ ...direct.via[0], severity: "info" }] };
  assert.deepEqual(validateAudit({ npm: [] }, report({ example: info }), 1), [`Unlisted finding: ${id} (example, info)`]);
  assert.deepEqual(validateAudit({ npm: [entry] }, report({}), 0), [`Stale audit exception: ${id}`]);
});

test("rejects malformed, duplicate, or mismatched exceptions", () => {
  for (const bad of [
    { ...entry, reason: "" },
    { ...entry, added: "2026-02-30" },
    { ...entry, fix_version: undefined },
    { ...entry, id: "example" },
  ]) assert.throws(() => validateAudit({ npm: [bad] }, report({}), 0), /Invalid/);
  assert.throws(() => validateAudit({ npm: [entry, entry] }, report({}), 0), /duplicate/);
  assert.throws(() => validateAudit({ npm: [{ ...entry, package: "other" }] }, report({ example: direct }), 1), /mismatch/);
});

test("rejects command failures and incomplete or inconsistent audit reports", () => {
  const clean = report({});
  assert.throws(() => validateAudit({ npm: [] }, clean, 1), /failed/);
  assert.throws(() => validateAudit({ npm: [] }, clean, null), /failed/);
  assert.throws(() => validateAudit({ npm: [] }, { error: {} }, 1), /failed/);
  assert.throws(() => validateAudit({ npm: [] }, report({ example: direct }), 0), /failed/);
  assert.throws(() => validateAudit({ npm: [] }, report({ parent: { via: ["missing"] } }), 1), /Missing/);
  assert.throws(() => validateAudit({ npm: [] }, report({ parent: { via: ["parent"] } }), 1), /resolve/);
  assert.throws(() => validateAudit({ npm: [] }, report({ example: { via: [{}] } }), 1), /Invalid advisory/);
});
