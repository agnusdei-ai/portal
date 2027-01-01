import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";

import { dbHarness, readStripped } from "./helpers.mjs";

const { psql, failure, ready, bootstrap } = dbHarness("seat_cap_test");
const USER = "11111111-1111-1111-1111-111111111111";
const ACC = "aaaaaaaa-0000-0000-0000-000000000001";
const seat = () => psql(`insert into public.seats (account_id) values ('${ACC}');`);
const refusal = () => psql(`select public.seat_refusal('${ACC}');`).trim();

test("the contract caps seats; no cap means no limit", { skip: ready() ? false : "no local postgres" }, async (t) => {
  bootstrap();
  psql(`insert into auth.users (id) values ('${USER}');
        insert into public.accounts (id, owner_user_id) values ('${ACC}','${USER}');
        insert into public.entitlements (account_id, contract_id, plan_kind, billing_unit, seat_cap, price_ref)
        values ('${ACC}','C-1','family','household',2,'P-1');`);

  await t.test("the seat past the cap is refused", () => {
    seat();
    assert.equal(refusal(), "");
    seat();
    assert.match(refusal(), /in use/);
    assert.throws(seat, /in use/);
  });

  await t.test("a revoked seat frees its place", () => {
    psql("update public.seats set state='revoked' where id = (select id from public.seats limit 1);");
    seat();
  });

  await t.test("a null cap refuses nothing", () => {
    psql("update public.entitlements set seat_cap = null;");
    seat();
    assert.equal(refusal(), "");
  });

  await t.test("no client can ask about another account", () => {
    assert.match(failure(USER, `select public.seat_refusal('${ACC}');`), /permission denied/);
  });
});

test("no screen promises capacity", () => {
  for (const file of readdirSync("src", { recursive: true }).filter((f) => /\.tsx?$/.test(f))) {
    assert.doesNotMatch(readStripped(new URL(`../src/${file}`, import.meta.url)), /unlimited/i, file);
  }
});
