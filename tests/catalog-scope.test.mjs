import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

const { psql, asUser, ready, bootstrap } = dbHarness("catalog_scope_test");
const USER = "11111111-1111-1111-1111-111111111111";
const ACC = "aaaaaaaa-0000-0000-0000-000000000001";
const count = "select count(*) from public.curricula; select count(*) from public.resource_links;";

test("faith material is hidden from school accounts unless the contract allows it", { skip: ready() ? false : "no local postgres" }, () => {
  bootstrap();
  psql(`insert into auth.users (id) values ('${USER}');
        insert into public.accounts (id, owner_user_id) values ('${ACC}','${USER}');
        insert into public.entitlements (account_id, contract_id, plan_kind, billing_unit, price_ref)
        values ('${ACC}','C-1','family','household','P-1');
        insert into public.curricula (slug, title, publisher, subject, faith_content)
        values ('a','A','P','Math',false), ('b','B','P','Religion',true);
        insert into public.resource_links (title, url, faith_content)
        values ('C','https://c.example',false), ('D','https://d.example',true);`);

  const plan = (kind, allow = false) =>
    psql(`update public.entitlements set plan_kind='${kind}', allow_faith_content=${allow};`);

  for (const kind of ["family", "coop"]) {
    plan(kind);
    assert.equal(asUser(USER, count), "2\n2", kind);
  }
  for (const kind of ["school_eval", "per_learner", "campus"]) {
    plan(kind);
    assert.equal(asUser(USER, count), "1\n1", kind);
    plan(kind, true);
    assert.equal(asUser(USER, count), "2\n2", `${kind}, allowed`);
  }
  assert.equal(psql(`set role anon; select count(*) from public.curricula;`).split("\n")[1], "2");
});
