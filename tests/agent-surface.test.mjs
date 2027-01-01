import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";

import { readStripped } from "./helpers.mjs";

// Seat labels live in `consent`; reply bodies in `listing_replies`. An agent
// route may read only these tables, and only by naming columns.
const READABLE = ["account_participants", "accounts", "coop_affiliations", "coop_listings", "permitted_axes"];

test("no agent endpoint can return a seat label or a reply body", () => {
  const roots = ["src/app/api/agents", "src/lib/agents"];
  const files = roots.flatMap((root) =>
    readdirSync(root, { recursive: true }).filter((f) => f.endsWith(".ts")).map((f) => `${root}/${f}`),
  );
  assert.ok(files.includes("src/app/api/agents/tutors/route.ts"));

  for (const file of files) {
    const source = readStripped(new URL(`../${file}`, import.meta.url));
    for (const [, table] of source.matchAll(/\.from\(\s*["'`](\w+)/g)) {
      assert.ok(READABLE.includes(table), `${file} reads ${table}`);
    }
    assert.doesNotMatch(source, /select\(\s*(\)|["'`]\*)/, `${file} selects every column`);
    assert.doesNotMatch(source, /@\/lib\/(consent|db|inbox)|\.rpc\(/, `${file} reaches past the allow-list`);
  }
});
