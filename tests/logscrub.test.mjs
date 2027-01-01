import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { inspect } from "node:util";

import { consentQuery } from "@/lib/db";
import { dbHarness } from "./helpers.mjs";

const DB = "logscrub_test";
const { psql, ready, bootstrap } = dbHarness(DB);
const skip = ready() && process.env.TEST_DATABASE_URL ? false : "set TEST_DATABASE_URL";

test("a failed consent write logs no row contents", { skip }, async () => {
  bootstrap();
  psql("insert into consent.notice_versions (version, sha256) values ('v1','\\x00');");
  process.env.DATABASE_URL = `${process.env.TEST_DATABASE_URL.replace(/\/+$/, "")}/${DB}`;

  // No such adult: the foreign key refuses, and pg would quote the row.
  await assert.rejects(
    consentQuery(
      `insert into consent.consent_records (owner_user_id, notice_version, notice_acknowledged_at, seat_label)
       values ($1, 'v1', now(), $2)`,
      ["99999999-9999-9999-9999-999999999999", "zzsentinel.k7q2"],
    ),
    (error) => {
      assert.match(inspect(error), /23503/);
      assert.doesNotMatch(inspect(error), /zzsentinel|k7q2|99999999/);
      return true;
    },
  );
  await globalThis.__consentPool.end();
});

test("no log call is handed a label, token, body or consent record", () => {
  const files = readdirSync("src", { recursive: true }).filter((f) => /\.tsx?$/.test(f));
  for (const file of files) {
    const source = readFileSync(`src/${file}`, "utf8");
    for (const [call] of source.matchAll(/console\.\w+\([\s\S]*?\);/g)) {
      // Literal text may mention anything; what is interpolated may not.
      const args = call.replace(/"[^"]*"/g, "").replace(/`[^`]*`/g, (t) => (t.match(/\$\{[^}]*\}/g) ?? []).join(" "));
      assert.doesNotMatch(args, /\b(seatLabel|label|token|body|record|formData|parsed|raw|payload)\b/, `${file}: ${call}`);
    }
  }
});
