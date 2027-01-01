import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

const { psql, asUser, failure, ready, bootstrap } = dbHarness("entitlement_test");
const [USER_A, USER_B] = ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"];
const [ACC_A, ACC_B] = ["aaaaaaaa-0000-0000-0000-000000000001", "aaaaaaaa-0000-0000-0000-000000000002"];

test("entitlements are contract data, readable only by their account", { skip: ready() ? false : "no local postgres" }, async (t) => {
  bootstrap();
  psql(`insert into auth.users (id) values ('${USER_A}'), ('${USER_B}');
        insert into public.accounts (id, owner_user_id) values ('${ACC_A}','${USER_A}'), ('${ACC_B}','${USER_B}');
        insert into public.entitlements (account_id, contract_id, plan_kind, billing_unit, price_ref)
        values ('${ACC_A}','C-A','family','household','P-A');`);

  await t.test("the owner reads it; another account and the anonymous role do not", () => {
    assert.equal(asUser(USER_A, "select contract_id from public.entitlements;"), "C-A");
    assert.equal(asUser(USER_B, "select count(*) from public.entitlements;"), "0");
    assert.equal(psql("set role anon; select count(*) from public.entitlements;").split("\n")[1], "0");
  });

  await t.test("no client can grant or change one", () => {
    assert.match(
      failure(USER_B, `insert into public.entitlements (account_id, contract_id, plan_kind, billing_unit, price_ref)
                       values ('${ACC_B}','C-B','campus','campus','P-B');`),
      /row-level security/,
    );
    assert.equal(asUser(USER_A, "update public.entitlements set seat_cap = 99;"), "UPDATE 0");
  });

  await t.test("an unset cap is null, and no price or term is defaulted", () => {
    assert.equal(
      psql(`select column_name from information_schema.columns
            where table_name='entitlements' and column_default is not null order by 1;`).trim(),
      "allow_faith_content\nlearner_data_qualified\nstatus",
    );
    assert.equal(psql("select seat_cap is null from public.entitlements;").trim(), "t");
  });
});
