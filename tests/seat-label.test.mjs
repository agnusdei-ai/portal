import { test } from "node:test";
import assert from "node:assert/strict";

import { SEAT_WORD, seatLabel, wordWarning } from "@/lib/seat-label";

test("a label is the parent's word and a code without look-alike characters", () => {
  const labels = Array.from({ length: 200 }, () => seatLabel("lantern"));
  for (const label of labels) assert.match(label, /^lantern\.[a-hjkmnp-z2-9]{4}$/);
  assert.ok(new Set(labels).size > 190, "the code must be random");
});

test("only letters make a word", () => {
  assert.ok(SEAT_WORD.test("lantern"));
  for (const bad of ["a", "Lantern", "lan tern", "lantern2", "a.b"]) assert.ok(!SEAT_WORD.test(bad), bad);
});

test("names, initials, dates and schools draw a warning; an ordinary word does not", () => {
  for (const risky of ["Cecilia", " john ", "jk", "j.k.", "0314", "may2015", "stjohnsacademy"]) {
    assert.ok(wordWarning(risky), risky);
  }
  for (const fine of ["", "lantern", "harbor", "maple"]) assert.equal(wordWarning(fine), null, fine);
});
