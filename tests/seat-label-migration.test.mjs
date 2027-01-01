import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { dbHarness } from "./helpers.mjs";

/**
 * Migration 0013 run over rows written under the old schema, where the column
 * held a typed child name. The names must be gone afterwards, and the labels
 * that replace them must satisfy the format and the per-adult unique index.
 */

const DB = "seat_label_migration_test";
const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const ACC_A = "aaaaaaaa-0000-0000-0000-000000000001";
const SEAT_A = "bbbbbbbb-0000-0000-0000-000000000001";

const { psql, ready: probe, bootstrap } = dbHarness(DB);
const ready = probe();

test(
  "existing child names are replaced with unique labels",
  { skip: ready ? false : "no local postgres; set TEST_DATABASE_URL" },
  () => {
    bootstrap("0013");
    psql(`
      insert into auth.users (id, email) values ('${USER_A}', 'a@test.local'), ('${USER_B}', 'b@test.local');
      insert into public.accounts (id, owner_user_id) values ('${ACC_A}', '${USER_A}');
      insert into public.seats (id, account_id) values ('${SEAT_A}', '${ACC_A}');
      insert into consent.notice_versions (version, sha256) values ('v1', decode('00', 'hex'));
      insert into consent.consent_records (owner_user_id, notice_version, notice_acknowledged_at, child_account_name)
        values ('${USER_A}', 'v1', now(), 'Cecilia'), ('${USER_A}', 'v1', now(), 'Cecilia'), ('${USER_B}', 'v1', now(), 'Cecilia');
      insert into consent.consent_records
        (owner_user_id, notice_version, notice_acknowledged_at, child_account_name, state, processor_reference, consent_completed_at, account_id, seat_id)
        values ('${USER_A}', 'v1', now(), 'Benedict', 'granted', 'pi_old', now(), '${ACC_A}', '${SEAT_A}');
    `);
    assert.equal(psql(`select count(*) from consent.consent_records where child_account_name ilike '%cecilia%';`).trim(), "3");

    psql(readFileSync("supabase/migrations/0013_seat_label.sql", "utf8"));

    assert.equal(psql(`select count(*) from consent.consent_records;`).trim(), "4");
    assert.equal(
      psql(`select count(*) from consent.consent_records c where c::text ~* '(cecilia|benedict)';`).trim(),
      "0",
      "no old name survives in any column",
    );
    assert.equal(psql(`select count(distinct (owner_user_id, seat_label)) from consent.consent_records;`).trim(), "4");
    assert.equal(psql(`select count(*) from consent.consent_records where seat_label !~ '^seat\\.[a-hjkmnp-z2-9]{5}$';`).trim(), "0");
    assert.equal(
      psql(`select count(*) from consent.consent_records where seat_id = '${SEAT_A}' and processor_reference = 'pi_old' and state = 'granted';`).trim(),
      "1",
      "the consent evidence is kept",
    );
  },
);
