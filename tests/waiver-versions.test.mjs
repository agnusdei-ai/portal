import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { dbHarness } from "./helpers.mjs";

const { psql, failure, ready, bootstrap } = dbHarness("waiver_versions_test");

// What the code says the waiver is, computed by the code itself.
const code = JSON.parse(
  execFileSync(
    "npx",
    ["tsx", "--tsconfig", "tsconfig.json", "tests/fixtures/waiver-hash.ts"],
    { encoding: "utf8" },
  ).trim().split("\n").pop(),
);

const U = "22222222-2222-2222-2222-222222222222";
const B = "aaaaaaaa-0000-0000-0000-000000000002";

test("the waiver in code is a version the database publishes", () => {
  const migrations = readFileSync("supabase/migrations/0019_waiver_versions.sql", "utf8");
  assert.ok(
    migrations.includes(`'${code.version}'`) && migrations.includes(code.sha256),
    "src/lib/consent/waiver.ts changed: publish its version and hash in a new migration (insert into waiver_versions), or members cannot accept it.",
  );
});

test("only a published waiver can be accepted", { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" }, async (t) => {
  bootstrap();
  psql(`insert into auth.users (id,email) values ('${U}','b@t'); insert into public.accounts (id,owner_user_id) values ('${B}','${U}');`);
  const insert = (v, h) => `insert into public.communication_waivers (account_id, version, sha256) values ('${B}','${v}',decode('${h}','hex'));`;

  await t.test("a forged version or hash is refused", () => {
    assert.match(failure(U, insert("9999-01-01.1", "ab".repeat(32))) ?? "", /not a waiver acceptance/);
    assert.match(failure(U, insert(code.version, "ab".repeat(32))) ?? "", /not a waiver acceptance/);
    assert.match(failure(U, insert("9999-01-01.1", code.sha256)) ?? "", /not a waiver acceptance/);
  });

  await t.test("the published waiver is accepted, withdrawn, and re-accepted only as published", () => {
    assert.equal(failure(U, insert(code.version, code.sha256)), null);
    assert.equal(failure(U, `update public.communication_waivers set withdrawn_at = now() where account_id='${B}';`), null);
    assert.match(failure(U, `update public.communication_waivers set withdrawn_at=null, version='9999-01-01.1' where account_id='${B}';`) ?? "", /not a waiver acceptance/);
    assert.equal(failure(U, `update public.communication_waivers set withdrawn_at=null, version='${code.version}', sha256=decode('${code.sha256}','hex') where account_id='${B}';`), null);
  });

  await t.test("anon cannot call the registry check", () => {
    assert.match(
      failure(U, `set role anon; select public.waiver_version_published('${code.version}', decode('${code.sha256}','hex'));`) ?? "",
      /permission denied for function/,
    );
  });

  await t.test("clients cannot read or write the version list", () => {
    assert.match(failure(U, "select * from public.waiver_versions;") ?? "", /permission denied/);
    assert.match(failure(U, `insert into public.waiver_versions (version, sha256) values ('x', decode('${"ab".repeat(32)}','hex'));`) ?? "", /permission denied/);
  });
});
