import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";
import { refuseIfSeatCapFull } from "@/lib/billing/seat-cap";

const DB = "seat_cap_refusal_test";
const FULL = "aaaaaaaa-0000-0000-0000-000000000000";
const ROOM = "bbbbbbbb-0000-0000-0000-000000000000";
const { psql, admin, ready, bootstrap } = dbHarness(DB);

// The real seat_cap_hit answers; only the processor and the consent write are recorded.
const run = (account, { failRefund = false } = {}) => {
  const calls = [];
  const io = {
    capHit: async () => {
      const out = psql(`select coalesce(public.seat_cap_hit('${account}')::text, '');`).trim();
      return out === "" ? null : Number(out);
    },
    refund: async () => {
      calls.push("refund");
      if (failRefund) throw new Error("processor down");
    },
    refuse: async () => void calls.push("refuse"),
  };
  return { calls, result: refuseIfSeatCapFull(io) };
};

test(
  "a full seat cap refunds and refuses; anything else is left to fail loudly",
  { skip: ready() ? false : "no local postgres; set TEST_DATABASE_URL" },
  async (t) => {
    bootstrap();
    t.after(() => admin(`drop database if exists ${DB} with (force)`));
    psql(`
      insert into auth.users (id, email) values
        ('11111111-1111-1111-1111-111111111111', 'a@test.local'),
        ('22222222-2222-2222-2222-222222222222', 'b@test.local');
      insert into public.accounts (id, owner_user_id) values
        ('${FULL}', '11111111-1111-1111-1111-111111111111'),
        ('${ROOM}', '22222222-2222-2222-2222-222222222222');
      insert into public.entitlements (account_id, contract_id, plan_kind, billing_unit, seat_cap, term_start, price_ref) values
        ('${FULL}', 'c', 'per_learner', 'learner', 1, '2026-11-01', 'p'),
        ('${ROOM}', 'c', 'per_learner', 'learner', 5, '2026-11-01', 'p');
      insert into public.seats (account_id) values ('${FULL}');`);

    await t.test("a full cap refunds first, then refuses the consent record", async () => {
      const { calls, result } = run(FULL);
      assert.equal(await result, true);
      assert.deepEqual(calls, ["refund", "refuse"]);
    });

    await t.test("room under the cap does neither, so the insert failure stays a 500", async () => {
      const { calls, result } = run(ROOM);
      assert.equal(await result, false);
      assert.deepEqual(calls, []);
    });

    await t.test("a refund that fails leaves consent untouched so the retry can finish", async () => {
      const { calls, result } = run(FULL, { failRefund: true });
      await assert.rejects(result, /processor down/);
      assert.deepEqual(calls, ["refund"]);
    });
  },
);
