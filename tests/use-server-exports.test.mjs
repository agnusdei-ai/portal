import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Next rejects any non-async-function export from a "use server" file, and only at
// runtime in a production build, so typecheck, build and CI all pass without this.
function* sources(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* sources(p);
    else if (/\.tsx?$/.test(name)) yield p;
  }
}

test('"use server" files export only async functions and types', () => {
  const bad = [];
  for (const file of sources("src")) {
    const text = readFileSync(file, "utf8");
    if (!/^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use server["']/.test(text)) continue;
    for (const line of text.split("\n")) {
      if (/^export\s+(?!async\s+function\b|type\b|interface\b)/.test(line)) bad.push(`${file}: ${line.trim()}`);
    }
  }
  assert.deepEqual(bad, []);
});
