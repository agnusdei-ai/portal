import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

function files(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

// Next.js rejects a "use server" module that exports anything but async
// functions, and only when the page loads in production.
test('"use server" files export only async functions and types', () => {
  for (const f of files("src")) {
    const src = readFileSync(f, "utf8");
    if (!/^\s*["']use server["']/.test(src)) continue;
    for (const line of src.split("\n")) {
      if (/^export\s+(const|let|var|class|default)\b/.test(line) || /^export\s*\{/.test(line)) {
        assert.fail(`${f}: ${line.trim()}`);
      }
    }
  }
});
