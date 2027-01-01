import test from "node:test";
import assert from "node:assert/strict";

import { loadModule, readStripped } from "./helpers.mjs";

const { NOTICE, NOTICE_SHA256, consentStatement } = await loadModule(
  new URL("../src/lib/consent/notice.ts", import.meta.url),
);
const { documentHash } = await loadModule(
  new URL("../src/lib/consent/document.ts", import.meta.url),
);

test("the notice hash is the hash of the text a parent sees", () => {
  assert.equal(NOTICE_SHA256, documentHash(NOTICE));
  assert.notEqual(NOTICE.version, "2026-08-08.1", "a changed notice needs a new version");
});

test("the notice says the seat label is private, parent-chosen, and free of identifying details", () => {
  const section = NOTICE.sections.find((s) => s.heading === "The seat label");
  assert.ok(section, "the notice has a seat label section");
  const text = section.body.join(" ");
  for (const phrase of ["private", "chosen by you", "name", "initials", "birth date", "school", "identifying"]) {
    assert.ok(text.includes(phrase), phrase);
  }
});

test("the notice says the form refuses, not warns, and that the check is a reminder", () => {
  const text = NOTICE.sections.find((s) => s.heading === "The seat label").body.join(" ");
  assert.match(text, /form refuses a word/);
  assert.doesNotMatch(text, /warns/);
  assert.match(text, /reminder and cannot catch everything/);
  assert.doesNotMatch(text, /appears on the purchase screen/);
});

test("the consent statement and the checkout carry no seat label to the processor", () => {
  assert.equal(consentStatement.length, 0);
  assert.doesNotMatch(consentStatement(), /\w+\.[a-z0-9]{4,6}\b/);
  const checkout = readStripped(new URL("../src/lib/billing/checkout.ts", import.meta.url));
  assert.doesNotMatch(checkout, /seatLabel|seat_label|label/i);
});
