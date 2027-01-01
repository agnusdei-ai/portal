import test from "node:test";
import assert from "node:assert/strict";

import { loadModule } from "./helpers.mjs";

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

test("the consent statement names the seat, not a child", () => {
  assert.match(consentStatement("lantern.k7q2"), /seat lantern\.k7q2/);
});
