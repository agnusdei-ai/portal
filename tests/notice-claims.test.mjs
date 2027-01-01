import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";

import { WAIVER } from "@/lib/consent/waiver";
import { readStripped } from "./helpers.mjs";

const source = (file) => readStripped(new URL(`../src/${file}`, import.meta.url)).replace(/\s+/g, " ");

test("the waiver and every reply screen say replies are readable and not encrypted", () => {
  const waiver = WAIVER.sections.flatMap((s) => [s.heading, ...s.body]).join(" ");
  assert.match(waiver, /not end-to-end encrypted/);
  assert.match(waiver, /We can read what you post and what you send in a reply/);
  for (const page of ["app/(public)/exchange/[id]/page.tsx", "app/portal/inbox/page.tsx"]) {
    assert.match(source(page), /not end-to-end encrypted/, page);
    assert.match(source(page), /can read/, page);
  }
});

test("no copy calls Exchange replies private, secure or encrypted", () => {
  const claim =
    /\b(private|secure|encrypted) (exchange|repl(y|ies))\b|\b(exchange|repl(y|ies))( messages)? (is|are|stays?) (private|secure|encrypted|end-to-end)/i;
  for (const file of readdirSync("src", { recursive: true }).filter((f) => /\.tsx?$/.test(f))) {
    assert.doesNotMatch(source(file), claim, file);
  }
});
