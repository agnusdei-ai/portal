import test from "node:test";
import assert from "node:assert/strict";

import { loadModule } from "./helpers.mjs";

const { newSeatLabel, wordProblem, SEAT_LABEL_PATTERN } = await loadModule(
  new URL("../src/lib/consent/seat-label.ts", import.meta.url),
);

test("a generated label is the parent's word plus a random code from a look-alike-free alphabet", () => {
  const codes = new Set();
  for (let i = 0; i < 50; i++) {
    const label = newSeatLabel("  Lantern ");
    assert.match(label, SEAT_LABEL_PATTERN);
    const [word, code] = label.split(".");
    assert.equal(word, "lantern");
    assert.equal(code.length, 5);
    assert.doesNotMatch(code, /[01ilo]/);
    codes.add(code);
  }
  assert.ok(codes.size > 45, "codes are random, so equal words stay distinguishable");
});

test("words that look like a name, initials, a date or a school are refused", () => {
  for (const word of ["Emma", "noah", "JK", "J.K.", "abc", "2014", "lantern7", "0315", "March", "jan", "oldschool", "Lincoln Academy", "", "two words"]) {
    assert.ok(wordProblem(word), `"${word}" should be refused`);
  }
});

test("ordinary private words pass, and a refusal never repeats what was typed", () => {
  for (const word of ["lantern", "Harbor", "cedar", " willow "]) {
    assert.equal(wordProblem(word), null, word);
  }
  assert.ok(!wordProblem("emma").includes("emma"));
});

test("generating a label writes nothing to the console", () => {
  const calls = [];
  const originals = {};
  for (const m of ["log", "info", "warn", "error", "debug"]) {
    originals[m] = console[m];
    console[m] = (...args) => calls.push(args);
  }
  try {
    wordProblem("emma");
    newSeatLabel("lantern");
  } finally {
    Object.assign(console, originals);
  }
  assert.deepEqual(calls, []);
});
