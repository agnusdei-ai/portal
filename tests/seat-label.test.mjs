import test from "node:test";
import assert from "node:assert/strict";

import { loadModule } from "./helpers.mjs";

const { newSeatLabel, wordProblem, withFreshLabel, SEAT_LABEL_PATTERN } = await loadModule(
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
  for (const word of ["Emma", "noah", "jordan", "mia1", "JK", "J.K.", "abc", "2014", "lantern7", "0315", "jan", "october", "oldschool", "Lincoln Academy", "", "two words"]) {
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

test("ordinary words that are also names pass, and a generated label's word never trips the screen", () => {
  for (const word of ["grace", "Lily", "march", "august", "mason"]) {
    assert.equal(wordProblem(word), null, word);
  }
  for (const word of ["lantern", "harbor", "cedar", "willow", "grace"]) {
    const [generated] = newSeatLabel(word).split(".");
    assert.equal(wordProblem(generated), null, generated);
  }
});

test("a collision is retried with a fresh code", async () => {
  const seen = [];
  const id = await withFreshLabel("lantern", async (label) => {
    seen.push(label);
    if (seen.length < 3) throw Object.assign(new Error("dup"), { code: "23505" });
    return "record-1";
  });
  assert.equal(id, "record-1");
  assert.equal(new Set(seen).size, 3);
});

test("a failed insert rethrows nothing from the database, so no label or row reaches a log", async () => {
  const leak = "Key (owner_user_id, seat_label)=(11111111-1111-1111-1111-111111111111, lantern.k7q2) already exists.";
  const dup = () => Object.assign(new Error("duplicate key"), { code: "23505", detail: leak });
  for (const fail of [dup, () => Object.assign(new Error("check"), { code: "23514", detail: leak })]) {
    await assert.rejects(
      withFreshLabel("lantern", async () => { throw fail(); }),
      (err) => {
        assert.ok(!/lantern|11111111|Key \(/.test(`${err.message} ${JSON.stringify(err)} ${err.stack}`));
        assert.equal(err.detail, undefined);
        assert.equal(err.cause, undefined);
        return true;
      },
    );
  }
});
