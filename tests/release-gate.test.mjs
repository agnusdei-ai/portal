import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

test("the service-role key never reaches client code", () => {
  const clients = readdirSync("src", { recursive: true })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => [f, readFileSync(`src/${f}`, "utf8")])
    .filter(([, source]) => /^["']use client["']/m.test(source));
  assert.ok(clients.length > 0);
  for (const [file, source] of clients) {
    assert.doesNotMatch(source, /SERVICE_ROLE|createServiceClient|abuse\/admin|@\/lib\/(db|supabase\/server)/, file);
  }
});
