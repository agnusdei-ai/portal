import { test } from "node:test";
import assert from "node:assert/strict";

import { consentStatement, NOTICE, NOTICE_SHA256 } from "@/lib/consent/notice";

// Update both together: an edit to the notice text needs a new version.
const PUBLISHED = { version: "2027-01-01.1", sha256: "8f3552f98ac2362b40a68101e36fb397dff0ba960b50f602fa7e447a50886580" };

test("the notice text cannot change without a new version", () => {
  assert.equal(NOTICE.version, PUBLISHED.version);
  assert.equal(NOTICE_SHA256, PUBLISHED.sha256);
});

test("the notice asks for a private label that identifies no child", () => {
  const text = NOTICE.sections.flatMap((s) => [s.heading, ...s.body]).join(" ");
  for (const banned of ["name", "initials", "birth date", "school"]) {
    assert.match(text, new RegExp(`Do not use[^.]*${banned}`));
  }
  assert.match(consentStatement("lantern.k7q2"), /labeled lantern\.k7q2/);
});
