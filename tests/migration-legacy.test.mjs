import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import { dbHarness } from "./helpers.mjs";

// The release migrates a database that already holds records. Nothing may be lost or rewritten.
const DB = "migration_legacy_test";
const ADULT = "11111111-1111-1111-1111-111111111111";
const { psql, admin, ready } = dbHarness(DB);
const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
const apply = (list) => list.forEach((f) => psql(readFileSync(`supabase/migrations/${f}`, "utf8")));
const snapshot = () =>
  psql(`select id, owner_user_id, child_account_name, state, created_at from consent.consent_records order by id;
        select slug, title, description from public.curricula order by slug;`);

test("legacy records survive the release migrations", { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" }, () => {
  admin(`drop database if exists ${DB} with (force)`);
  admin(`create database ${DB}`);
  psql(readFileSync("tests/fixtures/auth-stub.sql", "utf8"));
  apply(files.filter((f) => f < "0009"));
  psql(`insert into auth.users (id, email) values ('${ADULT}', 'a@test.local');
        insert into consent.notice_versions (version, sha256) values ('v1', decode('00', 'hex'));
        insert into consent.consent_records (owner_user_id, notice_version, notice_acknowledged_at, child_account_name)
        values ('${ADULT}', 'v1', now(), 'Synthetic One'), ('${ADULT}', 'v1', now(), 'Synthetic Two');
        insert into public.curricula (slug, title, publisher, subject, description)
        values ('synthetic', 'Synthetic', 'Synthetic', 'Math', 'Synthetic');`);
  const before = snapshot();

  apply(files.filter((f) => f >= "0009"));

  assert.equal(snapshot(), before);
  assert.equal(psql("select count(*) from consent.consent_records where seat_label is not null;").trim(), "0");
  psql("update consent.consent_records set state = 'refused';");
  admin(`drop database if exists ${DB} with (force)`);
});
