import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";

import { readStripped } from "./helpers.mjs";

const files = readdirSync("src", { recursive: true })
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => [f, readStripped(new URL(`../src/${f}`, import.meta.url)).replace(/\s+/g, " ")]);
const nowhere = (pattern) => {
  for (const [file, source] of files) assert.doesNotMatch(source, pattern, file);
};

test("no seat price is written into the code, and Locuto is not a line item", () => {
  // Two digits or more: $1 is a SQL parameter.
  nowhere(/SEAT_PRICE_MINOR \?\?|\$\d{2}|\$\d,\d{3}|unit_amount: \d/);
  nowhere(/Locuto (household )?licen[cs]e\b(?!,)/i);
});

test("copy says where Bede runs, keeps faith optional, and claims no unshipped support", () => {
  const home = files.find(([f]) => f === "app/(public)/page.tsx")[1];
  assert.match(home, /Bede runs on your own computer/);
  assert.match(home, /installers are still being prepared/);
  assert.match(home, /Faith subjects are optional/);
  nowhere(/faith[^."]{0,60}\brequired\b|\brequired\b[^."]{0,60}faith/i);
  // Launch stores no support level (DECISIONS.md), so no page may promise one.
  nowhere(/how (much|deeply)[^."]*support|level of support/i);
});
