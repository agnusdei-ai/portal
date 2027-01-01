import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness, readStripped } from "./helpers.mjs";

const { psql, ready, bootstrap } = dbHarness("school_gate_test");
const ACC = "aaaaaaaa-0000-0000-0000-000000000001";
const seat = () => psql(`insert into public.seats (account_id) values ('${ACC}');`);

test("a school plan takes no seat until it is qualified", { skip: ready() ? false : "no local postgres" }, () => {
  bootstrap();
  psql(`insert into auth.users (id) values ('11111111-1111-1111-1111-111111111111');
        insert into public.accounts (id, owner_user_id) values ('${ACC}','11111111-1111-1111-1111-111111111111');
        insert into public.entitlements (account_id, contract_id, plan_kind, billing_unit, price_ref)
        values ('${ACC}','S-1','family','household','P-1');`);

  for (const plan of ["school_eval", "per_learner", "campus"]) {
    psql(`update public.entitlements set plan_kind = '${plan}';`);
    assert.throws(seat, /not yet qualified/, plan);
  }
  psql("update public.entitlements set learner_data_qualified = true;");
  seat();
});

test("setup asks before it stores a label or opens a charge", () => {
  const actions = readStripped(new URL("../src/lib/setup/actions.ts", import.meta.url));
  const calls = [...actions.matchAll(/(seatRefusal|openRecord|createConsentCheckout)\(/g)].map((m) => m[1]);
  assert.deepEqual(calls, ["seatRefusal", "openRecord", "seatRefusal", "createConsentCheckout"]);
});
