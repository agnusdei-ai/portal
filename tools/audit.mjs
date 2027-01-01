import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function validateAudit(allowlist, report, status) {
  if (!Array.isArray(allowlist?.npm)) throw new Error("Invalid audit allowlist");
  const exceptions = new Map();
  for (const entry of allowlist.npm) {
    if (!entry || !/^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/.test(entry.id) ||
        typeof entry.package !== "string" || !entry.package.trim() ||
        !(entry.fix_version === null || (typeof entry.fix_version === "string" && entry.fix_version.trim())) ||
        typeof entry.reason !== "string" || !entry.reason.trim() ||
        typeof entry.added !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(entry.added) ||
        !Number.isFinite(Date.parse(entry.added)) ||
        new Date(entry.added).toISOString().slice(0, 10) !== entry.added ||
        exceptions.has(entry.id)) {
      throw new Error("Invalid or duplicate audit exception");
    }
    exceptions.set(entry.id, entry);
  }

  const vulnerabilities = report?.vulnerabilities;
  const total = report?.metadata?.vulnerabilities?.total;
  if (report?.auditReportVersion !== 2 || !vulnerabilities || Array.isArray(vulnerabilities) ||
      typeof vulnerabilities !== "object" || !Number.isInteger(total) || total < 0 ||
      Object.keys(vulnerabilities).length !== total ||
      ![0, 1].includes(status) || (status === 0) !== (total === 0)) {
    throw new Error("npm audit failed or returned an invalid report");
  }

  const found = new Set();
  const warnings = [];
  const resolved = new Set();
  for (const [name, vulnerability] of Object.entries(vulnerabilities)) {
    if (!vulnerability || !Array.isArray(vulnerability.via) || !vulnerability.via.length) {
      throw new Error(`Invalid audit finding for ${name}`);
    }
    for (const advisory of vulnerability.via) {
      if (typeof advisory === "string") {
        if (!Object.hasOwn(vulnerabilities, advisory)) throw new Error(`Missing audit finding for ${advisory}`);
        continue;
      }
      const id = typeof advisory?.url === "string" &&
        /^https:\/\/github\.com\/advisories\/(GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4})$/.exec(advisory.url)?.[1];
      if (!id || advisory.name !== name || typeof advisory.severity !== "string") {
        throw new Error(`Invalid advisory for ${name}`);
      }
      const exception = exceptions.get(id);
      if (exception && exception.package !== name) throw new Error(`Package mismatch for ${id}`);
      found.add(id);
      resolved.add(name);
      warnings.push(`${exception ? "Recorded exception" : "Unlisted finding"}: ${id} (${name}, ${advisory.severity})`);
    }
  }
  let previous;
  do {
    previous = resolved.size;
    for (const [name, vulnerability] of Object.entries(vulnerabilities)) {
      if (vulnerability.via.some((item) => typeof item === "string" && resolved.has(item))) resolved.add(name);
    }
  } while (resolved.size !== previous);
  if (resolved.size !== total) throw new Error("Audit findings do not resolve to advisories");
  for (const id of exceptions.keys()) {
    if (!found.has(id)) warnings.push(`Stale audit exception: ${id}`);
  }
  return warnings;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const allowlist = JSON.parse(readFileSync(".github/audit-allowlist.json", "utf8"));
    const result = spawnSync("npm", ["audit", "--json", "--audit-level=info"], { encoding: "utf8" });
    if (result.error) throw result.error;
    const warnings = validateAudit(allowlist, JSON.parse(result.stdout), result.status);
    for (const warning of warnings) console.warn(`::warning::${warning}`);
    if (!warnings.length) console.log("No audit findings or stale exceptions.");
  } catch (error) {
    console.error(`Audit validation failed: ${error.message}`);
    process.exitCode = 1;
  }
}
