import test from "node:test";
import assert from "node:assert/strict";

import { dbHarness } from "./helpers.mjs";

/**
 * Migration 0013: the consent record holds an opaque seat label instead of a
 * child's name, keeps the retained consent evidence, and keeps no label history.
 * Real migrations, a real Postgres, and client queries run as `authenticated`.
 */

const DB = "seat_label_schema_test";
const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const ACC_A = "aaaaaaaa-0000-0000-0000-000000000001";
const SEAT_A = "bbbbbbbb-0000-0000-0000-000000000001";

const { psql, asUser, failure, ready: probe, bootstrap } = dbHarness(DB);
const ready = probe();

const record = (owner, label) =>
  `insert into consent.consent_records (owner_user_id, notice_version, notice_acknowledged_at, seat_label)
   values ('${owner}', 'v1', now(), '${label}');`;

const granted = (label) =>
  `insert into consent.consent_records
     (owner_user_id, notice_version, notice_acknowledged_at, seat_label,
      state, processor_reference, consent_completed_at, account_id, seat_id)
   values ('${USER_A}', 'v1', now(), '${label}', 'granted', 'pi_${label}', now(), '${ACC_A}', '${SEAT_A}');`;

test(
  "the consent record holds a seat label and keeps its evidence",
  { skip: ready ? false : "no local postgres; set TEST_DATABASE_URL" },
  async (t) => {
    bootstrap();
    psql(`
      insert into auth.users (id, email) values ('${USER_A}', 'a@test.local'), ('${USER_B}', 'b@test.local');
      insert into public.accounts (id, owner_user_id) values ('${ACC_A}', '${USER_A}');
      insert into public.seats (id, account_id) values ('${SEAT_A}', '${ACC_A}');
      insert into consent.notice_versions (version, sha256) values ('v1', decode('00', 'hex'));
    `);

    await t.test("the child name column is gone and the evidence columns remain", () => {
      const cols = psql(
        `select column_name from information_schema.columns where table_schema = 'consent' and table_name = 'consent_records' order by 1;`,
      ).split("\n");
      assert.ok(cols.includes("seat_label"));
      assert.ok(!cols.includes("child_account_name"));
      for (const kept of ["notice_version", "notice_acknowledged_at", "consent_completed_at", "owner_user_id", "seat_id", "account_id"]) {
        assert.ok(cols.includes(kept), kept);
      }
    });

    await t.test("only the word.code format is accepted, so a typed name cannot be stored", () => {
      for (const bad of ["Cecilia", "cecilia", "lantern.0o1l2", "ab.k7q2", "lantern.k7q", "Lantern.k7q2"]) {
        assert.throws(() => psql(record(USER_A, bad)), /seat_label_format/, bad);
      }
      psql(record(USER_A, "lantern.k7q2"));
    });

    await t.test("a label is unique per adult, and per seat there is one record", () => {
      assert.throws(() => psql(record(USER_A, "lantern.k7q2")), /owner_label_idx/);
      psql(record(USER_B, "lantern.k7q2"));
      psql(granted("harbor.m2n3p"));
      assert.throws(() => psql(granted("cedar.m2n3p")), /consent_records_seat_idx/);
    });

    await t.test("a rename overwrites in place and no other column or table holds a label", () => {
      psql(`update consent.consent_records set seat_label = 'willow.q4r5s' where seat_label = 'harbor.m2n3p';`);
      assert.equal(psql(`select count(*) from consent.consent_records where seat_label = 'harbor.m2n3p';`).trim(), "0");
      assert.equal(psql(`select count(*) from consent.consent_records where seat_label = 'willow.q4r5s';`).trim(), "1");
      const holders = psql(
        `select table_schema || '.' || table_name || '.' || column_name from information_schema.columns where column_name = 'seat_label' and table_schema in ('public', 'consent');`,
      ).trim();
      assert.equal(holders, "consent.consent_records.seat_label");
    });

    await t.test("client roles cannot reach the record, and row security keeps it owner-only if they could", () => {
      assert.match(failure(USER_A, "select seat_label from consent.consent_records;") ?? "", /permission denied/);

      psql(`grant usage on schema consent to authenticated; grant select on consent.consent_records to authenticated;`);
      try {
        assert.equal(asUser(USER_A, "select seat_label from consent.consent_records order by 1;"), "lantern.k7q2\nwillow.q4r5s");
        assert.equal(asUser(USER_B, "select seat_label from consent.consent_records;"), "lantern.k7q2");
        assert.equal(asUser("33333333-3333-3333-3333-333333333333", "select count(*) from consent.consent_records;"), "0");
      } finally {
        psql(`revoke select on consent.consent_records from authenticated; revoke usage on schema consent from authenticated;`);
      }
    });
  },
);
