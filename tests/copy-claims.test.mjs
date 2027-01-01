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
