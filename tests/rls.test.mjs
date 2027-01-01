import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

/**
 * Cross-account access. Replies and listings are pinned in inbox-rls and
 * listings-rls, bookmarks in bookmarks-rls, entitlements in entitlement.
 */
const { psql, asUser, failure, ready, bootstrap } = dbHarness("rls_test");
const [USER_A, USER_B] = ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"];
const [ACC_A, ACC_B] = ["aaaaaaaa-0000-0000-0000-000000000001", "aaaaaaaa-0000-0000-0000-000000000002"];

test("one account sees nothing of another's", { skip: ready() ? false : "no local postgres" }, async (t) => {
  bootstrap();
  psql(`insert into auth.users (id) values ('${USER_A}'), ('${USER_B}');
        insert into public.accounts (id, owner_user_id) values ('${ACC_A}','${USER_A}'), ('${ACC_B}','${USER_B}');
        insert into public.seats (account_id) values ('${ACC_A}');
        insert into public.account_participants (account_id, class) values ('${ACC_A}','parent');
        insert into public.communication_waivers (account_id, version, sha256) values ('${ACC_A}','v1','\\x00');
        insert into public.onboarding_checklists (account_id) values ('${ACC_A}');
        insert into public.verification_attestations (account_id, method, vendor_evaluation_id)
          values ('${ACC_A}','socure_id_plus_docv','synthetic-eval');`);

  await t.test("account activity is visible to its owner only", () => {
    for (const table of ["seats", "account_participants", "communication_waivers", "onboarding_checklists", "verification_attestations"]) {
      const own = `select count(*) from public.${table} where account_id = '${ACC_A}';`;
      assert.equal(asUser(USER_A, own), "1", table);
      assert.equal(asUser(USER_B, own), "0", table);
    }
    assert.equal(asUser(USER_B, "select id from public.accounts;"), ACC_B);
  });

  await t.test("seat labels are out of reach of every client, the owner's included", () => {
    assert.match(failure(USER_A, "select seat_label from consent.consent_records;"), /permission denied/);
  });

  await t.test("no account can write into another or grant itself a role", () => {
    assert.match(
      failure(USER_B, `insert into public.seats (account_id) values ('${ACC_A}');`),
      /row-level security/,
    );
    assert.match(
      failure(USER_B, `insert into public.user_roles (user_id, role) values ('${USER_B}','moderator');`),
      /row-level security|not-null/,
    );
  });
});

test("every table a client can reach has row-level security", { skip: ready() ? false : "no local postgres" }, () => {
  bootstrap();
  assert.equal(
    psql(`select relname from pg_class where relnamespace = 'public'::regnamespace
          and relkind in ('r','p') and not relrowsecurity;`).trim(),
    "",
  );
  // The consent schema relies on no client being able to enter it.
  assert.equal(
    psql(`select has_schema_privilege('anon','consent','usage')
            or has_schema_privilege('authenticated','consent','usage');`).trim(),
    "f",
  );
});
