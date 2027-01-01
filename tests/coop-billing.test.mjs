import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

const { psql, ready, bootstrap } = dbHarness("coop_billing_test");

test("a co-op agreement bills one account and lists no members", { skip: ready() ? false : "no local postgres" }, () => {
  bootstrap();
  psql(`insert into auth.users (id) values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');
        insert into public.accounts (id, owner_user_id) values
          ('aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111'),
          ('aaaaaaaa-0000-0000-0000-000000000002','22222222-2222-2222-2222-222222222222');`);
  const enter = (account) =>
    psql(`insert into public.entitlements (account_id, contract_id, plan_kind, billing_unit, minimum_monthly, price_ref)
          values ('${account}','COOP-1','coop','family',1,'P-1');`);

  enter("aaaaaaaa-0000-0000-0000-000000000001");
  assert.throws(() => enter("aaaaaaaa-0000-0000-0000-000000000002"), /one_account_per_contract/);
  assert.equal(
    psql(`select count(*) from information_schema.columns
          where table_schema in ('public','consent') and column_name ~ 'member|roster|agreement|household';`).trim(),
    "0",
  );
});
